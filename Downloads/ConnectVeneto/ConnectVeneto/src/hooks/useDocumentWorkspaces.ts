"use client";

import { useEffect, useMemo } from 'react';
import { useFirestoreCollection } from '@/hooks/useFirestoreCollection';
import { useAuth } from '@/contexts/AuthContext';
import { useCollaborators } from '@/contexts/CollaboratorsContext';
import { findCollaboratorByEmail } from '@/lib/email-utils';
import {
  DOCUMENT_WORKSPACES_COLLECTION,
  FALLBACK_DOCUMENT_WORKSPACES,
  parseDocumentWorkspaces,
  resolveWorkspaceAccess,
  workspaceGrantKey,
  type DocumentWorkspace,
} from '@/config/document-workspaces';

let warnedFallback = false;

/**
 * Espaços de trabalho da biblioteca em tempo real (`documentWorkspaces`), validados
 * e ordenados. Com a coleção vazia ou inacessível (rules não publicadas, banco não
 * semeado, erro de rede), devolve o seed embutido — a biblioteca abre do mesmo
 * jeito que antes dos espaços existirem.
 */
export function useDocumentWorkspaces(): {
  workspaces: DocumentWorkspace[];
  loading: boolean;
  isFallback: boolean;
} {
  const { items, loading } = useFirestoreCollection<DocumentWorkspace>(DOCUMENT_WORKSPACES_COLLECTION);

  const parsed = useMemo(() => parseDocumentWorkspaces(items as unknown[]), [items]);
  const isFallback = parsed.length === 0;

  useEffect(() => {
    if (isFallback && !loading && !warnedFallback) {
      warnedFallback = true;
      console.warn(
        '[documentWorkspaces] coleção vazia ou inacessível; usando o registro embutido (document-workspaces.seed.json).'
      );
    }
  }, [isFallback, loading]);

  return {
    workspaces: isFallback ? FALLBACK_DOCUMENT_WORKSPACES : parsed,
    loading,
    isFallback,
  };
}

export interface VisibleWorkspace {
  workspace: DocumentWorkspace;
  /** Pode publicar, editar e excluir neste espaço. */
  canManage: boolean;
}

/**
 * Os espaços que a pessoa logada enxerga, na ordem das abas. Usado pela página e
 * pelo layout de `/documents` — os dois precisam da mesma resposta para que o
 * guarda da rota não mande embora quem só tem acesso a um espaço.
 */
export function useVisibleDocumentWorkspaces(): { items: VisibleWorkspace[]; loading: boolean } {
  const { user, permissions, isSuperAdmin } = useAuth();
  const { collaborators, loading: loadingCollaborators } = useCollaborators();
  const { workspaces, loading } = useDocumentWorkspaces();

  const items = useMemo(() => {
    const collaborator = findCollaboratorByEmail(collaborators, user?.email);
    return workspaces
      .map((workspace) => ({
        workspace,
        access: resolveWorkspaceAccess(workspace, {
          isSuperAdmin,
          grants: collaborator?.modulePermissions?.[workspaceGrantKey(workspace.id)],
          legacyView: permissions.canViewBibliotecaComercial,
          legacyManage: permissions.canManageBibliotecaComercial,
        }),
      }))
      .filter((item) => item.access.canView)
      .map(({ workspace, access }) => ({ workspace, canManage: access.canManage }));
  }, [
    workspaces,
    collaborators,
    user?.email,
    isSuperAdmin,
    permissions.canViewBibliotecaComercial,
    permissions.canManageBibliotecaComercial,
  ]);

  return { items, loading: loading || loadingCollaborators };
}
