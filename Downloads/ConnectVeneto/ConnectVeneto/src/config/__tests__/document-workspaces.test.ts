import {
  COMMERCIAL_WORKSPACE_ID,
  FALLBACK_DOCUMENT_WORKSPACES,
  parseDocumentWorkspaces,
  resolveWorkspaceAccess,
  workspaceGrantKey,
  workspaceIdOf,
  workspaceManageKey,
  workspaceViewKey,
  type DocumentWorkspace,
} from '@/config/document-workspaces';

const workspace = (overrides: Partial<DocumentWorkspace> = {}): DocumentWorkspace => ({
  id: 'juridico',
  label: 'Jurídico',
  description: '',
  icon: 'folder',
  order: 20,
  active: true,
  accessMode: 'explicit',
  uploadMode: 'assistant',
  ...overrides,
});

const commercial = (overrides: Partial<DocumentWorkspace> = {}) =>
  workspace({ id: COMMERCIAL_WORKSPACE_ID, label: 'Biblioteca Comercial', accessMode: 'all', ...overrides });

test('o seed embutido traz a Biblioteca Comercial aberta a todos', () => {
  expect(FALLBACK_DOCUMENT_WORKSPACES).toHaveLength(1);
  expect(FALLBACK_DOCUMENT_WORKSPACES[0]).toMatchObject({
    id: COMMERCIAL_WORKSPACE_ID,
    accessMode: 'all',
    active: true,
  });
});

test('espaço gravado antes do modo de publicação continua no assistente', () => {
  const [parsed] = parseDocumentWorkspaces([{ id: 'juridico', label: 'Jurídico' }]);
  expect(parsed.uploadMode).toBe('assistant');
});

test('o espaço sem assistente guarda o modo simples', () => {
  const [parsed] = parseDocumentWorkspaces([
    { id: 'wealth-planning', label: 'Wealth Planning', uploadMode: 'simple' },
  ]);
  expect(parsed.uploadMode).toBe('simple');
});

test('documento quebrado no banco é ignorado, não derruba as abas', () => {
  const parsed = parseDocumentWorkspaces([
    { id: 'Juridico Maiúsculo', label: 'Inválido' },
    { id: 'juridico', label: 'Jurídico', order: 20 },
  ]);
  expect(parsed.map((item) => item.id)).toEqual(['juridico']);
});

test('as abas saem na ordem de `order`', () => {
  const parsed = parseDocumentWorkspaces([
    { id: 'rh', label: 'RH', order: 30 },
    { id: 'comercial', label: 'Comercial', order: 10 },
    { id: 'juridico', label: 'Jurídico', order: 20 },
  ]);
  expect(parsed.map((item) => item.id)).toEqual(['comercial', 'juridico', 'rh']);
});

test('slug de uma letra é recusado, como nos módulos do hub', () => {
  expect(parseDocumentWorkspaces([{ id: 'a', label: 'A' }])).toEqual([]);
});

test('super admin vê e gere qualquer espaço, inclusive inativo', () => {
  expect(resolveWorkspaceAccess(workspace({ active: false }), { isSuperAdmin: true })).toEqual({
    canView: true,
    canManage: true,
  });
});

test('espaço inativo some para quem não é super admin', () => {
  expect(
    resolveWorkspaceAccess(commercial({ active: false }), { legacyView: true, legacyManage: true })
  ).toEqual({ canView: false, canManage: false });
});

test('espaço aberto a todos aparece sem nenhuma concessão', () => {
  expect(resolveWorkspaceAccess(commercial(), {})).toEqual({ canView: true, canManage: false });
});

test('espaço restrito só aparece com a concessão de ver', () => {
  expect(resolveWorkspaceAccess(workspace(), {})).toEqual({ canView: false, canManage: false });
  expect(resolveWorkspaceAccess(workspace(), { grants: [workspaceViewKey('juridico')] })).toEqual({
    canView: true,
    canManage: false,
  });
});

test('quem gere também vê, mesmo sem a concessão de ver', () => {
  expect(resolveWorkspaceAccess(workspace(), { grants: [workspaceManageKey('juridico')] })).toEqual({
    canView: true,
    canManage: true,
  });
});

test('lista vazia de concessões revoga um espaço aberto a todos', () => {
  expect(resolveWorkspaceAccess(commercial(), { grants: [] })).toEqual({
    canView: false,
    canManage: false,
  });
});

test('as permissões antigas continuam valendo no espaço comercial', () => {
  expect(resolveWorkspaceAccess(commercial(), { legacyManage: true })).toEqual({
    canView: true,
    canManage: true,
  });
  // Mesmo com a lista vazia: quem curava a biblioteca não perde a curadoria.
  expect(resolveWorkspaceAccess(commercial(), { grants: [], legacyManage: true })).toEqual({
    canView: true,
    canManage: true,
  });
});

test('as permissões antigas não valem em outro espaço', () => {
  expect(resolveWorkspaceAccess(workspace(), { legacyView: true, legacyManage: true })).toEqual({
    canView: false,
    canManage: false,
  });
});

test('a chave da concessão não colide com a de um módulo do hub', () => {
  expect(workspaceGrantKey('juridico')).toBe('docs-juridico');
  expect(workspaceViewKey('juridico')).toBe('docs-juridico:view');
  expect(workspaceManageKey('juridico')).toBe('docs-juridico:manage');
});

test('acervo anterior aos espaços pertence ao comercial', () => {
  expect(workspaceIdOf({})).toBe(COMMERCIAL_WORKSPACE_ID);
  expect(workspaceIdOf({ workspaceId: '' })).toBe(COMMERCIAL_WORKSPACE_ID);
  expect(workspaceIdOf({ workspaceId: 'juridico' })).toBe('juridico');
});
