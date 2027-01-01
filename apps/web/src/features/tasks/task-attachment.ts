import {
  resolveTaskAttachmentContentType,
  TASK_ATTACHMENT_EXTENSIONS,
  TASK_ATTACHMENT_MAX_BYTES,
} from '@repo/shared'

export const TASK_ATTACHMENT_ACCEPT = TASK_ATTACHMENT_EXTENSIONS.map((ext) => `.${ext}`).join(',')

export type TaskAttachmentValidationErrorKey =
  'tasks.attachments.invalidType' | 'tasks.attachments.tooLarge'

export function validateTaskAttachmentFile(file: File): TaskAttachmentValidationErrorKey | null {
  // 用文件名后缀推导规范类型，浏览器上报的 file.type 不可信
  if (resolveTaskAttachmentContentType(file.name) === null) {
    return 'tasks.attachments.invalidType'
  }
  if (file.size > TASK_ATTACHMENT_MAX_BYTES) return 'tasks.attachments.tooLarge'
  return null
}

function trimTrailingZero(value: number): string {
  const fixed = value.toFixed(1)
  return fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed
}

export function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${trimTrailingZero(bytes / 1024)} KB`
  return `${trimTrailingZero(bytes / (1024 * 1024))} MB`
}
