import { describe, expect, it } from 'vitest'
import {
  buildTaskImageObjectKey,
  isOwnedTaskImageKey,
  validateTaskImageMetadata,
} from '../../../src/modules/storage/task-image-storage.js'

describe('task-image-storage', () => {
  it('按用户目录生成对象 key', () => {
    expect(buildTaskImageObjectKey('u1', 'id-1', 'image/png')).toBe('task-images/u1/id-1.png')
    expect(buildTaskImageObjectKey('u1', 'id-1', 'image/jpeg')).toBe('task-images/u1/id-1.jpg')
    expect(buildTaskImageObjectKey('u1', 'id-1', 'image/webp')).toBe('task-images/u1/id-1.webp')
  })

  it('仅允许当前用户目录下的合法任务图片 key', () => {
    expect(isOwnedTaskImageKey('u1', 'task-images/u1/id-1.png')).toBe(true)
    expect(isOwnedTaskImageKey('u1', 'task-images/u2/id-1.png')).toBe(false)
    expect(isOwnedTaskImageKey('u1', 'task-images/u1/../u2/id-1.png')).toBe(false)
    expect(isOwnedTaskImageKey('u1', 'task-images/u1/a/b.png')).toBe(false)
    expect(isOwnedTaskImageKey('u1', 'task-images/u1/anim.gif')).toBe(false)
    expect(isOwnedTaskImageKey('u1', 'avatars/u1/id-1.png')).toBe(false)
  })

  it('校验元数据：仅 png/jpeg/webp 且大小在 (0, 5MB]', () => {
    expect(validateTaskImageMetadata({ contentLength: 1024, contentType: 'image/png' })).toEqual({
      ok: true,
      contentType: 'image/png',
    })
    expect(
      validateTaskImageMetadata({ contentLength: 1024, contentType: 'image/gif' }),
    ).toMatchObject({ ok: false, code: 'INVALID_TASK_IMAGE_TYPE' })
    expect(
      validateTaskImageMetadata({ contentLength: 5 * 1024 * 1024 + 1, contentType: 'image/jpeg' }),
    ).toMatchObject({ ok: false, code: 'TASK_IMAGE_TOO_LARGE' })
    expect(validateTaskImageMetadata({ contentLength: 0, contentType: 'image/png' })).toMatchObject(
      { ok: false, code: 'TASK_IMAGE_NOT_FOUND' },
    )
  })
})
