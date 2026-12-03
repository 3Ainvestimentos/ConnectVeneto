import {
  buildDocumentUsageRows,
  formatPreciseDuration,
  listUsedDocuments,
  listUsedWorkspaces,
  summarizeDocumentUsage,
  toDocumentUsageCsv,
  workspaceLabelOf,
  type DocumentAuditEvent,
} from '@/lib/document-audit';

const open = (
  id: string,
  viewId: string | undefined,
  timestamp: string,
  overrides: Partial<DocumentAuditEvent['details']> = {}
): DocumentAuditEvent => ({
  id,
  eventType: 'document_download',
  userId: 'VCS5',
  userName: 'Victor Santos',
  timestamp,
  details: {
    viewId,
    documentId: 'doc-1',
    documentName: 'Simuladores Distress Test',
    contentType: 'html',
    source: 'biblioteca_comercial',
    userEmail: 'victor.santos@venetomfo.com.br',
    openMode: 'viewer',
    ...overrides,
  },
});

const segment = (
  id: string,
  viewId: string | undefined,
  startedAt: string,
  endedAt: string,
  durationSeconds: number,
  openSeconds: number
): DocumentAuditEvent => ({
  id,
  eventType: 'document_view_time',
  userId: 'VCS5',
  userName: 'Victor Santos',
  timestamp: endedAt,
  details: {
    viewId,
    documentId: 'doc-1',
    documentName: 'Simuladores Distress Test',
    contentType: 'html',
    source: 'biblioteca_comercial',
    userEmail: 'victor.santos@venetomfo.com.br',
    startedAt,
    endedAt,
    durationSeconds,
    openSeconds,
    endReason: 'closed',
  },
});

test('soma os trechos de uma abertura numa linha só', () => {
  const rows = buildDocumentUsageRows([
    open('a', 'view-1', '2026-12-03T13:00:00.000Z'),
    segment('b', 'view-1', '2026-12-03T13:00:00.000Z', '2026-12-03T13:10:00.000Z', 540, 600),
    segment('c', 'view-1', '2026-12-03T13:12:00.000Z', '2026-12-03T13:20:00.000Z', 300, 480),
  ]);

  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    key: 'view-1',
    openedAt: '2026-12-03T13:00:00.000Z',
    lastSeenAt: '2026-12-03T13:20:00.000Z',
    focusSeconds: 840,
    openSeconds: 1080,
    segments: 2,
    timeTracked: true,
    openMode: 'viewer',
  });
});

test('abertura sem tempo medido aparece na lista, marcada como tal', () => {
  const rows = buildDocumentUsageRows([
    open('a', 'view-9', '2026-12-03T14:00:00.000Z', { openMode: 'external', timeTracked: false }),
  ]);

  expect(rows[0]).toMatchObject({ timeTracked: false, focusSeconds: 0, segments: 0, openMode: 'external' });
});

test('trecho órfão vira linha própria, com a abertura estimada pelo início', () => {
  const rows = buildDocumentUsageRows([
    segment('b', 'view-7', '2026-12-03T09:00:00.000Z', '2026-12-03T09:05:00.000Z', 290, 300),
  ]);

  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ key: 'view-7', openedAt: '2026-12-03T09:00:00.000Z', focusSeconds: 290 });
});

test('aberturas antigas sem viewId não se misturam', () => {
  const rows = buildDocumentUsageRows([
    open('a', undefined, '2026-12-01T10:00:00.000Z'),
    open('b', undefined, '2026-12-02T10:00:00.000Z'),
  ]);

  expect(rows.map((row) => row.key)).toEqual(['b', 'a']);
});

test('lista as aberturas da mais recente para a mais antiga', () => {
  const rows = buildDocumentUsageRows([
    open('a', 'view-1', '2026-12-01T10:00:00.000Z'),
    open('b', 'view-2', '2026-12-03T10:00:00.000Z'),
    open('c', 'view-3', '2026-12-02T10:00:00.000Z'),
  ]);

  expect(rows.map((row) => row.key)).toEqual(['view-2', 'view-3', 'view-1']);
});

test('totais contam pessoas distintas e somam os tempos', () => {
  const rows = buildDocumentUsageRows([
    open('a', 'view-1', '2026-12-03T13:00:00.000Z'),
    segment('b', 'view-1', '2026-12-03T13:00:00.000Z', '2026-12-03T13:10:00.000Z', 540, 600),
    {
      ...open('c', 'view-2', '2026-12-03T15:00:00.000Z'),
      userId: 'LUF1',
      userName: 'Lucas Freitas',
      details: {
        ...open('c', 'view-2', '2026-12-03T15:00:00.000Z').details,
        userEmail: 'lucas.freitas@venetomfo.com.br',
      },
    },
  ]);

  expect(summarizeDocumentUsage(rows)).toEqual({
    openings: 2,
    people: 2,
    focusSeconds: 540,
    openSeconds: 600,
  });
});

