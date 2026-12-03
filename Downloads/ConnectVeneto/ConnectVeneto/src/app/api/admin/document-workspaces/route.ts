import { NextResponse } from 'next/server';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { logSecurityEvent, requireSuperAdmin, securityErrorResponse } from '@/lib/security';
import { getFirebaseAdminApp } from '@/lib/firebase-admin';
import { COMMERCIAL_DOCUMENTS_COLLECTION } from '@/config/biblioteca-comercial';
import {
  COMMERCIAL_WORKSPACE_ID,
  DOCUMENT_WORKSPACES_COLLECTION,
  FALLBACK_DOCUMENT_WORKSPACES,
  WORKSPACE_ID_PATTERN,
  parseDocumentWorkspaces,
  workspaceIdOf,
  type DocumentWorkspace,
} from '@/config/document-workspaces';

/**
 * Cadastro dos espaços de trabalho da biblioteca (coleção `documentWorkspaces`).
 * Só super admin. A coleção é somente-leitura no client (firestore.rules): toda
 * escrita passa por aqui, como em `hubModules`.
 *
 * POST   /api/admin/document-workspaces              cria um espaço
 * POST   /api/admin/document-workspaces?action=seed  grava o registro padrão
 * PATCH  /api/admin/document-workspaces?id=<id>      edita um espaço
 * PUT    /api/admin/document-workspaces              reordena: { ids: string[] }
 * DELETE /api/admin/document-workspaces?id=<id>      exclui um espaço vazio
 *
 * O `id` nunca muda depois de criado: ele é a chave do grant
 * (`docs-<id>:view`/`:manage`) e o carimbo gravado em cada documento. Para
 * "renomear" um espaço, muda-se o rótulo.
 */

const workspaceFieldsSchema = z.object({
  label: z.string().trim().min(2, 'O nome do espaço precisa de ao menos 2 caracteres.').max(60),
  description: z.string().trim().max(300).default(''),
  icon: z.string().trim().max(40).default('folder'),
  order: z.number().int().min(0).max(9999).optional(),
  active: z.boolean().default(true),
  accessMode: z.enum(['all', 'explicit']).default('explicit'),
  uploadMode: z.enum(['assistant', 'simple']).default('assistant'),
});

const createPayloadSchema = workspaceFieldsSchema.extend({
  id: z
    .string()
    .trim()
    .regex(
      WORKSPACE_ID_PATTERN,
      'O identificador aceita letras minúsculas, números e hífen, com 2 a 40 caracteres.'
    ),
});

/** Na edição tudo é opcional, menos o `id`, que não se mexe. */
const patchPayloadSchema = workspaceFieldsSchema.partial().strict().refine(
  (value) => Object.keys(value).length > 0,
  'Nada para atualizar.'
);

const reorderSchema = z.object({ ids: z.array(z.string()).min(1).max(100) });

const jsonOk = (body: Record<string, unknown>) =>
  NextResponse.json(body, { headers: { 'Cache-Control': 'private, no-store' } });

const badRequest = (message: string, status = 400) =>
  NextResponse.json({ error: message }, { status });

const handleError = (error: unknown, action: string) => {
  const knownSecurityError = securityErrorResponse(error);
  if (knownSecurityError) {
    logSecurityEvent(`[api/admin/document-workspaces] security error (${action})`, {
      error: error instanceof Error ? error.message : 'unknown',
    });
    return knownSecurityError;
  }
  logSecurityEvent(`[api/admin/document-workspaces] unexpected error (${action})`, {
    error: error instanceof Error ? error.message : 'unknown',
  });
  return NextResponse.json({ error: 'Falha ao salvar o espaço de trabalho.' }, { status: 500 });
};

const collectionRef = (db: Firestore) => db.collection(DOCUMENT_WORKSPACES_COLLECTION);

async function loadAll(db: Firestore): Promise<DocumentWorkspace[]> {
  const snapshot = await collectionRef(db).get();
  return parseDocumentWorkspaces(snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id })));
}

/** Quantos documentos do acervo estão num espaço (o acervo sem carimbo é do comercial). */
async function countDocuments(db: Firestore, workspaceId: string): Promise<number> {
  const snapshot = await db.collection(COMMERCIAL_DOCUMENTS_COLLECTION).get();
  return snapshot.docs.filter((doc) => workspaceIdOf(doc.data() ?? {}) === workspaceId).length;
}

const audit = (email: string | null, isNew: boolean) => {
  const now = new Date().toISOString();
  return {
    ...(isNew ? { createdAt: now } : {}),
    updatedAt: now,
    updatedBy: email ?? 'desconhecido',
  };
};

