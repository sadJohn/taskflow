import { z } from 'zod'

/**
 * 解析 ADMIN_EMAILS：逗号分隔、去空白、转小写、去重并逐项校验邮箱格式。
 * 未配置或空白串视为无管理员；包含非法邮箱时在启动阶段直接校验失败。
 */
export const adminEmailsSchema: z.ZodType<string[]> = z
  .string()
  .default('')
  .transform((value, ctx) => {
    const emails: string[] = []
    for (const raw of value.split(',')) {
      const item = raw.trim().toLowerCase()
      if (!item) continue
      const parsed = z.email().safeParse(item)
      if (!parsed.success) {
        ctx.addIssue({ code: 'custom', message: `ADMIN_EMAILS 包含非法邮箱: ${item}` })
        return z.NEVER
      }
      emails.push(parsed.data)
    }
    return [...new Set(emails)]
  })

export function isAdminEmail(email: string, adminEmails: readonly string[]): boolean {
  return adminEmails.includes(email.trim().toLowerCase())
}