test('o filtro lista cada material uma vez', () => {
  const rows = buildDocumentUsageRows([
    open('a', 'view-1', '2026-12-03T13:00:00.000Z'),
    open('b', 'view-2', '2026-12-03T14:00:00.000Z'),
    open('c', 'view-3', '2026-12-03T15:00:00.000Z', { documentId: 'doc-2', documentName: 'Lâmina Vêneto' }),
  ]);

  expect(listUsedDocuments(rows)).toEqual([
    { id: 'doc-2', name: 'Lâmina Vêneto' },
    { id: 'doc-1', name: 'Simuladores Distress Test' },
  ]);
});

test('o CSV leva os horários em ISO, para cruzar com a agenda', () => {
  const rows = buildDocumentUsageRows([
    open('a', 'view-1', '2026-12-03T13:00:00.000Z'),
    segment('b', 'view-1', '2026-12-03T13:00:00.000Z', '2026-12-03T13:10:00.000Z', 540, 600),
  ]);

  expect(toDocumentUsageCsv(rows)[0]).toMatchObject({
    Colaborador: 'Victor Santos',
    'E-mail': 'victor.santos@venetomfo.com.br',
    'Abertura (ISO)': '2026-12-03T13:00:00.000Z',
    'Última presença (ISO)': '2026-12-03T13:10:00.000Z',
    'Tempo em foco (s)': 540,
    'Tempo aberto (s)': 600,
    'Tempo em foco': '9:00',
  });
});

test('duração sai legível para auditoria', () => {
  expect(formatPreciseDuration(45)).toBe('45s');
  expect(formatPreciseDuration(90)).toBe('1:30');
  expect(formatPreciseDuration(3725)).toBe('1:02:05');
});

/* ----------------------------- espaços de trabalho ----------------------------- */

test('a linha herda o espaço gravado na abertura', () => {
  const rows = buildDocumentUsageRows([
    open('a', 'view-1', '2026-12-03T13:00:00.000Z', {
      workspaceId: 'juridico',
      workspaceLabel: 'Jurídico',
    }),
    segment('b', 'view-1', '2026-12-03T13:00:00.000Z', '2026-12-03T13:05:00.000Z', 300, 300),
  ]);

  expect(rows[0]).toMatchObject({ workspaceId: 'juridico', workspaceLabel: 'Jurídico' });
  expect(workspaceLabelOf(rows[0])).toBe('Jurídico');
});

test('registro anterior aos espaços conta como Biblioteca Comercial', () => {
  const rows = buildDocumentUsageRows([open('a', 'view-1', '2026-12-03T13:00:00.000Z')]);

  expect(rows[0].workspaceId).toBe('comercial');
  expect(rows[0].workspaceLabel).toBe('');
  expect(workspaceLabelOf(rows[0])).toBe('Biblioteca Comercial');
});

test('trecho órfão guarda o espaço do próprio trecho', () => {
  const orphan: DocumentAuditEvent = {
    id: 'b',
    eventType: 'document_view_time',
    userId: 'VCS5',
    userName: 'Victor Santos',
    timestamp: '2026-12-03T13:05:00.000Z',
    details: {
      viewId: 'view-fora-do-periodo',
      documentId: 'doc-1',
      documentName: 'Simuladores Distress Test',
      source: 'biblioteca_comercial',
      workspaceId: 'juridico',
      workspaceLabel: 'Jurídico',
      startedAt: '2026-12-03T13:00:00.000Z',
      endedAt: '2026-12-03T13:05:00.000Z',
      durationSeconds: 300,
      openSeconds: 300,
    },
  };

  const rows = buildDocumentUsageRows([orphan]);
  expect(rows[0]).toMatchObject({ workspaceId: 'juridico', timeTracked: true });
});

test('o filtro lista os espaços distintos em ordem alfabética', () => {
  const rows = buildDocumentUsageRows([
    open('a', 'view-1', '2026-12-03T13:00:00.000Z', {
      workspaceId: 'juridico',
      workspaceLabel: 'Jurídico',
    }),
    open('b', 'view-2', '2026-12-03T14:00:00.000Z'),
    open('c', 'view-3', '2026-12-03T15:00:00.000Z', {
      workspaceId: 'juridico',
      workspaceLabel: 'Jurídico',
    }),
  ]);

  expect(listUsedWorkspaces(rows)).toEqual([
    { id: 'comercial', name: 'Biblioteca Comercial' },
    { id: 'juridico', name: 'Jurídico' },
  ]);
});

test('o CSV exportado traz o espaço de cada abertura', () => {
  const rows = buildDocumentUsageRows([
    open('a', 'view-1', '2026-12-03T13:00:00.000Z', {
      workspaceId: 'juridico',
      workspaceLabel: 'Jurídico',
    }),
  ]);

  expect(toDocumentUsageCsv(rows)[0]['Espaço']).toBe('Jurídico');
});
