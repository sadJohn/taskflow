import { AI_KNOWLEDGE_EXTENSIONS, AI_KNOWLEDGE_MAX_BYTES } from '@repo/shared'

export const KNOWLEDGE_ACCEPT: Record<string, string[]> = {
  'text/markdown': ['.md', '.markdown'],
  'text/plain': ['.txt'],
  'application/pdf': ['.pdf'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
}

export type KnowledgeValidationErrorKey =
  'admin.knowledge.validation.type' | 'admin.knowledge.validation.size'

export function validateKnowledgeFile(
  file: Pick<File, 'name' | 'size'>,
): KnowledgeValidationErrorKey | null {
  const dotIndex = file.name.lastIndexOf('.')
  const extension = dotIndex >= 0 ? file.name.slice(dotIndex + 1).toLowerCase() : ''
  const allowed = AI_KNOWLEDGE_EXTENSIONS.some((item) => item === extension)
  if (!extension || !allowed) {
    return 'admin.knowledge.validation.type'
  }
  if (file.size > AI_KNOWLEDGE_MAX_BYTES) {
    return 'admin.knowledge.validation.size'
  }
  return null
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
