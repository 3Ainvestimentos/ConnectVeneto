/**
 * Auditoria de uso dos materiais da Biblioteca Comercial.
 *
 * O que a auditoria precisa responder (pedido de compliance, SOX): quem abriu, qual
 * material, o momento exato da abertura, quanto tempo ficou aberto e quanto desse
 * tempo a ferramenta esteve de fato em foco na tela da pessoa.
 *
 * Não registramos para qual cliente o material foi usado: pedir isso na abertura
 * viraria barreira de uso. O cruzamento com o cliente é feito depois, fora daqui,
 * confrontando o horário da abertura com a agenda (Google Agenda, Granola) de quem
 * abriu — por isso os horários saem em ISO 8601, com fuso, prontos para cruzar.
 *
 * Este módulo é compartilhado entre o visualizador e o painel de auditoria: mantenha-o
 * sem imports de Firebase e sem React.
 */

import { COMMERCIAL_WORKSPACE_ID, workspaceIdOf } from '@/config/document-workspaces';

/** Abertura de um material. O nome do evento é histórico (antes só havia download). */
export const DOCUMENT_OPEN_EVENT = 'document_download';

/** Trecho de permanência de uma abertura. Vários por abertura, ligados pelo `viewId`. */
export const DOCUMENT_VIEW_TIME_EVENT = 'document_view_time';

/** `details.source` dos eventos da Biblioteca Comercial. */
export const DOCUMENT_AUDIT_SOURCE = 'biblioteca_comercial';

/**
 * Como o material foi aberto — explica por que algumas aberturas não têm tempo:
 * - `viewer`: abriu dentro do Connect (PDF, imagem ou sistema HTML). Tem tempo.
 * - `inline`: tocou no próprio card (áudio); o Connect não mede a escuta.
 * - `external`: abriu em outra aba ou baixou (link, PPT). O Connect perde o rastro.
 * - `internal`: é uma página do próprio app (ex.: glossário); o tempo entra em `moduleUsage`.
 */
export type DocumentOpenMode = 'viewer' | 'inline' | 'external' | 'internal';

/** Por que o trecho de permanência foi fechado. */
export type DocumentViewEndReason =
  /** Fechou o visualizador. */
  | 'closed'
  /** Trocou de aba, minimizou ou fechou o navegador. */
  | 'hidden'
  /** Trecho longo demais: gravamos um parcial para não perder o registro. */
  | 'partial';

/** Campos de `details` comuns aos dois eventos. */
export interface DocumentAuditBase {
  /** Liga a abertura aos trechos de permanência dela. */
  viewId?: string;
  documentId?: string;
  documentName?: string;
  /** Espelha documentId/documentName: o painel de conteúdos lê por estes nomes. */
  contentId?: string;
  contentTitle?: string;
  /** pdf | image | html | ppt | audio | link … */
  contentType?: string;
  source?: string;
  /** `commercial` (biblioteca comercial) ou `internal` (repositório interno). */
  segment?: string;
  /** E-mail de quem abriu — a chave para cruzar com a agenda da pessoa. */
  userEmail?: string;
  /** Espaço de trabalho (aba) de onde o material foi aberto. */
  workspaceId?: string;
  workspaceLabel?: string;
}

export interface DocumentOpenDetails extends DocumentAuditBase {
  openMode?: DocumentOpenMode;
  /** Se esta abertura gera registros de tempo (`viewer`). */
  timeTracked?: boolean;
  tags?: string[];
}

export interface DocumentViewTimeDetails extends DocumentAuditBase {
  /** Início do trecho (ISO 8601 com fuso). */
  startedAt?: string | null;
  /** Fim do trecho (ISO 8601 com fuso). */
  endedAt?: string;
  /** Segundos com a ferramenta em foco na tela — a medida "uso efetivo". */
  durationSeconds?: number;
  /** Segundos de relógio com a ferramenta aberta no trecho, em foco ou não. */
  openSeconds?: number;
  endReason?: DocumentViewEndReason;
}

export type DocumentAuditEvent = {
  id: string;
  eventType: string;
  userId?: string | null;
  userName?: string;
  /** ISO 8601 do momento em que o evento foi gravado. */
  timestamp: string;
  details?: (DocumentOpenDetails & DocumentViewTimeDetails) | null;
};

