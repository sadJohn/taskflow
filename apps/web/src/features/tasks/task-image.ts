import { TASK_IMAGE_CONTENT_TYPES, TASK_IMAGE_MAX_BYTES } from '@repo/shared'

export type TaskImageValidationErrorKey = 'tasks.image.invalidType' | 'tasks.image.tooLarge'

export function validateTaskImageFile(file: File): TaskImageValidationErrorKey | null {
  if (!(TASK_IMAGE_CONTENT_TYPES as readonly string[]).includes(file.type)) {
    return 'tasks.image.invalidType'
  }
  if (file.size > TASK_IMAGE_MAX_BYTES) return 'tasks.image.tooLarge'
  return null
}

export function taskImageAlt(fileName: string): string {
  const base = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[[\]()\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return base || 'image'
}

export interface MarkdownImageInsertion {
  value: string
  caret: number
}

export function insertMarkdownImage(
  value: string,
  start: number,
  end: number,
  url: string,
  alt: string,
): MarkdownImageInsertion {
  const snippet = `![${alt}](${url})`
  return {
    value: `${value.slice(0, start)}${snippet}${value.slice(end)}`,
    caret: start + snippet.length,
  }
}

export interface ClipboardLike {
  files: ArrayLike<File>
  getData(type: string): string
}

export function getPastedImageFiles(clipboard: ClipboardLike): File[] {
  if (clipboard.getData('text/plain').trim() !== '') return []
  return Array.from(clipboard.files).filter((file) => file.type.startsWith('image/'))
}
