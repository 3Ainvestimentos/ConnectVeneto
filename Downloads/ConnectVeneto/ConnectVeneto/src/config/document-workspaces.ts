import { z } from 'zod';
import seedData from './document-workspaces.seed.json';

/**
 * Espaços de trabalho da biblioteca de documentos — as abas de `/documents`.
 *
 * A fonte de verdade é a coleção Firestore `documentWorkspaces` (um documento por
 * espaço, doc id = `id`). Ela é somente-leitura no client; toda escrita passa por
 * API route com Admin SDK, pelo mesmo motivo de `hubModules`: a permissão mora no
 * documento do colaborador, que as rules não conseguem consultar por e-mail.
 *
 * `document-workspaces.seed.json` é o estado inicial (lido por
 * `scripts/seed-document-workspaces.mjs`) e também o fallback quando a coleção está
 * vazia ou inacessível — a biblioteca nunca fica sem abas por causa do banco.
 *
 * ATENÇÃO, alcance desta separação: ela organiza a visão, não guarda segredo. A
 * coleção do acervo continua legível por qualquer pessoa autenticada e a URL do
 * arquivo no Storage carrega token público — quem tiver o link abre o arquivo mesmo
 * sem ver a aba. Decisão consciente (Victor, 03/12/2026): espaços servem para
 * separar assunto. Para um espaço de fato fechado seriam necessárias listagem por
 * API route e signed URLs com validade.
 *
 * Este módulo é compartilhado entre client e API routes: mantenha-o sem imports de
 * Firebase.
 */

export const DOCUMENT_WORKSPACES_COLLECTION = 'documentWorkspaces';

/** Mesmo formato de slug dos módulos do hub. */
export const WORKSPACE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,39}$/;

/** O espaço que já existia como aba "Biblioteca Comercial". */
export const COMMERCIAL_WORKSPACE_ID = 'comercial';

/**
 * - `all`: aparece para toda a empresa (uma lista vazia de grants revoga a pessoa).
 * - `explicit`: só para quem tem `docs-<id>:view`.
 */
export type DocumentWorkspaceAccessMode = 'all' | 'explicit';

/**
 * Como se publica num espaço.
 * - `assistant`: o fluxo com IA — lê o arquivo, entrevista quem publica e sugere os
 *   metadados. Vale a pena num acervo heterogêneo, onde a descrição é o que faz a
 *   busca encontrar o material.
 * - `simple`: um formulário só — arquivo (ou link), título, descrição e tags. Para
 *   acervo padronizado, em que quem publica já sabe o que escrever e a entrevista só
 *   atrasa.
 */
export type DocumentWorkspaceUploadMode = 'assistant' | 'simple';

export interface DocumentWorkspace {
  id: string;
  label: string;
  description: string;
  /** Nome de ícone lucide, da lista curada em `components/layout/module-icons`. */
  icon: string;
  /** Ordem das abas, crescente. */
  order: number;
  active: boolean;
  accessMode: DocumentWorkspaceAccessMode;
  uploadMode: DocumentWorkspaceUploadMode;
  createdAt?: string;
  updatedAt?: string;
}

const workspaceSchema = z.object({
  id: z.string().regex(WORKSPACE_ID_PATTERN),
  label: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).default(''),
  icon: z.string().trim().max(40).default('folder'),
  order: z.number().int().default(100),
  active: z.boolean().default(true),
  accessMode: z.enum(['all', 'explicit']).default('all'),
  // O padrão é o fluxo que já existia: um espaço gravado antes deste campo mantém a IA.
  uploadMode: z.enum(['assistant', 'simple']).default('assistant'),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});

/** Valida e ordena; um documento quebrado no banco é ignorado, não derruba a tela. */
export function parseDocumentWorkspaces(items: unknown[]): DocumentWorkspace[] {
  const parsed: DocumentWorkspace[] = [];
  for (const item of items) {
    const result = workspaceSchema.safeParse(item);
    if (result.success) parsed.push(result.data);
  }
  return parsed.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'pt-BR'));
}

export const FALLBACK_DOCUMENT_WORKSPACES: DocumentWorkspace[] = parseDocumentWorkspaces(
  seedData as unknown[]
);

/**
 * Chave do espaço dentro de `collaborators.modulePermissions` — o mesmo mapa que já
 * guarda os grants dos módulos do hub, para reaproveitar a API de concessão.
 */
export const workspaceGrantKey = (workspaceId: string): string => `docs-${workspaceId}`;
export const workspaceViewKey = (workspaceId: string): string => `${workspaceGrantKey(workspaceId)}:view`;
export const workspaceManageKey = (workspaceId: string): string => `${workspaceGrantKey(workspaceId)}:manage`;

export interface DocumentWorkspaceAccess {
  canView: boolean;
  canManage: boolean;
}

const DENIED: DocumentWorkspaceAccess = { canView: false, canManage: false };

export interface WorkspaceAccessInput {
  isSuperAdmin?: boolean;
  /** `collaborators.modulePermissions[workspaceGrantKey(id)]`. */
  grants?: string[];
  /**
   * Permissões antigas da Biblioteca Comercial. Valem só para o espaço `comercial`,
   * para ninguém perder acesso no dia em que os espaços entraram.
   */
  legacyView?: boolean;
  legacyManage?: boolean;
}

/** O que uma pessoa pode fazer num espaço. Gerir implica ver. */
export function resolveWorkspaceAccess(
  workspace: Pick<DocumentWorkspace, 'id' | 'active' | 'accessMode'>,
  input: WorkspaceAccessInput
): DocumentWorkspaceAccess {
  if (input.isSuperAdmin) return { canView: true, canManage: true };
  if (!workspace.active) return DENIED;

  const isCommercial = workspace.id === COMMERCIAL_WORKSPACE_ID;
  const legacyManage = isCommercial && !!input.legacyManage;
  const legacyView = isCommercial && !!input.legacyView;

  const grants = Array.isArray(input.grants)
    ? input.grants.filter((grant) => typeof grant === 'string')
    : undefined;

  if (grants === undefined) {
    // Sem registro: vale o padrão do espaço, mais o que as permissões antigas davam.
    const canView = workspace.accessMode === 'all' || legacyView || legacyManage;
    return { canView, canManage: legacyManage };
  }

  const canManage = grants.includes(workspaceManageKey(workspace.id)) || legacyManage;
  const canView = canManage || grants.includes(workspaceViewKey(workspace.id)) || legacyView;
  return { canView, canManage };
}

/**
 * Espaço a que um documento pertence. O acervo anterior aos espaços não tem o campo
 * e pertence ao comercial — por isso o padrão, e não um erro.
 */
export const workspaceIdOf = (document: { workspaceId?: string | null }): string =>
  document.workspaceId || COMMERCIAL_WORKSPACE_ID;
