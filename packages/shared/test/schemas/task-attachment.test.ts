import { describe, expect, it } from 'vitest'
import {
  confirmTaskAttachmentUploadSchema,
  TASK_ATTACHMENT_MAX_BYTES,
  TASK_ATTACHMENT_MAX_COUNT,
  TASK_ATTACHMENT_MAX_TOTAL_BYTES,
  taskAttachmentSchema,
  taskAttachmentUploadRequestSchema,
} from '../../src/schemas/task-attachment.js'

describe('task-attachment schema', () => {
  it('仅接受 8 种白名单规范 MIME 并拒绝 html/svg/exe', () => {
    expect(
      taskAttachmentUploadRequestSchema.safeParse({
        contentType: 'application/pdf',
        sizeBytes: 1024,
      }).success,
    ).toBe(true)
    expect(
      taskAttachmentUploadRequestSchema.safeParse({ contentType: 'application/zip', sizeBytes: 1 })
        .success,
    ).toBe(true)
    for (const bad of [
      'text/html',
      'image/svg+xml',
      'application/javascript',
      'application/octet-stream',
    ]) {
      expect(
        taskAttachmentUploadRequestSchema.safeParse({ contentType: bad, sizeBytes: 1 }).success,
      ).toBe(false)
    }
  })

  it('拒绝非正数、非整数与超过 20MB 的 sizeBytes', () => {
    for (const sizeBytes of [0, -1, 1.5, TASK_ATTACHMENT_MAX_BYTES + 1]) {
      expect(
        taskAttachmentUploadRequestSchema.safeParse({ contentType: 'application/pdf', sizeBytes })
          .success,
      ).toBe(false)
    }
    expect(
      taskAttachmentUploadRequestSchema.safeParse({
        contentType: 'application/pdf',
        sizeBytes: TASK_ATTACHMENT_MAX_BYTES,
      }).success,
    ).toBe(true)
  })

  it('限额常量为 20MB / 10 个 / 100MB', () => {
    expect(TASK_ATTACHMENT_MAX_BYTES).toBe(20 * 1024 * 1024)
    expect(TASK_ATTACHMENT_MAX_COUNT).toBe(10)
    expect(TASK_ATTACHMENT_MAX_TOTAL_BYTES).toBe(100 * 1024 * 1024)
  })

  it('确认输入裁剪 objectKey 与 originalName 并拒绝空白/超长', () => {
    expect(
      confirmTaskAttachmentUploadSchema.parse({
        objectKey: '  task-attachments/t1/u1/a.pdf  ',
        originalName: '  报告.pdf  ',
      }),
    ).toEqual({
      objectKey: 'task-attachments/t1/u1/a.pdf',
      originalName: '报告.pdf',
    })
    expect(
      confirmTaskAttachmentUploadSchema.safeParse({ objectKey: '   ', originalName: 'a.pdf' })
        .success,
    ).toBe(false)
    expect(
      confirmTaskAttachmentUploadSchema.safeParse({
        objectKey: 'task-attachments/t1/u1/a.pdf',
        originalName: 'a'.repeat(256),
      }).success,
    ).toBe(false)
  })

  it('uploaderId 可空，上传者注销后附件仍可解析', () => {
    const parsed = taskAttachmentSchema.safeParse({
      id: 'a1',
      taskId: 't1',
      uploaderId: null,
      originalName: 'a.pdf',
      contentType: 'application/pdf',
      sizeBytes: 1024,
      createdAt: '2027-01-01T00:00:00.000Z',
      canDelete: false,
    })
    expect(parsed.success).toBe(true)
    expect(parsed.success && parsed.data.uploaderId).toBeNull()
  })
})
