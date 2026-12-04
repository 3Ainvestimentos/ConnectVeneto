/**
 * Grava o tipo (`kind`) em toda publicação de `hubPosts` que ainda não tem, para Notícias e Avisos
 * não se misturarem mais:
 *
 * - Vinda da aba Notícias (`source: 'news'`): sempre Notícia. Zera a importância e apaga o prazo de
 *   aviso que o "Destaque" do admin criava (era isso que fazia notícia virar Aviso e sumir de
 *   Publicações).
 * - Demais (publicadas pelo feed ou por scripts): grava o tipo deduzido pela regra antiga de
 *   `postKind` (com evento é Evento; Importante é Aviso; o resto é Notícia). Nada mais muda.
 *
 * Só toca em documentos sem `kind` (ou notícias espelhadas com resto de aviso). Rodar de novo não
 * muda nada. Reações, comentários e contadores ficam como estão.
 *
 * Usage:
 *   node --env-file=.env.local scripts/hub-fix-post-kinds.mjs
 *   node --env-file=.env.local scripts/hub-fix-post-kinds.mjs --apply
 */
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const APPLY = process.argv.includes('--apply');

if (!getApps().length) {
  initializeApp({
    credential: cert({
      projectId: process.env.FIREBASE_ADMIN_PROJECT_ID,
      clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, '\n'),
    }),
  });
}
const db = getFirestore();

const deduce = (p) => (p.event ? 'evento' : p.importance === 'importante' ? 'aviso' : 'noticia');

const snap = await db.collection('hubPosts').get();
const now = new Date().toISOString();
const writes = [];

console.log(`${APPLY ? 'APLICANDO' : 'DRY-RUN'} — ${snap.size} publicações em hubPosts`);
for (const doc of snap.docs) {
  const p = doc.data();
  const title = String(p.title ?? '').slice(0, 70);
  if (p.source === 'news') {
    const needs = p.kind !== 'noticia' || p.importance !== 'normal' || p.highlightUntil != null;
    if (!needs) continue;
    writes.push([doc.ref, { kind: 'noticia', importance: 'normal', highlightUntil: FieldValue.delete(), updatedAt: now }]);
    console.log(`  ~ ${doc.id} [${p.status}] notícia${p.importance === 'importante' ? ' (deixa de ser aviso)' : ''} — ${title}`);
    continue;
  }
  if (p.kind) continue;
  const kind = deduce(p);
  writes.push([doc.ref, { kind, updatedAt: now }]);
  console.log(`  ~ ${doc.id} [${p.status}] ${kind} — ${title}`);
}

if (writes.length === 0) {
  console.log('\nNada a corrigir.');
  process.exit(0);
}
console.log(`\n${writes.length} publicação(ões) a corrigir.`);
if (!APPLY) {
  console.log('Nada gravado (dry-run). Rode com --apply para gravar.');
  process.exit(0);
}
const batch = db.batch();
for (const [ref, data] of writes) batch.set(ref, data, { merge: true });
await batch.commit();
console.log('OK: gravado em hubPosts.');
