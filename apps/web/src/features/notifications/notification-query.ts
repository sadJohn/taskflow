import type { NotificationListQuery } from '@repo/shared'

export const NOTIFICATION_PAGE_SIZE = 10

export const DEFAULT_NOTIFICATION_LIST_QUERY: NotificationListQuery = {
  page: 1,
  pageSize: NOTIFICATION_PAGE_SIZE,
  unreadOnly: false,
}
