import { describe, expect, it } from 'vitest'
import {
  buildTaskAttachmentContentDisposition,
  buildTaskAttachmentObjectKey,
  isOwnedTaskAttachmentKey,
  validateTaskAttachmentMetadata,
} from '../../../src/modules/storage/task-attachment-storage.js'

describe('task-attachment-storage', () => {
  it('按任务/上传者目录生成对象 key 并使用规范扩展名', () => {
    expect(buildTaskAttachmentObjectKey('t1', 'u1', 'id-1', 'application/pdf')).toBe(
      'task-attachments/t1/u1/id-1.pdf',
    )
    expect(buildTaskAttachmentObjectKey('t1', 'u1', 'id-1', 'application/zip')).toBe(
      'task-attachments/t1/u1/id-1.zip',
    )
  })

  it('仅允许指定任务与上传者目录下的白名单后缀 key', () => {
    expect(isOwnedTaskAttachmentKey('t1', 'u1', 'task-attachments/t1/u1/id-1.pdf')).toBe(true)
    expect(isOwnedTaskAttachmentKey('t1', 'u1', 'task-attachments/t1/u2/id-1.pdf')).toBe(false)
    expect(isOwnedTaskAttachmentKey('t1', 'u1', 'task-attachments/t2/u1/id-1.pdf')).toBe(false)
    expect(isOwnedTaskAttachmentKey('t1', 'u1', 'task-attachments/t1/u1/../u2/id-1.pdf')).toBe(
      false,
    )
    expect(isOwnedTaskAttachmentKey('t1', 'u1', 'task-attachments/t1/u1/id-1.PDF')).toBe(false)
    expect(isOwnedTaskAttachmentKey('t1', 'u1', 'task-attachments/t1/u1/id-1.exe')).toBe(false)
    expect(isOwnedTaskAttachmentKey('t1', 'u1', 'avatars/u1/id-1.pdf')).toBe(false)
  })

  it('校验 key 后缀与存储元数据一致且大小在 (0, 20MB]', () => {
    expect(
      validateTaskAttachmentMetadata('task-attachments/t1/u1/id-1.pdf', {
        contentType: 'application/pdf',
        contentLength: 1024,
      }),
    ).toEqual({ ok: true, contentType: 'application/pdf', sizeBytes: 1024 })
    expect(
      validateTaskAttachmentMetadata('task-attachments/t1/u1/id-1.pdf', {
        contentType: 'image/png',
        contentLength: 1024,
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_TASK_ATTACHMENT_TYPE' })
    expect(
      validateTaskAttachmentMetadata('task-attachments/t1/u1/id-1.pdf', {
        contentType: 'application/pdf',
        contentLength: 20 * 1024 * 1024 + 1,
      }),
    ).toMatchObject({ ok: false, code: 'TASK_ATTACHMENT_TOO_LARGE' })
    expect(
      validateTaskAttachmentMetadata('task-attachments/t1/u1/id-1.pdf', {
        contentType: 'application/pdf',
        contentLength: 0,
      }),
    ).toMatchObject({ ok: false, code: 'TASK_ATTACHMENT_NOT_FOUND' })
  })

  it('生成 RFC 5987 attachment 下载头', () => {
    expect(buildTaskAttachmentContentDisposition('设计 稿(1).pdf')).toBe(
      "attachment; filename*=UTF-8''%E8%AE%BE%E8%AE%A1%20%E7%A8%BF%281%29.pdf",
    )
  })
})
