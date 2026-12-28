import { describe, expect, it } from 'vitest'
import { adminEmailsSchema, isAdminEmail } from '../../src/config/admin-emails.js'

describe('adminEmailsSchema', () => {
  it('按逗号拆分、去空白、转小写并去重', () => {
    expect(
      adminEmailsSchema.parse(' Admin@Example.com , , admin@example.com, second@example.com '),
    ).toEqual(['admin@example.com', 'second@example.com'])
  })

  it('未配置或空白字符串解析为空数组', () => {
    expect(adminEmailsSchema.parse(undefined)).toEqual([])
    expect(adminEmailsSchema.parse('')).toEqual([])
    expect(adminEmailsSchema.parse('   ')).toEqual([])
  })

  it('包含非法邮箱时校验失败', () => {
    expect(adminEmailsSchema.safeParse('admin@example.com, not-an-email').success).toBe(false)
  })

  it('isAdminEmail 忽略大小写与首尾空白', () => {
    expect(isAdminEmail(' Admin@Example.com ', ['admin@example.com'])).toBe(true)
    expect(isAdminEmail('user@example.com', ['admin@example.com'])).toBe(false)
  })
})
