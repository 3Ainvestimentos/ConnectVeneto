/**
 * Cria o espaço "Wealth Planning" na biblioteca e migra para ele as 19 cartilhas que
 * estavam fixas no repositório interno (categoria "Wealth Planning" em
 * src/config/veneto-documentos.ts, removida no mesmo commit).
 *
 * As cartilhas continuam sendo links do Drive — o que muda é onde aparecem e quem
 * mantém: a aba passa a ser atualizada pela responsável, pela tela, sem PR.
 *
 * O id de cada documento é o mesmo que a entrada tinha no repositório
 * (`wp-doc-...`), e não um id gerado: é o que torna o script repetível e deixa a
 * origem rastreável.
 *
 * Idempotente: só grava o que falta.
 *
 * Usage:
 *   node --env-file=.env.local scripts/migrate-wealth-planning.mjs           # dry-run
 *   node --env-file=.env.local scripts/migrate-wealth-planning.mjs --apply
 */
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const APPLY = process.argv.includes('--apply');

const WORKSPACE_ID = 'wealth-planning';
const WORKSPACES_COLLECTION = 'documentWorkspaces';
const DOCUMENTS_COLLECTION = 'commercialDocuments';
const COLLABORATORS_COLLECTION = 'collaborators';
const GRANT_KEY = `docs-${WORKSPACE_ID}`;

/** Quem mantém a aba: recebe ver e publicar. O resto da empresa só vê. */
const MANAGER_EMAIL = 'camila.martins@venetomfo.com.br';

const WORKSPACE = {
  id: WORKSPACE_ID,
  label: 'Wealth Planning',
  description: 'Cartilhas de Wealth Planning para usar com o cliente.',
  icon: 'BookMarked',
  order: 20,
  active: true,
  // Mesma audiência de antes: as cartilhas estavam no repositório interno, que
  // praticamente toda a empresa enxerga.
  accessMode: 'all',
  // Acervo padronizado: quem publica já sabe o que escrever, a entrevista só atrasa.
  uploadMode: 'simple',
};

/** No lugar de quem subiu: nenhuma pessoa publicou estes registros. */
const MIGRATION_AUTHOR = {
  uploadedByUid: 'migracao-wealth-planning',
  uploadedByName: 'migração do repositório interno',
};

