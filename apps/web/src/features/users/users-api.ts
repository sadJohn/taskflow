import type { UserBatchDto } from '@repo/shared'
import { encodePresenceUserIds } from '@repo/shared'
import { request } from '@/lib/api-client'

/** 批量获取用户摘要（姓名/头像），返回解包后的 { users }。 */
export function getUsersBatch(userIds: string[]): Promise<UserBatchDto> {
  return request<UserBatchDto>('users/batch', {
    searchParams: { userIds: encodePresenceUserIds(userIds) },
  })
}
