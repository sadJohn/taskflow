import { describe, expect, it } from 'vitest'
import {
  avatarUploadRequestSchema,
  confirmAvatarUploadSchema,
  deleteAccountSchema,
  updateProfileSchema,
  userBatchDtoSchema,
  userSummarySchema,
} from '../../src/schemas/user.js'

describe('user schemas', () => {
  it('updateProfileSchema 裁剪并限制昵称长度', () => {
    expect(updateProfileSchema.parse({ name: '  Alice  ' })).toEqual({ name: 'Alice' })
    expect(updateProfileSchema.safeParse({ name: '   ' }).success).toBe(false)
    expect(updateProfileSchema.safeParse({ name: 'a'.repeat(101) }).success).toBe(false)
  })

  it('avatarUploadRequestSchema 仅接受白名单图片类型', () => {
    expect(avatarUploadRequestSchema.safeParse({ contentType: 'image/webp' }).success).toBe(true)
    expect(avatarUploadRequestSchema.safeParse({ contentType: 'image/svg+xml' }).success).toBe(
      false,
    )
  })

  it('confirmAvatarUploadSchema 拒绝空 objectKey', () => {
    expect(confirmAvatarUploadSchema.safeParse({ objectKey: ' ' }).success).toBe(false)
  })

  it('userSummarySchema 接受 id/name/imageUrl，拒绝缺 name', () => {
    expect(userSummarySchema.parse({ id: 'u1', name: '张三', imageUrl: null })).toEqual({
      id: 'u1',
      name: '张三',
      imageUrl: null,
    })
    expect(userSummarySchema.safeParse({ id: 'u1', imageUrl: null }).success).toBe(false)
  })

  it('userBatchDtoSchema.users 长度超 100 拒绝', () => {
    const users = Array.from({ length: 101 }, (_, index) => ({
      id: `u${index}`,
      name: '张三',
      imageUrl: null,
    }))
    expect(userBatchDtoSchema.safeParse({ users }).success).toBe(false)
    expect(userBatchDtoSchema.safeParse({ users: users.slice(0, 100) }).success).toBe(true)
  })

  it('deleteAccountSchema 规范化并校验确认邮箱', () => {
    expect(deleteAccountSchema.parse({ confirmEmail: '  A@B.COM ' })).toEqual({
      confirmEmail: 'a@b.com',
    })
    expect(deleteAccountSchema.safeParse({ confirmEmail: 'not-email' }).success).toBe(false)
  })
})