const CARTILHAS = [
    {
      "id": "wp-doc-testamento",
      "title": "Testamento",
      "description": "Cartilha de Wealth Planning sobre testamento. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "testamento",
        "sucessão",
        "herança",
        "inventário",
        "planejamento sucessório"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/1QbWYZc4uC1y8_cwOq_yL3Wf_4tSZmtDH/view?usp=drive_link"
    },
    {
      "id": "wp-doc-contrato-social",
      "title": "Contrato Social",
      "description": "Cartilha de Wealth Planning sobre contrato social. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "contrato social",
        "societário",
        "empresa",
        "sócios"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/1BS1Z3UeIfity0A8PXz-QeiZz2Pfhw-61/view?usp=drive_link"
    },
    {
      "id": "wp-doc-trust-offshore",
      "title": "Trust e Offshore",
      "description": "Cartilha de Wealth Planning sobre trust e offshore. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "trust",
        "offshore",
        "exterior",
        "internacional",
        "estrutura no exterior"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/14LgLstfSb9B_2LwDwWAHW0QaRgMLrwhX/view?usp=sharing"
    },
    {
      "id": "wp-doc-conflitos-pos-ma",
      "title": "Conflitos Pós M&A",
      "description": "Cartilha de Wealth Planning sobre conflitos pós M&A. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "m&a",
        "pós m&a",
        "conflitos",
        "família",
        "sócios"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/1M2YOwK5YhgiwyE2gvMJSxOhLyjaqUjPz/view?usp=sharing"
    },
    {
      "id": "wp-doc-analise-pre-ma",
      "title": "Análise Pré M&A",
      "description": "Cartilha de Wealth Planning sobre a análise pré M&A. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "m&a",
        "pré m&a",
        "análise",
        "venda de empresa",
        "diligência"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/1H8feeFqrgDGq61HnfVMhEZOh7cZudAEo/view?usp=drive_link"
    },
    {
      "id": "wp-doc-residencia-fiscal-usa",
      "title": "Residência Fiscal USA",
      "description": "Cartilha de Wealth Planning sobre residência fiscal nos Estados Unidos. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "residência fiscal",
        "usa",
        "estados unidos",
        "tributação",
        "exterior"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/1RH3caizo-SITf4eVLWUqvqbsJg9yMdjJ/view?usp=drive_link"
    },
    {
      "id": "wp-doc-ma",
      "title": "M&A",
      "description": "Cartilha de Wealth Planning sobre M&A. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "m&a",
        "fusões e aquisições",
        "venda de empresa"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/1zqj9Kg08CKeS6GaPZcUReVeYvVBfmWrb/view?usp=drive_link"
    },
    {
      "id": "wp-doc-empresas-familiares",
      "title": "Empresas Familiares",
      "description": "Cartilha de Wealth Planning sobre empresas familiares. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "empresas familiares",
        "família",
        "governança",
        "sucessão"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/1lizJ0uA2F-ZbEPQe8-eFUGdkPDsglpzE/view?usp=drive_link"
    },
    {
      "id": "wp-doc-eventos-liquidez",
      "title": "Eventos de Liquidez",
      "description": "Cartilha de Wealth Planning sobre eventos de liquidez. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "evento de liquidez",
        "liquidez",
        "venda de empresa"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/1myQRZpvwod4zEoPSgAjz4tLN7ywcMqAk/view?usp=drive_link"
    },
    {
      "id": "wp-doc-valuation",
      "title": "Valuation",
      "description": "Cartilha de Wealth Planning sobre valuation. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "valuation",
        "avaliação de empresa",
        "múltiplos"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/1_eqblPmJMzPMka0CFlYezDZZmJv7v1yz/view?usp=drive_link"
    },
    {
      "id": "wp-doc-holdings",
      "title": "Holdings",
      "description": "Pasta no Drive com o material de Wealth Planning sobre holdings. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "holding",
        "holdings",
        "societário",
        "sucessão"
      ],
      "fileType": "link",
      "downloadUrl": "https://drive.google.com/drive/folders/1HH2Aw2EBB2m57lcJBwUi97nfnHT80Fa6?usp=drive_link"
    },
    {
      "id": "wp-doc-acordo-socios",
      "title": "Acordo de Sócios",
      "description": "Cartilha de Wealth Planning sobre acordo de sócios. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "acordo de sócios",
        "societário",
        "governança",
        "sócios"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/1RTIl8pLernh8xCpaFiuAYokdcMXrw9G-/view?usp=drive_link"
    },
    {
      "id": "wp-doc-fundos-patrimoniais",
      "title": "Fundos Patrimoniais",
      "description": "Cartilha de Wealth Planning sobre fundos patrimoniais. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "fundos patrimoniais",
        "endowment",
        "filantropia"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/1PxdvMZE1LWDUfczXjxrszTFEwckQbNsN/view?usp=sharing"
    },
    {
      "id": "wp-doc-venda-do-negocio",
      "title": "Venda do seu negócio",
      "description": "Cartilha de Wealth Planning sobre a venda do negócio. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "venda do negócio",
        "m&a",
        "empresa",
        "liquidez"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/1lbTn-8wa3u6h6n8-HRRYPzcJxaRAa2MS/view?usp=sharing"
    },
    {
      "id": "wp-doc-testamento-exterior",
      "title": "Testamento no Exterior",
      "description": "Cartilha de Wealth Planning sobre testamento no exterior. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "testamento",
        "exterior",
        "bens no exterior",
        "sucessão internacional"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/1o61rs7USEwJW_076HFu4Jug9utUbJIZO/view?usp=sharing"
    },
    {
      "id": "wp-doc-lei-15270-2025",
      "title": "Lei N 15.270/2025",
      "description": "Cartilha de Wealth Planning sobre a Lei nº 15.270/2025. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "lei 15.270/2025",
        "tributação",
        "legislação"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/1EK-81rLqIrmmqvYrHQ4qVirJaWkkJcyd/view?usp=sharing"
    },
    {
      "id": "wp-doc-tributacao-altas-rendas",
      "title": "Tributação Altas Rendas",
      "description": "Cartilha de Wealth Planning sobre tributação de altas rendas. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "tributação",
        "altas rendas",
        "imposto de renda",
        "legislação"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/1-rwJiCJUt_s8LSCjO4TOQ8qwaY2DJBJ8/view?usp=sharing"
    },
    {
      "id": "wp-doc-grupos-familiares",
      "title": "Grupos Familiares",
      "description": "Cartilha de Wealth Planning sobre grupos familiares. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "grupos familiares",
        "família",
        "governança familiar",
        "sucessão"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/1HqATBBtgCV05KCrVJhr8xTcZ8M4vcd4j/view?usp=sharing"
    },
    {
      "id": "wp-doc-entidades-filantropicas",
      "title": "Entidades Filantrópicas",
      "description": "Cartilha de Wealth Planning sobre entidades filantrópicas. Material de apoio do time de Wealth Planning para conversas de planejamento patrimonial e sucessório com o cliente.",
      "tags": [
        "cartilha",
        "wealth planning",
        "entidades filantrópicas",
        "filantropia",
        "terceiro setor",
        "doação"
      ],
      "fileType": "pdf",
      "downloadUrl": "https://drive.google.com/file/d/1B6_4pKzc107HPOAODN2Py6JWKcf4j_JS/view?usp=sharing"
    }
  ];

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

