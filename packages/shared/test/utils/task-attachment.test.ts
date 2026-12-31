import { describe, expect, it } from 'vitest'
import {
  resolveTaskAttachmentContentType,
  sanitizeTaskAttachmentFileName,
} from '../../src/utils/task-attachment.js'

describe('resolveTaskAttachmentContentType', () => {
  it('按扩展名（大小写不敏感）映射规范 MIME', () => {
    expect(resolveTaskAttachmentContentType('a.pdf')).toBe('application/pdf')
    expect(resolveTaskAttachmentContentType('A.TXT')).toBe('text/plain')
    expect(resolveTaskAttachmentContentType('notes.md')).toBe('text/markdown')
    expect(resolveTaskAttachmentContentType('data.csv')).toBe('text/csv')
    expect(resolveTaskAttachmentContentType('a.docx')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
    expect(resolveTaskAttachmentContentType('a.xlsx')).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    expect(resolveTaskAttachmentContentType('a.pptx')).toBe(
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    )
    expect(resolveTaskAttachmentContentType('a.zip')).toBe('application/zip')
  })

  it('拒绝 html/svg/exe、无扩展名与仅后缀', () => {
    for (const name of ['index.html', 'logo.svg', 'run.exe', 'README', '.pdf']) {
      expect(resolveTaskAttachmentContentType(name)).toBeNull()
    }
  })
})

describe('sanitizeTaskAttachmentFileName', () => {
  it('取 basename、去控制字符、裁剪并限制 255 字符，空名回退 attachment', () => {
    expect(sanitizeTaskAttachmentFileName('../../报告 v2 (final).pdf')).toBe('报告 v2 (final).pdf')
    expect(sanitizeTaskAttachmentFileName('a\\b\\notes.txt')).toBe('notes.txt')
    expect(sanitizeTaskAttachmentFileName('bad\u0000\nname.csv')).toBe('badname.csv')
    expect(sanitizeTaskAttachmentFileName('   ')).toBe('attachment')
    expect(sanitizeTaskAttachmentFileName(`${'a'.repeat(300)}.pdf`)).toHaveLength(255)
  })
})
