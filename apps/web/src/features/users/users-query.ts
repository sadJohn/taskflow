import { encodePresenceUserIds, type UserSummary } from '@repo/shared'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { getUsersBatch } from './users-api'

// 姓名/头像低频变化，使用长缓存
export const USERS_STALE_TIME_MS = 300_000

const userKeys = {
  all: ['users'] as const,
  batch: (encodedUserIds: string) => [...userKeys.all, 'batch', encodedUserIds] as const,
}

/** 批量获取用户摘要并聚合为 id → 摘要的映射；userIds 为空时不发请求。 */
export function useUserSummaries(userIds: string[]): Map<string, UserSummary> {
  const encodedUserIds = encodePresenceUserIds([...userIds].sort())
  const { data } = useQuery({
    queryKey: userKeys.batch(encodedUserIds),
    queryFn: () => getUsersBatch(userIds),
    staleTime: USERS_STALE_TIME_MS,
    enabled: userIds.length > 0,
  })

  return useMemo(() => {
    const map = new Map<string, UserSummary>()
    for (const user of data?.users ?? []) {
      map.set(user.id, user)
    }
    return map
  }, [data])
}