export async function POST(request: Request) {
  try {
    const context = await requireSuperAdmin(request.headers.get('Authorization'));
    const db = getFirestore(getFirebaseAdminApp());
    const action = new URL(request.url).searchParams.get('action');

    if (action === 'seed') {
      const existing = await collectionRef(db).get();
      const existingIds = new Set(existing.docs.map((doc) => doc.id));
      const created: string[] = [];
      const batch = db.batch();
      for (const workspace of FALLBACK_DOCUMENT_WORKSPACES) {
        if (existingIds.has(workspace.id)) continue;
        batch.set(collectionRef(db).doc(workspace.id), {
          ...workspace,
          ...audit(context.email, true),
        });
        created.push(workspace.id);
      }
      if (created.length) await batch.commit();
      logSecurityEvent('[api/admin/document-workspaces] registro padrão gravado', {
        email: context.email,
        created,
      });
      return jsonOk({ ok: true, created });
    }

    const parsed = createPayloadSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return badRequest(parsed.error.issues[0]?.message ?? 'Requisição inválida.');
    }

    const all = await loadAll(db);
    if (all.some((workspace) => workspace.id === parsed.data.id)) {
      return badRequest(`Já existe um espaço com o identificador "${parsed.data.id}".`, 409);
    }

    const order = parsed.data.order ?? Math.max(0, ...all.map((item) => item.order)) + 10;
    const workspace: DocumentWorkspace = { ...parsed.data, order };

    await collectionRef(db).doc(workspace.id).set({ ...workspace, ...audit(context.email, true) });
    logSecurityEvent('[api/admin/document-workspaces] espaço criado', {
      email: context.email,
      workspaceId: workspace.id,
      accessMode: workspace.accessMode,
    });
    return jsonOk({ ok: true, id: workspace.id });
  } catch (error) {
    return handleError(error, 'POST');
  }
}

export async function PATCH(request: Request) {
  try {
    const context = await requireSuperAdmin(request.headers.get('Authorization'));
    const id = new URL(request.url).searchParams.get('id')?.trim();
    if (!id) return badRequest('Informe o espaço.');

    const parsed = patchPayloadSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return badRequest(parsed.error.issues[0]?.message ?? 'Requisição inválida.');
    }

    const db = getFirestore(getFirebaseAdminApp());
    const ref = collectionRef(db).doc(id);
    const snapshot = await ref.get();
    if (!snapshot.exists) return badRequest('Espaço não encontrado no banco.', 404);

    // O espaço comercial é o destino padrão do acervo sem carimbo: não pode sumir das abas.
    if (id === COMMERCIAL_WORKSPACE_ID && parsed.data.active === false) {
      return badRequest(
        'A Biblioteca Comercial não pode ser desativada: é onde fica o acervo sem espaço definido.'
      );
    }

    await ref.update({ ...parsed.data, ...audit(context.email, false) });
    logSecurityEvent('[api/admin/document-workspaces] espaço atualizado', {
      email: context.email,
      workspaceId: id,
      fields: Object.keys(parsed.data),
    });
    return jsonOk({ ok: true });
  } catch (error) {
    return handleError(error, 'PATCH');
  }
}

export async function PUT(request: Request) {
  try {
    const context = await requireSuperAdmin(request.headers.get('Authorization'));
    const parsed = reorderSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return badRequest('Informe { ids: string[] } na ordem desejada.');

    const db = getFirestore(getFirebaseAdminApp());
    const known = new Set((await loadAll(db)).map((workspace) => workspace.id));
    const unknown = parsed.data.ids.find((id) => !known.has(id));
    if (unknown) return badRequest(`O espaço "${unknown}" não está no banco.`, 404);

    const batch = db.batch();
    const stamp = audit(context.email, false);
    // Passo de 10 para caber um espaço entre dois sem reordenar o resto.
    parsed.data.ids.forEach((id, index) => {
      batch.update(collectionRef(db).doc(id), { order: (index + 1) * 10, ...stamp });
    });
    await batch.commit();

    logSecurityEvent('[api/admin/document-workspaces] ordem atualizada', { email: context.email });
    return jsonOk({ ok: true });
  } catch (error) {
    return handleError(error, 'PUT');
  }
}

export async function DELETE(request: Request) {
  try {
    const context = await requireSuperAdmin(request.headers.get('Authorization'));
    const id = new URL(request.url).searchParams.get('id')?.trim();
    if (!id) return badRequest('Informe o espaço.');
    if (id === COMMERCIAL_WORKSPACE_ID) {
      return badRequest('A Biblioteca Comercial não pode ser excluída.', 403);
    }

    const db = getFirestore(getFirebaseAdminApp());
    const ref = collectionRef(db).doc(id);
    const snapshot = await ref.get();
    if (!snapshot.exists) return badRequest('Espaço não encontrado no banco.', 404);

    // Excluir um espaço com acervo deixaria documentos sem aba: mova-os antes.
    const documents = await countDocuments(db, id);
    if (documents > 0) {
      return badRequest(
        `Este espaço ainda tem ${documents} ${documents === 1 ? 'documento' : 'documentos'}. Mova ou exclua o acervo antes.`,
        409
      );
    }

    await ref.delete();
    // As concessões `docs-<id>` ficam nos colaboradores: sem o espaço elas não dão
    // acesso a nada e somem da tela de acessos.
    logSecurityEvent('[api/admin/document-workspaces] espaço excluído', {
      email: context.email,
      workspaceId: id,
    });
    return jsonOk({ ok: true });
  } catch (error) {
    return handleError(error, 'DELETE');
  }
}
