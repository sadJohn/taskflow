import type { NotificationListQuery } from '@repo/shared'
import type { QueryClient } from '@tanstack/react-query'

export const NOTIFICATION_PAGE_SIZE = 10
export const NOTIFICATION_POLL_INTERVAL_MS = 30_000

export const DEFAULT_NOTIFICATION_LIST_QUERY: NotificationListQuery = {
  page: 1,
  pageSize: NOTIFICATION_PAGE_SIZE,
  unreadOnly: false,
}

export const notificationKeys = {
  all: ['notifications'] as const,
  lists: () => [...notificationKeys.all, 'list'] as const,
  list: (query: NotificationListQuery) => [...notificationKeys.lists(), query] as const,
  unreadCount: () => [...notificationKeys.all, 'unreadCount'] as const,
}

export async function invalidateNotificationQueries(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: notificationKeys.lists() }),
    queryClient.invalidateQueries({ queryKey: notificationKeys.unreadCount() }),
  ])
}