/** Uma abertura consolidada: a linha que o auditor lê e exporta. */
export interface DocumentUsageRow {
  /** `viewId` quando existe; senão o id do evento de abertura. */
  key: string;
  userId: string | null;
  userName: string;
  userEmail: string;
  documentId: string;
  documentName: string;
  contentType: string;
  /** Espaço (aba) de onde o material foi aberto. Registro antigo, sem o campo,
   *  é do espaço comercial — antes dos espaços, toda a biblioteca era ele. */
  workspaceId: string;
  /** Rótulo gravado junto do evento; vazio quando o registro é anterior aos espaços. */
  workspaceLabel: string;
  openMode: DocumentOpenMode | null;
  /** Momento exato da abertura (ISO). */
  openedAt: string;
  /** Último sinal de presença nesta abertura (ISO); null quando não há tempo medido. */
  lastSeenAt: string | null;
  /** Segundos em foco somados nos trechos. */
  focusSeconds: number;
  /** Segundos de relógio com o material aberto, somados nos trechos. */
  openSeconds: number;
  /** Quantos trechos de permanência compõem esta abertura. */
  segments: number;
  /** Abertura sem nenhum trecho: abriu fora do Connect ou saiu antes de 1 segundo. */
  timeTracked: boolean;
}

/** Rótulo de duração preciso o bastante para auditoria (h:mm:ss / m:ss / Ns). */
export const formatPreciseDuration = (totalSeconds: number): string => {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
  if (minutes > 0) return `${minutes}:${String(rest).padStart(2, '0')}`;
  return `${seconds}s`;
};

export const DOCUMENT_OPEN_MODE_LABEL: Record<DocumentOpenMode, string> = {
  viewer: 'Visualizador do Connect',
  inline: 'Tocado no card',
  external: 'Fora do Connect',
  internal: 'Página do app',
};

/** Eventos de auditoria que descrevem uso de material da biblioteca. */
export const isDocumentAuditEvent = (event: DocumentAuditEvent): boolean =>
  event.eventType === DOCUMENT_OPEN_EVENT || event.eventType === DOCUMENT_VIEW_TIME_EVENT;

/**
 * Junta aberturas e trechos de permanência numa linha por abertura.
 *
 * Trechos órfãos (a abertura ficou fora do período consultado, ou é anterior ao
 * registro de tempo) viram uma linha própria, para nenhum uso sumir do relatório.
 * As linhas saem da mais recente para a mais antiga.
 */
export function buildDocumentUsageRows(events: DocumentAuditEvent[]): DocumentUsageRow[] {
  const rows = new Map<string, DocumentUsageRow>();

  const upsert = (key: string, event: DocumentAuditEvent): DocumentUsageRow => {
    const details = event.details ?? {};
    const existing = rows.get(key);
    if (existing) return existing;
    const row: DocumentUsageRow = {
      key,
      userId: event.userId ?? null,
      userName: event.userName || 'Pessoa não identificada',
      userEmail: details.userEmail ?? '',
      documentId: details.documentId || details.contentId || '',
      documentName: details.documentName || details.contentTitle || 'Material não identificado',
      contentType: details.contentType || '',
      workspaceId: workspaceIdOf(details),
      workspaceLabel: details.workspaceLabel || '',
      openMode: details.openMode ?? null,
      openedAt: event.timestamp,
      lastSeenAt: null,
      focusSeconds: 0,
      openSeconds: 0,
      segments: 0,
      timeTracked: false,
    };
    rows.set(key, row);
    return row;
  };

  // Aberturas primeiro: elas carregam o momento exato e o modo de abertura.
  for (const event of events.filter((item) => item.eventType === DOCUMENT_OPEN_EVENT)) {
    const key = event.details?.viewId || event.id;
    const row = upsert(key, event);
    row.openedAt = event.timestamp;
    if (event.details?.openMode) row.openMode = event.details.openMode;
    if (event.details?.userEmail) row.userEmail = event.details.userEmail;
    // A abertura é a fonte mais confiável do espaço: ela sabe de qual aba partiu.
    row.workspaceId = workspaceIdOf(event.details ?? {});
    if (event.details?.workspaceLabel) row.workspaceLabel = event.details.workspaceLabel;
  }

  for (const event of events.filter((item) => item.eventType === DOCUMENT_VIEW_TIME_EVENT)) {
    const details = event.details ?? {};
    const key = details.viewId || event.id;
    const row = upsert(key, event);
    const startedAt = details.startedAt ?? null;
    const endedAt = details.endedAt ?? event.timestamp;

    row.focusSeconds += Math.max(0, details.durationSeconds ?? 0);
    row.openSeconds += Math.max(0, details.openSeconds ?? details.durationSeconds ?? 0);
    row.segments += 1;
    row.timeTracked = true;
    if (!row.userEmail && details.userEmail) row.userEmail = details.userEmail;
    // Trecho órfão: o começo do primeiro trecho é o melhor palpite de abertura.
    if (!events.some((item) => item.eventType === DOCUMENT_OPEN_EVENT && (item.details?.viewId || item.id) === key)) {
      if (startedAt && startedAt < row.openedAt) row.openedAt = startedAt;
    }
    if (!row.lastSeenAt || endedAt > row.lastSeenAt) row.lastSeenAt = endedAt;
  }

  return [...rows.values()].sort((a, b) => b.openedAt.localeCompare(a.openedAt));
}

