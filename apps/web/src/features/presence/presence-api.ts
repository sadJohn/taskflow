import type { PresenceDto } from '@repo/shared'
import { encodePresenceUserIds } from '@repo/shared'
import { request } from '@/lib/api-client'

/** 查询一组用户的在线状态，返回解包后的 { onlineUserIds }。 */
export function getPresence(userIds: string[]): Promise<PresenceDto> {
  return request<PresenceDto>('presence', {
    searchParams: { userIds: encodePresenceUserIds(userIds) },
  })
}
