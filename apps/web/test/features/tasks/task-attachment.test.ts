import { describe, expect, it } from 'vitest'
import {
  formatAttachmentSize,
  TASK_ATTACHMENT_ACCEPT,
  validateTaskAttachmentFile,
} from '@/features/tasks/task-attachment'

function fileOf(name: string, size: number, type = '') {
  const file = new File([new Uint8Array(1)], name, { type })
  Object.defineProperty(file, 'size', { value: size })
  return file
}

describe('validateTaskAttachmentFile', () => {
  it('按扩展名校验白名单，不依赖浏览器 file.type', () => {
    expect(
      validateTaskAttachmentFile(fileOf('report.PDF', 1024, 'application/octet-stream')),
    ).toBeNull()
    expect(validateTaskAttachmentFile(fileOf('data.zip', 20 * 1024 * 1024))).toBeNull()
    expect(validateTaskAttachmentFile(fileOf('index.html', 1024, 'text/html'))).toBe(
      'tasks.attachments.invalidType',
    )
    expect(validateTaskAttachmentFile(fileOf('report.pdf', 20 * 1024 * 1024 + 1))).toBe(
      'tasks.attachments.tooLarge',
    )
  })

  it('accept 仅包含 8 个白名单后缀', () => {
    expect(TASK_ATTACHMENT_ACCEPT).toBe('.pdf,.txt,.md,.csv,.docx,.xlsx,.pptx,.zip')
  })
})

describe('formatAttachmentSize', () => {
  it('按 B/KB/MB 输出并去掉多余的 .0', () => {
    expect(formatAttachmentSize(512)).toBe('512 B')
    expect(formatAttachmentSize(2048)).toBe('2 KB')
    expect(formatAttachmentSize(1024 * 1024)).toBe('1 MB')
    expect(formatAttachmentSize(1024 * 1024 * 1.5)).toBe('1.5 MB')
  })
})
