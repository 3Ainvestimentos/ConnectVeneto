"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { FolderOpen, Loader2, Plus, Search, Sparkles, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/contexts/AuthContext";
import type { DocumentType } from "@/contexts/DocumentsContext";
import { getCollaboratorUserId, useCollaborators } from "@/contexts/CollaboratorsContext";
import { findCollaboratorByEmail } from "@/lib/email-utils";
import { addDocumentToCollection } from "@/lib/firestore-service";
import {
  isAllowedDocumentInternalPath,
  isSafeRepositoryDownloadUrl,
} from "@/lib/document-repository-utils";
import {
  toUnifiedFromCommercial,
  toUnifiedFromInternal,
  type UnifiedDocument,
} from "@/lib/document-search";
import { toast } from "@/hooks/use-toast";
import { useCommercialDocuments } from "@/hooks/useCommercialDocuments";
import { useDocumentFavorites } from "@/hooks/useDocumentFavorites";
import { useDocumentSearch } from "@/hooks/useDocumentSearch";
import {
  newDocumentViewId,
  useDocumentViewTime,
  type DocumentView,
} from "@/hooks/useDocumentViewTime";
import {
  DOCUMENT_AUDIT_SOURCE,
  DOCUMENT_OPEN_EVENT,
  type DocumentOpenMode,
} from "@/lib/document-audit";
import { useVisibleDocumentWorkspaces } from "@/hooks/useDocumentWorkspaces";
import type { DocumentWorkspace } from "@/config/document-workspaces";
import type { CommercialDocument } from "@/config/biblioteca-comercial";
import { CommercialDocumentCard } from "@/components/documents/CommercialDocumentCard";
import { CommercialUploadDialog } from "@/components/documents/CommercialUploadDialog";
import { DocumentPreviewDialog } from "@/components/documents/DocumentPreviewDialog";
import { FavoritesQuickAccess } from "@/components/documents/FavoritesQuickAccess";
import { InteractiveHtmlDialog } from "@/components/documents/InteractiveHtmlDialog";

interface CommercialLibraryClientProps {
  /** Espaço de trabalho que esta aba mostra. */
  workspace: DocumentWorkspace;
  /** Se esta pessoa pode publicar, editar e excluir neste espaço. */
  canManage: boolean;
  /** Repositório interno já mesclado (estático + Firestore); vazio sem permissão. */
  internalDocuments: DocumentType[];
}

/**
 * Aba de um espaço de trabalho da biblioteca: uma barra de busca que entende
 * descrições em linguagem natural e ordena os cards por aderência, favoritos em
 * acesso rápido e o acervo do espaço abaixo. A busca cobre também o repositório
 * interno, para quem pode vê-lo.
 */
