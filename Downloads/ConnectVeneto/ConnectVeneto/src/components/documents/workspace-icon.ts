import { FolderOpen } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { MODULE_ICONS, MODULE_ICON_NAMES } from '@/components/layout/module-icons';

/**
 * Ícone de um espaço de trabalho da biblioteca. Usa a mesma lista curada dos
 * módulos do hub e aceita o nome sem diferenciar maiúsculas — o registro inicial
 * foi semeado em minúsculas (`briefcase`) antes de existir o seletor de ícone.
 */
export function getWorkspaceIcon(name: string | undefined): LucideIcon {
  if (!name) return FolderOpen;
  if (MODULE_ICONS[name]) return MODULE_ICONS[name];
  const match = MODULE_ICON_NAMES.find((item) => item.toLowerCase() === name.toLowerCase());
  return match ? MODULE_ICONS[match] : FolderOpen;
}

export const WORKSPACE_ICON_NAMES = MODULE_ICON_NAMES;

/**
 * Nome do ícone como está na lista — o seletor da tela de administração precisa do
 * nome exato para marcar a opção certa de um registro semeado em minúsculas.
 */
export function canonicalWorkspaceIconName(name: string | undefined): string {
  if (name && MODULE_ICONS[name]) return name;
  const match = name && MODULE_ICON_NAMES.find((item) => item.toLowerCase() === name.toLowerCase());
  return match || 'FolderOpen';
}
