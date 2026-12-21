import { describe, expect, it } from 'vitest'
import { passwordFormSchema, profileFormSchema } from '@/features/settings/settings-forms'

describe('profileFormSchema', () => {
  it('裁剪首尾空白并校验非空与长度上限', () => {
    expect(profileFormSchema.parse({ name: '  张三  ' })).toEqual({ name: '张三' })

    const emptyResult = profileFormSchema.safeParse({ name: '   ' })
    expect(emptyResult.success).toBe(false)
    if (!emptyResult.success) {
      expect(emptyResult.error.issues[0]?.message).toBe('settings.profile.validation.name')
    }

    const tooLongResult = profileFormSchema.safeParse({ name: 'a'.repeat(101) })
    expect(tooLongResult.success).toBe(false)
    if (!tooLongResult.success) {
      expect(tooLongResult.error.issues[0]?.message).toBe('settings.profile.validation.nameTooLong')
    }
  })
})

describe('passwordFormSchema', () => {
  it('校验必填、新密码长度 8–128 与两次输入一致', () => {
    expect(
      passwordFormSchema.safeParse({
        currentPassword: 'old-password',
        newPassword: 'newpassword',
        confirmPassword: 'newpassword',
      }).success,
    ).toBe(true)

    const emptyCurrent = passwordFormSchema.safeParse({
      currentPassword: '',
      newPassword: 'newpassword',
      confirmPassword: 'newpassword',
    })
    expect(emptyCurrent.success).toBe(false)
    if (!emptyCurrent.success) {
      expect(emptyCurrent.error.issues[0]?.path).toEqual(['currentPassword'])
      expect(emptyCurrent.error.issues[0]?.message).toBe(
        'settings.password.validation.currentRequired',
      )
    }

    const tooShort = passwordFormSchema.safeParse({
      currentPassword: 'old-password',
      newPassword: 'short',
      confirmPassword: 'short',
    })
    expect(tooShort.success).toBe(false)
    if (!tooShort.success) {
      expect(tooShort.error.issues[0]?.path).toEqual(['newPassword'])
      expect(tooShort.error.issues[0]?.message).toBe('settings.password.validation.length')
    }

    const tooLong = passwordFormSchema.safeParse({
      currentPassword: 'old-password',
      newPassword: 'a'.repeat(129),
      confirmPassword: 'a'.repeat(129),
    })
    expect(tooLong.success).toBe(false)
    if (!tooLong.success) {
      expect(tooLong.error.issues[0]?.path).toEqual(['newPassword'])
      expect(tooLong.error.issues[0]?.message).toBe('settings.password.validation.length')
    }

    const emptyConfirm = passwordFormSchema.safeParse({
      currentPassword: 'old-password',
      newPassword: 'newpassword',
      confirmPassword: '',
    })
    expect(emptyConfirm.success).toBe(false)
    if (!emptyConfirm.success) {
      expect(emptyConfirm.error.issues[0]?.path).toEqual(['confirmPassword'])
      expect(emptyConfirm.error.issues[0]?.message).toBe(
        'settings.password.validation.confirmRequired',
      )
    }

    const mismatch = passwordFormSchema.safeParse({
      currentPassword: 'old-password',
      newPassword: 'newpassword',
      confirmPassword: 'different',
    })
    expect(mismatch.success).toBe(false)
    if (!mismatch.success) {
      expect(mismatch.error.issues[0]?.path).toEqual(['confirmPassword'])
      expect(mismatch.error.issues[0]?.message).toBe('settings.password.validation.mismatch')
    }
  })
})
