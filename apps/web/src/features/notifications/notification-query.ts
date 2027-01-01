import type { CursorPaginated, NotificationDto, NotificationListQuery } from '@repo/shared'
import type { QueryClient } from '@tanstack/react-query'

export const NOTIFICATION_PAGE_SIZE = 10
export const NOTIFICATION_POLL_INTERVAL_MS = 30_000

export type NotificationListFilter = Omit<NotificationListQuery, 'cursor'>

export const DEFAULT_NOTIFICATION_LIST_QUERY: NotificationListFilter = {
  pageSize: NOTIFICATION_PAGE_SIZE,
  unreadOnly: false,
}

export const notificationKeys = {
  all: ['notifications'] as const,
  lists: () => [...notificationKeys.all, 'list'] as const,
  list: (query: NotificationListFilter) => [...notificationKeys.lists(), query] as const,
  unreadCount: () => [...notificationKeys.all, 'unreadCount'] as const,
}

/** 新通知到达会改变游标边界，重置到第一页避免已加载页之间错位或遗漏。 */
export async function resetNotificationListQueries(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.resetQueries({ queryKey: notificationKeys.lists() }),
    queryClient.invalidateQueries({ queryKey: notificationKeys.unreadCount() }),
  ])
}

export async function invalidateNotificationQueries(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: notificationKeys.lists() }),
    queryClient.invalidateQueries({ queryKey: notificationKeys.unreadCount() }),
  ])
}

/** SSE 已连接时由增量事件驱动刷新，断开时退回轮询兜底。 */
export function resolveNotificationRefetchInterval(connected: boolean): number | false {
  return connected ? false : NOTIFICATION_POLL_INTERVAL_MS
}

/** 合并已加载的游标页并按 id 去重，避免数据变动后跨页出现重复项。 */
export function collectNotificationPages(
  pages: readonly CursorPaginated<NotificationDto>[] | undefined,
): NotificationDto[] {
  if (!pages) return []
  const seen = new Set<string>()
  const items: NotificationDto[] = []
  for (const page of pages) {
    for (const item of page.items) {
      if (seen.has(item.id)) continue
      seen.add(item.id)
      items.push(item)
    }
  }
  return items
}
