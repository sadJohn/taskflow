import { describe, expect, it } from 'vitest'
import {
  confirmTaskImageUploadSchema,
  TASK_IMAGE_MAX_BYTES,
  taskImageUploadRequestSchema,
} from '../../src/schemas/task-image.js'

describe('task-image schema', () => {
  it('仅接受 png/jpeg/webp，拒绝 gif 与 svg', () => {
    expect(taskImageUploadRequestSchema.safeParse({ contentType: 'image/png' }).success).toBe(true)
    expect(taskImageUploadRequestSchema.safeParse({ contentType: 'image/jpeg' }).success).toBe(true)
    expect(taskImageUploadRequestSchema.safeParse({ contentType: 'image/gif' }).success).toBe(false)
    expect(taskImageUploadRequestSchema.safeParse({ contentType: 'image/svg+xml' }).success).toBe(
      false,
    )
  })

  it('确认上传裁剪 objectKey 并拒绝空白', () => {
    expect(confirmTaskImageUploadSchema.parse({ objectKey: '  task-images/u1/a.png  ' })).toEqual({
      objectKey: 'task-images/u1/a.png',
    })
    expect(confirmTaskImageUploadSchema.safeParse({ objectKey: '   ' }).success).toBe(false)
  })

  it('单张大小上限为 5MB', () => {
    expect(TASK_IMAGE_MAX_BYTES).toBe(5 * 1024 * 1024)
  })
})
