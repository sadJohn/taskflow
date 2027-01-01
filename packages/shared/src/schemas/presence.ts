import { z } from 'zod'

// 在线状态实时推送 → 前端订阅的事件契约，前后端必须保持一致
export const PRESENCE_SSE_EVENT = 'presence:update'

// userIds 列表的最大长度：URL 长度可控，防止恶意超长列表
export const PRESENCE_MAX_USER_IDS = 100

export function encodePresenceUserIds(ids: string[]): string {
  return Array.from(new Set(ids.filter((id) => id.length > 0)))
    .slice(0, PRESENCE_MAX_USER_IDS)
    .join(',')
}

export function parsePresenceUserIds(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0),
    ),
  ).slice(0, PRESENCE_MAX_USER_IDS)
}

// GET /presence?userIds=... 查询参数契约（query string 里的逗号分隔 id 列表）
export const presenceQuerySchema = z.object({
  userIds: z.string().min(1).max(2000),
})

// 服务端返回给前端的在线用户列表 DTO
export const presenceDtoSchema = z.object({
  onlineUserIds: z.array(z.string()).max(PRESENCE_MAX_USER_IDS),
})

// 单个用户在线状态变化事件载荷
export const presenceChangeSchema = z.object({
  userId: z.string().min(1),
  online: z.boolean(),
})

export type PresenceDto = z.infer<typeof presenceDtoSchema>
export type PresenceChange = z.infer<typeof presenceChangeSchema>