export default function CommercialLibraryClient({
  workspace,
  canManage,
  internalDocuments,
}: CommercialLibraryClientProps) {
  const router = useRouter();
  const { user } = useAuth();
  const { collaborators } = useCollaborators();
  const { documents, loading, createDocument, updateDocument, deleteDocument } =
    useCommercialDocuments(workspace.id);
  const { isFavorite, toggleFavorite } = useDocumentFavorites();
  const { items: visibleWorkspaces } = useVisibleDocumentWorkspaces();

  /** Destinos possíveis ao mover um documento: onde esta pessoa pode publicar. */
  const manageableWorkspaces = useMemo(
    () => visibleWorkspaces.filter((item) => item.canManage).map((item) => item.workspace),
    [visibleWorkspaces]
  );

  const [query, setQuery] = useState("");
  const [previewDocument, setPreviewDocument] = useState<UnifiedDocument | null>(null);
  const [interactiveDocument, setInteractiveDocument] = useState<UnifiedDocument | null>(null);
  /** Abertura em curso no visualizador (PDF, imagem ou HTML), para medir o tempo. */
  const [activeView, setActiveView] = useState<DocumentView | null>(null);
  useDocumentViewTime(activeView);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [editingDocument, setEditingDocument] = useState<CommercialDocument | null>(null);
  const [pendingDeletion, setPendingDeletion] = useState<UnifiedDocument | null>(null);

  const commercialUnified = useMemo(
    () => documents.map(toUnifiedFromCommercial),
    [documents]
  );

  /** O acervo exibido é o comercial; os internos entram só pela busca. */
  const searchableDocuments = useMemo(
    () => [...commercialUnified, ...internalDocuments.map(toUnifiedFromInternal)],
    [commercialUnified, internalDocuments]
  );

  const { results, isSearching, isRanked, error } = useDocumentSearch(
    searchableDocuments,
    query,
    workspace.id
  );

  const isSearchActive = query.trim().length >= 2;
  const displayedDocuments = isSearchActive ? results : commercialUnified;

  /**
   * Onde o material vai abrir. A auditoria registra isso junto da abertura porque é
   * o que explica quais aberturas têm tempo de permanência e quais não têm: só o
   * visualizador do Connect fica sob o nosso relógio.
   */
  const resolveOpenMode = (document: UnifiedDocument): DocumentOpenMode => {
    if (isAllowedDocumentInternalPath(document.internalPath)) return "internal";
    if (document.sourceType !== "upload") return "external";
    if (document.kind === "pdf" || document.kind === "image" || document.kind === "html") {
      return "viewer";
    }
    if (document.kind === "audio") return "inline";
    return "external";
  };

  /**
   * Registra o momento exato da abertura em `audit_logs` e devolve a abertura para o
   * relógio de permanência (só no visualizador).
   */
  const logAccess = (
    document: UnifiedDocument,
    openMode: DocumentOpenMode
  ): DocumentView | null => {
    const currentUserCollab = findCollaboratorByEmail(collaborators, user?.email);
    if (!user || !currentUserCollab) return null;
    const view: DocumentView = {
      viewId: newDocumentViewId(),
      documentId: document.id,
      documentName: document.title,
      contentType: document.kind,
      source: DOCUMENT_AUDIT_SOURCE,
      segment: document.segment,
      userId: getCollaboratorUserId(currentUserCollab),
      userName: currentUserCollab.name,
      userEmail: currentUserCollab.email ?? user.email ?? undefined,
      workspaceId: workspace.id,
      workspaceLabel: workspace.label,
    };
    void addDocumentToCollection("audit_logs", {
      eventType: DOCUMENT_OPEN_EVENT,
      userId: view.userId,
      userName: view.userName,
      timestamp: new Date().toISOString(),
      details: {
        viewId: view.viewId,
        documentId: document.id,
        documentName: document.title,
        contentId: document.id,
        contentTitle: document.title,
        contentType: document.kind,
        source: DOCUMENT_AUDIT_SOURCE,
        segment: document.segment,
        workspaceId: workspace.id,
        workspaceLabel: workspace.label,
        userEmail: view.userEmail ?? null,
        openMode,
        timeTracked: openMode === "viewer",
        tags: document.tags ?? [],
      },
    });
    return openMode === "viewer" ? view : null;
  };

  /**
   * PDF e imagem do Storage abrem no visualizador; HTML sobe uma instância isolada
   * do sistema; áudio toca no card; o resto sai do app.
   */
  const handleOpen = (document: UnifiedDocument) => {
    const openMode = resolveOpenMode(document);

    if (openMode === "internal" && document.internalPath) {
      logAccess(document, openMode);
      router.push(document.internalPath);
      return;
    }

    if (!isSafeRepositoryDownloadUrl(document.downloadUrl)) {
      toast({
        title: "Link inválido",
        description: "Este documento não tem um endereço HTTPS seguro. Avise um administrador.",
        variant: "destructive",
      });
      return;
    }

    const view = logAccess(document, openMode);

    if (
      (document.kind === "pdf" || document.kind === "image") &&
      document.sourceType === "upload"
    ) {
      setPreviewDocument(document);
      setActiveView(view);
      return;
    }
    if (document.kind === "html" && document.sourceType === "upload") {
      setInteractiveDocument(document);
      setActiveView(view);
      return;
    }
    if (document.kind === "audio" && document.sourceType === "upload") {
      return;
    }
    window.open(document.downloadUrl, "_blank", "noopener,noreferrer");
  };

  const handleDelete = async () => {
    if (!pendingDeletion) return;
    try {
      await deleteDocument(pendingDeletion.id);
      toast({ title: "Documento excluído" });
    } catch (caught) {
      toast({
        title: "Falha ao excluir",
        description: caught instanceof Error ? caught.message : "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setPendingDeletion(null);
    }
  };

  const favoriteItems = searchableDocuments
    .filter((document) => isFavorite(document.segment, document.id))
    .map((document) => ({
      id: document.key,
      label: document.title,
      onOpen: () => handleOpen(document),
    }));

  const renderCard = (document: UnifiedDocument) => (
    <CommercialDocumentCard
      key={document.key}
      document={document}
      isFavorite={isFavorite(document.segment, document.id)}
      onToggleFavorite={() => void toggleFavorite(document.segment, document.id)}
      onOpen={handleOpen}
      canManage={canManage}
      onEdit={(target) => {
        const original = documents.find((item) => item.id === target.id);
        if (!original) return;
        setEditingDocument(original);
        setUploadOpen(true);
      }}
      onDelete={setPendingDeletion}
    />
  );

  return (
    <div className="space-y-4">
      <FavoritesQuickAccess items={favoriteItems} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xl">
          <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Descreva o material: “lâmina do fundo de crédito privado”"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Buscar documentos por descrição"
            className="pl-10 pr-10 font-body"
          />
          {isSearching ? (
            <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          ) : (
            query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Limpar busca"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            )
          )}
        </div>
        {canManage && (
          <Button
            onClick={() => {
              setEditingDocument(null);
              setUploadOpen(true);
            }}
            className="font-body"
          >
            <Plus className="mr-1.5 h-4 w-4" />
            Adicionar documento
          </Button>
        )}
      </div>

      {isSearchActive && (
        <p className="flex items-center gap-1.5 font-body text-sm text-muted-foreground">
          {isRanked && <Sparkles className="h-3.5 w-3.5 text-primary" />}
          {displayedDocuments.length === 0
            ? "Nenhum documento encontrado. Tente descrever de outro jeito."
            : `${displayedDocuments.length} ${
                displayedDocuments.length === 1 ? "documento" : "documentos"
              }${isRanked ? ", em ordem de aderência ao que você pediu" : ""}`}
          {error && " · busca por IA indisponível, exibindo correspondência por texto"}
        </p>
      )}

      {loading && documents.length === 0 ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : displayedDocuments.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {displayedDocuments.map(renderCard)}
        </div>
      ) : (
        !isSearchActive && (
          <div className="py-12 text-center">
            <FolderOpen className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
            <p className="font-headline text-xl font-semibold text-muted-foreground">
              {workspace.label} ainda está vazia.
            </p>
            <p className="font-body text-muted-foreground">
              {canManage
                ? "Use “Adicionar documento” para publicar o primeiro material."
                : "Peça a quem cuida deste espaço para publicar os materiais."}
            </p>
          </div>
        )
      )}

      <DocumentPreviewDialog
        title={previewDocument?.title ?? ""}
        description={previewDocument?.description}
        url={previewDocument?.downloadUrl ?? null}
        kind={previewDocument?.kind === "image" ? "image" : "pdf"}
        onClose={() => {
          setPreviewDocument(null);
          setActiveView(null);
        }}
      />

      <InteractiveHtmlDialog
        title={interactiveDocument?.title ?? ""}
        description={interactiveDocument?.description}
        url={interactiveDocument?.downloadUrl ?? null}
        onClose={() => {
          setInteractiveDocument(null);
          setActiveView(null);
        }}
      />

      <CommercialUploadDialog
        workspace={workspace}
        open={uploadOpen}
        onOpenChange={(open) => {
          setUploadOpen(open);
          if (!open) setEditingDocument(null);
        }}
        editing={editingDocument}
        manageableWorkspaces={manageableWorkspaces}
        onCreate={createDocument}
        onUpdate={updateDocument}
      />

      <AlertDialog
        open={!!pendingDeletion}
        onOpenChange={(open) => !open && setPendingDeletion(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-headline">Excluir documento?</AlertDialogTitle>
            <AlertDialogDescription className="font-body">
              “{pendingDeletion?.title}” sai da biblioteca para todos os usuários
              {pendingDeletion?.sourceType === "upload" ? " e o arquivo é apagado" : ""}. Esta ação
              não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="font-body">Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleDelete()} className="font-body">
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