console.log(APPLY ? 'APLICANDO' : 'DRY-RUN (use --apply para gravar)');

/* 1. O espaço --------------------------------------------------------------- */
const workspaceRef = db.collection(WORKSPACES_COLLECTION).doc(WORKSPACE_ID);
if ((await workspaceRef.get()).exists) {
  console.log(`\n= espaço ${WORKSPACE_ID} já existe`);
} else {
  console.log(`\n+ espaço ${WORKSPACE_ID} (${WORKSPACE.label})`);
  if (APPLY) await workspaceRef.set({ ...WORKSPACE, createdAt: now, updatedAt: now });
}

/* 2. As cartilhas ----------------------------------------------------------- */
console.log(`\n${CARTILHAS.length} cartilha(s) no lote:`);
let created = 0;
for (const cartilha of CARTILHAS) {
  const ref = db.collection(DOCUMENTS_COLLECTION).doc(cartilha.id);
  if ((await ref.get()).exists) {
    console.log(`  = ${cartilha.id} já migrada`);
    continue;
  }
  console.log(`  + ${cartilha.id} — ${cartilha.title}`);
  created += 1;
  if (!APPLY) continue;
  await ref.set({
    workspaceId: WORKSPACE_ID,
    title: cartilha.title,
    description: cartilha.description,
    tags: cartilha.tags,
    sourceType: 'link',
    fileType: cartilha.fileType,
    downloadUrl: cartilha.downloadUrl,
    // Reservado para RAG, como na criação pela API: nada é indexado nesta versão.
    contentIndexed: false,
    ...MIGRATION_AUTHOR,
    createdAt: now,
    updatedAt: now,
  });
}

/* 3. Quem mantém ------------------------------------------------------------ */
const grants = [`${GRANT_KEY}:view`, `${GRANT_KEY}:manage`];
const people = await db
  .collection(COLLABORATORS_COLLECTION)
  .where('email', '==', MANAGER_EMAIL)
  .get();

if (people.empty) {
  console.log(`\n! ${MANAGER_EMAIL} não está em ${COLLABORATORS_COLLECTION} — conceda pela tela de Acessos`);
} else {
  for (const person of people.docs) {
    const current = { ...(person.get('modulePermissions') ?? {}) };
    const existing = current[GRANT_KEY];
    if (Array.isArray(existing) && grants.every((grant) => existing.includes(grant))) {
      console.log(`\n= ${MANAGER_EMAIL} já publica no espaço`);
      continue;
    }
    console.log(`\n+ ${MANAGER_EMAIL}: ${grants.join(', ')}`);
    // Grava o mapa inteiro, como faz /api/admin/access/people: os módulos do hub
    // vêm junto e nenhuma chave com hífen precisa virar caminho de campo.
    if (APPLY) await person.ref.update({ modulePermissions: { ...current, [GRANT_KEY]: grants } });
  }
}

console.log(
  APPLY
    ? `\nPronto: ${created} cartilha(s) gravada(s).`
    : `\nDry-run: gravaria ${created} cartilha(s). Rode com --apply.`
);
