import type { Language } from '@/i18n'

export function formatDateTime(iso: string, language: Language): string {
  return new Intl.DateTimeFormat(language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso))
}

export function formatDueDate(iso: string | null, language: Language): string | null {
  return iso === null ? null : formatDateTime(iso, language)
}

export function hasDescription(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim() !== ''
}
