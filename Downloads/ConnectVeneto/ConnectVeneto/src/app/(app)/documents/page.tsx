"use client";

import { useMemo } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import DocumentRepositoryClient from "@/components/documents/DocumentRepositoryClient";
import CommercialLibraryClient from "@/components/documents/CommercialLibraryClient";
import { useDocuments } from "@/contexts/DocumentsContext";
import { useAuth } from "@/contexts/AuthContext";
import { venetoRepositoryDocuments } from "@/config/veneto-documentos";
import { mergeStaticAndFirestoreDocuments } from "@/lib/document-repository-utils";
import {
  useVisibleDocumentWorkspaces,
  type VisibleWorkspace,
} from "@/hooks/useDocumentWorkspaces";
import { getWorkspaceIcon } from "@/components/documents/workspace-icon";

/** Aba do repositório interno — acervo fixo, fora dos espaços. */
const INTERNAL_TAB = "internos";

export default function DocumentsPage() {
  const { documents } = useDocuments();
  const { permissions, isSuperAdmin } = useAuth();
  const { items: visibleWorkspaces } = useVisibleDocumentWorkspaces();

  const mergedDocuments = useMemo(
    () => mergeStaticAndFirestoreDocuments(documents, venetoRepositoryDocuments),
    [documents]
  );

  const categories = useMemo(
    () => Array.from(new Set(mergedDocuments.map((doc) => doc.category))),
    [mergedDocuments]
  );
  const types = useMemo(
    () => Array.from(new Set(mergedDocuments.map((doc) => doc.type))),
    [mergedDocuments]
  );

  const canViewInternal = isSuperAdmin || permissions.canViewDocuments;

  // A busca de um espaço cobre os dois acervos, mas só entrega internos a quem pode vê-los.
  const searchableInternalDocuments = canViewInternal ? mergedDocuments : [];

  const internalLibrary = (
    <DocumentRepositoryClient
      initialDocuments={mergedDocuments}
      categories={categories}
      types={types}
    />
  );

  const libraryOf = ({ workspace, canManage }: VisibleWorkspace) => (
    <CommercialLibraryClient
      workspace={workspace}
      canManage={canManage}
      internalDocuments={searchableInternalDocuments}
    />
  );

  const tabCount = visibleWorkspaces.length + (canViewInternal ? 1 : 0);

  return (
    <div className="space-y-6 p-6 md:p-8">
      <PageHeader
        title="Repositório de Documentos"
        description="Materiais internos da Vêneto e os acervos de cada espaço de trabalho."
      />

      {tabCount > 1 ? (
        // O primeiro espaço abre por padrão: é a tela de uso durante a reunião.
        <Tabs defaultValue={visibleWorkspaces[0]?.workspace.id ?? INTERNAL_TAB}>
          <TabsList className="font-body">
            {visibleWorkspaces.map(({ workspace }) => {
              const Icon = getWorkspaceIcon(workspace.icon);
              return (
                <TabsTrigger key={workspace.id} value={workspace.id} className="gap-1.5">
                  <Icon className="h-4 w-4" />
                  {workspace.label}
                </TabsTrigger>
              );
            })}
            {canViewInternal && <TabsTrigger value={INTERNAL_TAB}>Documentos internos</TabsTrigger>}
          </TabsList>
          {visibleWorkspaces.map((item) => (
            <TabsContent key={item.workspace.id} value={item.workspace.id} className="mt-4">
              {libraryOf(item)}
            </TabsContent>
          ))}
          {canViewInternal && (
            <TabsContent value={INTERNAL_TAB} className="mt-4">
              {internalLibrary}
            </TabsContent>
          )}
        </Tabs>
      ) : visibleWorkspaces.length === 1 ? (
        libraryOf(visibleWorkspaces[0])
      ) : (
        internalLibrary
      )}
    </div>
  );
}
