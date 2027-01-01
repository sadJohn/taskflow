import { encodePresenceUserIds, type PresenceChange, parsePresenceUserIds } from '@repo/shared'
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect } from 'react'
import { getPresence } from './presence-api'

export const PRESENCE_STALE_TIME_MS = 20_000
export const PRESENCE_REFETCH_INTERVAL_MS = 30_000

/** 固定 key：所有页面共享一份「当前在线用户集合」，key 与缓存结果严格对齐。 */
export const presenceKeys = {
  all: ['presence'] as const,
}

// 调度元信息（非渲染状态）：目标订阅引用计数 + 每个 id 上次成功查询时间
const requestedCounts = new Map<string, number>()
const lastQueriedAt = new Map<string, number>()
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** 清理调度状态，供登出或测试隔离使用。 */
export function clearPresenceScheduler(): void {
  requestedCounts.clear()
  lastQueriedAt.clear()
}

/** 注册本组件关心的 id，返回此前无人订阅、本次真正新增的 id。 */
function registerTargets(userIds: string[]): string[] {
  const added: string[] = []
  for (const id of userIds) {
    const count = requestedCounts.get(id) ?? 0
    if (count === 0) added.push(id)
    requestedCounts.set(id, count + 1)
  }
  return added
}

function releaseTargets(userIds: string[]): void {
  for (const id of userIds) {
    const count = requestedCounts.get(id) ?? 0
    if (count <= 1) requestedCounts.delete(id)
    else requestedCounts.set(id, count - 1)
  }
}

/** 取出超过 staleTime 未查询的目标 id，并原子地打上本次查询时间戳。 */
function takeDueIds(forceAll = false): string[] {
  const now = Date.now()
  const due: string[] = []
  for (const id of requestedCounts.keys()) {
    if (forceAll || now - (lastQueriedAt.get(id) ?? 0) >= PRESENCE_STALE_TIME_MS) due.push(id)
  }
  for (const id of due) lastQueriedAt.set(id, now)
  return due
}

/** 快照只覆盖本次查询的 id，避免不同页面的快照互相清空状态。 */
export function mergePresenceSnapshot(
  prev: Set<string>,
  queriedIds: string[],
  onlineUserIds: string[],
): Set<string> {
  const online = new Set(onlineUserIds)
  const next = new Set(prev)
  for (const id of queriedIds) {
    if (online.has(id)) next.add(id)
    else next.delete(id)
  }
  return next
}

/** SSE 单用户增量：直接更新共享的 presence 缓存。 */
export function applyPresenceChange(queryClient: QueryClient, change: PresenceChange): void {
  queryClient.setQueryData<Set<string>>(presenceKeys.all, (prev) => {
    const current = prev ?? new Set<string>()
    if (current.has(change.userId) === change.online) return prev
    const next = new Set(current)
    if (change.online) next.add(change.userId)
    else next.delete(change.userId)
    return next
  })
}

async function fetchPresenceSnapshot(queryClient: QueryClient): Promise<Set<string>> {
  const prev = queryClient.getQueryData<Set<string>>(presenceKeys.all)
  // 缓存不存在（如 GC 回收后）时强制拉全量目标
  const due = takeDueIds(prev === undefined)
  if (due.length === 0) return prev ?? new Set<string>()
  const dto = await getPresence(due)
  return mergePresenceSnapshot(prev ?? new Set<string>(), due, dto.onlineUserIds)
}

/** 按单个 userId 订阅布尔值；只负责读，定时调度由 usePresenceSync 承担。 */
export function useIsUserOnline(userId: string): boolean {
  const queryClient = useQueryClient()
  return (
    useQuery({
      queryKey: presenceKeys.all,
      queryFn: () => fetchPresenceSnapshot(queryClient),
      select: (onlineIds: Set<string>) => onlineIds.has(userId),
      enabled: false,
    }).data ?? false
  )
}

/** 注册关心的 id 并把差量快照同步到共享缓存；同一 key 自动合并请求与定时器。 */
export function usePresenceSync(userIds: string[]): void {
  const queryClient = useQueryClient()
  const encoded = encodePresenceUserIds(userIds)

  // layout effect 先于 React Query 的 passive effect，确保首次自动查询已拿到完整目标集合
  const { refetch } = useQuery<Set<string>>({
    queryKey: presenceKeys.all,
    queryFn: () => fetchPresenceSnapshot(queryClient),
    staleTime: PRESENCE_STALE_TIME_MS,
    refetchInterval: PRESENCE_REFETCH_INTERVAL_MS,
  })

  useIsomorphicLayoutEffect(() => {
    const targets = parsePresenceUserIds(encoded)
    const added = registerTargets(targets)
    // 合并同一次提交内所有订阅者的注册，避免先挂载者抢先发出不完整请求
    if (added.length > 0) {
      queueMicrotask(() => {
        void refetch({ cancelRefetch: false })
      })
    }
    return () => releaseTargets(targets)
  }, [encoded, refetch])
}
