import { describe, expect, it } from 'vitest'
import { signInFormSchema, signUpFormSchema } from '@/features/auth/auth-forms'

describe('auth forms', () => {
  it('登录表单校验邮箱格式与密码非空，并输出去除首尾空白的值', () => {
    expect(signInFormSchema.parse({ email: '  a@example.com ', password: 'x' }).email).toBe(
      'a@example.com',
    )
    expect(signInFormSchema.safeParse({ email: 'bad', password: 'x' }).success).toBe(false)
    expect(signInFormSchema.safeParse({ email: 'a@example.com', password: '' }).success).toBe(false)
  })

  it('注册表单要求姓名与 8 位以上密码，并输出去除首尾空白的值', () => {
    expect(
      signUpFormSchema.parse({
        name: '  A ',
        email: ' a@example.com ',
        password: '12345678',
      }),
    ).toEqual({ name: 'A', email: 'a@example.com', password: '12345678' })
    expect(
      signUpFormSchema.safeParse({ name: '  ', email: 'a@example.com', password: '12345678' })
        .success,
    ).toBe(false)
    expect(
      signUpFormSchema.safeParse({ name: 'A', email: 'a@example.com', password: '1234567' })
        .success,
    ).toBe(false)
  })
})
