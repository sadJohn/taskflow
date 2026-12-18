import { z } from 'zod'

/**
 * 规范化 CORS_ORIGINS：去空白、校验协议、转为 origin 并去重。
 * CORS 中间件与 Better Auth trustedOrigins 共用同一份规范化结果，避免尾斜杠导致来源不匹配。
 */
export function normalizeCorsOrigins(value: string): string[] {
  const origins: string[] = []
  for (const raw of value.split(',')) {
    const item = raw.trim()
    if (!item) continue

    let url: URL
    try {
      url = new URL(item)
    } catch {
      throw new Error(`CORS_ORIGINS 包含非法来源: ${item}`)
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error(`CORS_ORIGINS 仅支持 http/https 来源: ${item}`)
    }
    origins.push(url.origin)
  }
  return [...new Set(origins)]
}

export const corsOriginsSchema = z
  .string()
  .default('')
  .transform((value, ctx) => {
    try {
      return normalizeCorsOrigins(value)
    } catch (error) {
      ctx.addIssue({
        code: 'custom',
        message: error instanceof Error ? error.message : 'CORS_ORIGINS 配置非法',
      })
      return z.NEVER
    }
  })
