/**
 * Semeia os espaços de trabalho da biblioteca (`documentWorkspaces`) a partir de
 * src/config/document-workspaces.seed.json e carimba `workspaceId: 'comercial'` no
 * acervo que veio de antes dos espaços.
 *
 * Idempotente: só cria o que falta e só carimba documento sem `workspaceId`.
 * A aplicação funciona sem rodar isto (há fallback no código e leitura tolerante do
 * acervo sem o campo) — o script serve para deixar o banco explícito.
 *
 * Usage:
 *   node --env-file=.env.local scripts/seed-document-workspaces.mjs           # dry-run
 *   node --env-file=.env.local scripts/seed-document-workspaces.mjs --apply
 */
import { readFileSync } from 'node:fs';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const APPLY = process.argv.includes('--apply');
const WORKSPACES_COLLECTION = 'documentWorkspaces';
const DOCUMENTS_COLLECTION = 'commercialDocuments';
const COMMERCIAL_WORKSPACE_ID = 'comercial';

const seed = JSON.parse(
  readFileSync(new URL('../src/config/document-workspaces.seed.json', import.meta.url), 'utf8')
);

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
const now = new Date().toISOString();

console.log(`${APPLY ? 'APLICANDO' : 'DRY-RUN'} — ${seed.length} espaço(s) no seed`);

let created = 0;
for (const workspace of seed) {
  const ref = db.collection(WORKSPACES_COLLECTION).doc(workspace.id);
  if ((await ref.get()).exists) {
    console.log(`  = ${workspace.id} já existe`);
    continue;
  }
  console.log(`  + ${workspace.id} (${workspace.label})`);
  created += 1;
  if (APPLY) await ref.set({ ...workspace, createdAt: now, updatedAt: now });
}

const snapshot = await db.collection(DOCUMENTS_COLLECTION).get();
const pending = snapshot.docs.filter((doc) => !doc.get('workspaceId'));
console.log(`\n${pending.length} de ${snapshot.size} documentos sem workspaceId`);

if (APPLY && pending.length) {
  // Lotes de 400: o limite do batch do Firestore é 500 operações.
  for (let index = 0; index < pending.length; index += 400) {
    const batch = db.batch();
    for (const doc of pending.slice(index, index + 400)) {
      batch.update(doc.ref, { workspaceId: COMMERCIAL_WORKSPACE_ID });
    }
    await batch.commit();
  }
}

console.log(
  APPLY
    ? `\nPronto: ${created} espaço(s) criado(s), ${pending.length} documento(s) carimbado(s).`
    : `\nDry-run: criaria ${created} espaço(s) e carimbaria ${pending.length} documento(s). Rode com --apply.`
);