/** Materiais distintos presentes nas linhas, para o filtro do painel. */
export function listUsedDocuments(rows: DocumentUsageRow[]): { id: string; name: string }[] {
  const byId = new Map<string, string>();
  for (const row of rows) {
    if (!row.documentId) continue;
    if (!byId.has(row.documentId)) byId.set(row.documentId, row.documentName);
  }
  return [...byId.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/**
 * Nome do espaço para exibir. Registro anterior aos espaços não traz rótulo: cai
 * no nome histórico da aba, que é de onde ele veio.
 */
export const workspaceLabelOf = (row: Pick<DocumentUsageRow, 'workspaceId' | 'workspaceLabel'>): string => {
  if (row.workspaceLabel) return row.workspaceLabel;
  return row.workspaceId === COMMERCIAL_WORKSPACE_ID ? 'Biblioteca Comercial' : row.workspaceId;
};

/** Espaços distintos presentes nas linhas, para o filtro do painel. */
export function listUsedWorkspaces(rows: DocumentUsageRow[]): { id: string; name: string }[] {
  const byId = new Map<string, string>();
  for (const row of rows) {
    // Um rótulo que apareça depois (espaço renomeado) não sobrescreve o primeiro.
    if (!byId.has(row.workspaceId)) byId.set(row.workspaceId, workspaceLabelOf(row));
  }
  return [...byId.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/** Totais do período, para os cartões do topo do painel. */
export function summarizeDocumentUsage(rows: DocumentUsageRow[]) {
  const people = new Set<string>();
  let focusSeconds = 0;
  let openSeconds = 0;
  for (const row of rows) {
    people.add(row.userEmail || row.userId || row.userName);
    focusSeconds += row.focusSeconds;
    openSeconds += row.openSeconds;
  }
  return { openings: rows.length, people: people.size, focusSeconds, openSeconds };
}

/** Linhas do CSV exportado — horários em ISO para cruzar com a agenda. */
export function toDocumentUsageCsv(rows: DocumentUsageRow[]) {
  return rows.map((row) => ({
    Colaborador: row.userName,
    'E-mail': row.userEmail,
    'ID Vêneto': row.userId ?? '',
    Espaço: workspaceLabelOf(row),
    Material: row.documentName,
    'ID do material': row.documentId,
    Formato: row.contentType,
    'Abertura (ISO)': row.openedAt,
    'Última presença (ISO)': row.lastSeenAt ?? '',
    'Tempo em foco (s)': row.focusSeconds,
    'Tempo aberto (s)': row.openSeconds,
    'Tempo em foco': formatPreciseDuration(row.focusSeconds),
    'Tempo aberto': formatPreciseDuration(row.openSeconds),
    Trechos: row.segments,
    'Onde abriu': row.openMode ? DOCUMENT_OPEN_MODE_LABEL[row.openMode] : '',
    'Tempo medido': row.timeTracked ? 'Sim' : 'Não',
  }));
}
