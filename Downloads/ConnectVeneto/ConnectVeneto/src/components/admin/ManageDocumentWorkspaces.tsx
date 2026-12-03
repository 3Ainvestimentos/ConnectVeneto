"use client";

import React, { useMemo, useState } from 'react';
import { getAuth } from 'firebase/auth';
import { ArrowDown, ArrowUp, Database, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import SuperAdminGuard from '@/components/auth/SuperAdminGuard';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { toast } from '@/hooks/use-toast';
import { getFirebaseApp } from '@/lib/firebase';
import { useFirestoreCollection } from '@/hooks/useFirestoreCollection';
import { useDocumentWorkspaces } from '@/hooks/useDocumentWorkspaces';
import {
  canonicalWorkspaceIconName,
  getWorkspaceIcon,
  WORKSPACE_ICON_NAMES,
} from '@/components/documents/workspace-icon';
import {
  COMMERCIAL_DOCUMENTS_COLLECTION,
  type CommercialDocument,
} from '@/config/biblioteca-comercial';
import {
  COMMERCIAL_WORKSPACE_ID,
  WORKSPACE_ID_PATTERN,
  workspaceIdOf,
  workspaceManageKey,
  workspaceViewKey,
  type DocumentWorkspace,
  type DocumentWorkspaceAccessMode,
  type DocumentWorkspaceUploadMode,
} from '@/config/document-workspaces';

const API = '/api/admin/document-workspaces';

async function adminRequest<T = Record<string, unknown>>(
  url: string,
  init: { method: string; body?: unknown }
): Promise<T> {
  const currentUser = getAuth(getFirebaseApp()).currentUser;
  if (!currentUser) throw new Error('Sessão expirada. Entre novamente para continuar.');
  const token = await currentUser.getIdToken();
  const response = await fetch(url, {
    method: init.method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const payload = (await response.json().catch(() => null)) as ({ error?: string } & T) | null;
  if (!response.ok) throw new Error(payload?.error ?? 'Não foi possível concluir a operação.');
  return (payload ?? {}) as T;
}

const notifyError = (error: unknown) =>
  toast({
    title: 'Erro',
    description: error instanceof Error ? error.message : 'Ocorreu um erro desconhecido.',
    variant: 'destructive',
  });

/** Sugere o identificador a partir do nome, como o slug de um módulo. */
const slugify = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

type FormState = {
  id: string;
  label: string;
  description: string;
  icon: string;
  active: boolean;
  accessMode: DocumentWorkspaceAccessMode;
  uploadMode: DocumentWorkspaceUploadMode;
};

const EMPTY_FORM: FormState = {
  id: '',
  label: '',
  description: '',
  icon: 'FolderOpen',
  active: true,
  accessMode: 'explicit',
  uploadMode: 'assistant',
};

const ACCESS_MODE_LABEL: Record<DocumentWorkspaceAccessMode, string> = {
  all: 'Toda a empresa',
  explicit: 'Só quem recebe acesso',
};

const UPLOAD_MODE_LABEL: Record<DocumentWorkspaceUploadMode, string> = {
  assistant: 'Assistente de IA',
  simple: 'Formulário simples',
};

/* ------------------------------------------------------------------------ */
/* Formulário                                                               */
/* ------------------------------------------------------------------------ */

function WorkspaceForm({
  open,
  editing,
  onOpenChange,
}: {
  open: boolean;
  editing: DocumentWorkspace | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [idTouched, setIdTouched] = useState(false);

  // Reabrir começa do zero, ou dos dados do espaço em edição.
  React.useEffect(() => {
    if (!open) return;
    setIdTouched(!!editing);
    setForm(
      editing
        ? {
            id: editing.id,
            label: editing.label,
            description: editing.description,
            icon: canonicalWorkspaceIconName(editing.icon),
            active: editing.active,
            accessMode: editing.accessMode,
            uploadMode: editing.uploadMode,
          }
        : EMPTY_FORM
    );
  }, [open, editing]);

  const idError =
    !editing && form.id && !WORKSPACE_ID_PATTERN.test(form.id)
      ? 'Use letras minúsculas, números e hífen (2 a 40 caracteres).'
      : null;

  const save = async () => {
    if (form.label.trim().length < 2) {
      toast({ title: 'Dê um nome ao espaço', variant: 'destructive' });
      return;
    }
    if (!editing && !WORKSPACE_ID_PATTERN.test(form.id)) {
      toast({ title: 'Identificador inválido', description: idError ?? '', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const fields = {
        label: form.label.trim(),
        description: form.description.trim(),
        icon: form.icon,
        active: form.active,
        accessMode: form.accessMode,
        uploadMode: form.uploadMode,
      };
      if (editing) {
        await adminRequest(`${API}?id=${encodeURIComponent(editing.id)}`, {
          method: 'PATCH',
          body: fields,
        });
        toast({ title: 'Espaço atualizado' });
      } else {
        await adminRequest(API, { method: 'POST', body: { id: form.id, ...fields } });
        toast({
          title: 'Espaço criado',
          description:
            fields.accessMode === 'explicit'
              ? 'Agora dê acesso às pessoas na aba Acessos.'
              : 'Já aparece para toda a empresa em Documentos.',
        });
      }
      // A lista é realtime: o documento gravado chega sozinho na tabela.
      onOpenChange(false);
    } catch (error) {
      notifyError(error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing ? `Editar ${editing.label}` : 'Novo espaço de trabalho'}</DialogTitle>
          <DialogDescription>
            Cada espaço é uma aba em Documentos, com acervo e permissão próprios.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-2">
          <div className="grid gap-2">
            <Label htmlFor="workspace-label">Nome da aba</Label>
            <Input
              id="workspace-label"
              value={form.label}
              placeholder="Jurídico"
              onChange={(event) => {
                const label = event.target.value;
                setForm((current) => ({
                  ...current,
                  label,
                  id: !editing && !idTouched ? slugify(label) : current.id,
                }));
              }}
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="workspace-id">Identificador</Label>
            <Input
              id="workspace-id"
              value={form.id}
              disabled={!!editing}
              placeholder="juridico"
              onChange={(event) => {
                setIdTouched(true);
                setForm((current) => ({ ...current, id: event.target.value.trim().toLowerCase() }));
              }}
            />
            <p className="text-xs text-muted-foreground">
              {editing
                ? 'O identificador não muda: é a chave do acesso e o carimbo de cada documento.'
                : idError ??
                  `Vira as chaves de acesso ${form.id ? `${workspaceViewKey(form.id)} e ${workspaceManageKey(form.id)}` : 'docs-<id>:view e docs-<id>:manage'}.`}
            </p>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="workspace-description">Descrição</Label>
            <Textarea
              id="workspace-description"
              rows={2}
              value={form.description}
              placeholder="Contratos e pareceres para consulta da equipe."
              onChange={(event) =>
                setForm((current) => ({ ...current, description: event.target.value }))
              }
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label>Ícone</Label>
              <Select
                value={form.icon}
                onValueChange={(icon) => setForm((current) => ({ ...current, icon }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {WORKSPACE_ICON_NAMES.map((name) => {
                    const Icon = getWorkspaceIcon(name);
                    return (
                      <SelectItem key={name} value={name}>
                        <span className="flex items-center gap-2">
                          <Icon className="h-4 w-4" />
                          {name}
                        </span>
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-2">
              <Label>Quem vê a aba</Label>
              <Select
                value={form.accessMode}
                onValueChange={(accessMode) =>
                  setForm((current) => ({
                    ...current,
                    accessMode: accessMode as DocumentWorkspaceAccessMode,
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="explicit">{ACCESS_MODE_LABEL.explicit}</SelectItem>
                  <SelectItem value="all">{ACCESS_MODE_LABEL.all}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-2">
            <Label>Como se publica</Label>
            <Select
              value={form.uploadMode}
              onValueChange={(uploadMode) =>
                setForm((current) => ({
                  ...current,
                  uploadMode: uploadMode as DocumentWorkspaceUploadMode,
                }))
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="assistant">{UPLOAD_MODE_LABEL.assistant}</SelectItem>
                <SelectItem value="simple">{UPLOAD_MODE_LABEL.simple}</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {form.uploadMode === 'assistant'
                ? 'A IA lê o arquivo, pergunta o que faltou e sugere título, descrição e tags.'
                : 'Uma tela só: arquivo (ou link), título, descrição e tags, escritos à mão.'}
            </p>
          </div>

          <label className="flex items-center justify-between gap-3 rounded-lg border p-3">
            <span>
              <span className="block text-sm font-medium">Aba ativa</span>
              <span className="block text-xs text-muted-foreground">
                Desativada, some de Documentos para todos, menos super admins.
              </span>
            </span>
            <Switch
              checked={form.active}
              disabled={!!editing && editing.id === COMMERCIAL_WORKSPACE_ID}
              onCheckedChange={(active) => setForm((current) => ({ ...current, active }))}
            />
          </label>

          <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
            A separação organiza a visão, não guarda segredo: o acervo continua legível
            por qualquer pessoa autenticada e o link do arquivo abre sem ver a aba. Não
            use um espaço para documento confidencial.
          </p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {editing ? 'Salvar' : 'Criar espaço'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------------ */
/* Tabela                                                                   */
/* ------------------------------------------------------------------------ */

function WorkspacesTable() {
  const { workspaces, loading, isFallback } = useDocumentWorkspaces();
  const { items: documents } = useFirestoreCollection<CommercialDocument>(
    COMMERCIAL_DOCUMENTS_COLLECTION
  );
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DocumentWorkspace | null>(null);
  const [pendingDeletion, setPendingDeletion] = useState<DocumentWorkspace | null>(null);
  const [busy, setBusy] = useState(false);

  const countByWorkspace = useMemo(() => {
    const counts = new Map<string, number>();
    for (const document of documents) {
      const id = workspaceIdOf(document);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  }, [documents]);

  const run = async (action: () => Promise<unknown>, success?: string) => {
    setBusy(true);
    try {
      await action();
      if (success) toast({ title: success });
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  };

  const move = (index: number, direction: -1 | 1) => {
    const next = [...workspaces];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    void run(() => adminRequest(API, { method: 'PUT', body: { ids: next.map((item) => item.id) } }));
  };

  const toggleActive = (workspace: DocumentWorkspace, active: boolean) =>
    void run(() =>
      adminRequest(`${API}?id=${encodeURIComponent(workspace.id)}`, {
        method: 'PATCH',
        body: { active },
      })
    );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Espaços da biblioteca</CardTitle>
            <CardDescription>
              As abas de Documentos. Quem pode publicar em cada uma é definido na aba
              Acessos, pessoa a pessoa.
            </CardDescription>
          </div>
          <div className="flex shrink-0 gap-2">
            {isFallback && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => adminRequest(`${API}?action=seed`, { method: 'POST' }),
                    'Registro padrão gravado'
                  )
                }
              >
                <Database className="mr-2 h-4 w-4" />
                Gravar registro padrão
              </Button>
            )}
            <Button
              disabled={busy}
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus className="mr-2 h-4 w-4" />
              Novo espaço
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {isFallback && !loading && (
            <p className="mb-4 rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
              A coleção <code>documentWorkspaces</code> está vazia ou inacessível. A
              biblioteca está usando o registro embutido — grave o registro padrão para
              poder editar as abas.
            </p>
          )}
          {loading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-24">Ordem</TableHead>
                    <TableHead>Espaço</TableHead>
                    <TableHead>Quem vê</TableHead>
                    <TableHead>Publicação</TableHead>
                    <TableHead className="text-right">Documentos</TableHead>
                    <TableHead className="w-24">Ativa</TableHead>
                    <TableHead className="w-24 text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {workspaces.map((workspace, index) => {
                    const Icon = getWorkspaceIcon(workspace.icon);
                    const documentCount = countByWorkspace.get(workspace.id) ?? 0;
                    const isCommercial = workspace.id === COMMERCIAL_WORKSPACE_ID;
                    return (
                      <TableRow key={workspace.id}>
                        <TableCell>
                          <div className="flex gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              disabled={busy || isFallback || index === 0}
                              onClick={() => move(index, -1)}
                              aria-label={`Subir ${workspace.label}`}
                            >
                              <ArrowUp className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              disabled={busy || isFallback || index === workspaces.length - 1}
                              onClick={() => move(index, 1)}
                              aria-label={`Descer ${workspace.label}`}
                            >
                              <ArrowDown className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-start gap-2">
                            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                            <div className="min-w-0">
                              <div className="font-medium">{workspace.label}</div>
                              <div className="truncate text-xs text-muted-foreground">
                                {workspace.description || workspace.id}
                              </div>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={workspace.accessMode === 'all' ? 'secondary' : 'outline'}>
                            {ACCESS_MODE_LABEL[workspace.accessMode]}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">
                            {UPLOAD_MODE_LABEL[workspace.uploadMode]}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{documentCount}</TableCell>
                        <TableCell>
                          <Switch
                            checked={workspace.active}
                            disabled={busy || isFallback || isCommercial}
                            onCheckedChange={(active) => toggleActive(workspace, active)}
                            aria-label={`Aba ${workspace.label} ativa`}
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            disabled={isFallback}
                            onClick={() => {
                              setEditing(workspace);
                              setFormOpen(true);
                            }}
                            aria-label={`Editar ${workspace.label}`}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive"
                            disabled={isFallback || isCommercial || documentCount > 0}
                            onClick={() => setPendingDeletion(workspace)}
                            aria-label={`Excluir ${workspace.label}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
          <p className="mt-4 text-xs text-muted-foreground">
            A Biblioteca Comercial não pode ser desativada nem excluída: é o espaço do
            acervo que não tem outro. Um espaço só é excluído depois de ficar sem
            documentos.
          </p>
        </CardContent>
      </Card>

      <WorkspaceForm
        open={formOpen}
        editing={editing}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
      />

      <AlertDialog
        open={!!pendingDeletion}
        onOpenChange={(open) => !open && setPendingDeletion(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {pendingDeletion?.label}?</AlertDialogTitle>
            <AlertDialogDescription>
              A aba some de Documentos para todo mundo. Os acessos já concedidos a este
              espaço ficam guardados, mas deixam de valer para qualquer coisa.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = pendingDeletion;
                setPendingDeletion(null);
                if (target) {
                  void run(
                    () =>
                      adminRequest(`${API}?id=${encodeURIComponent(target.id)}`, {
                        method: 'DELETE',
                      }),
                    'Espaço excluído'
                  );
                }
              }}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Cadastro das abas da biblioteca de documentos. Só super admin. */
export function ManageDocumentWorkspaces() {
  return (
    <SuperAdminGuard>
      <WorkspacesTable />
    </SuperAdminGuard>
  );
}
