import { describe, expect, it } from 'vitest'
import { profileFormSchema } from '@/features/settings/settings-forms'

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
