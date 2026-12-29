import type {
  CursorPaginated,
  MarkAllReadResultDto,
  NotificationDto,
  NotificationListQuery,
  UnreadCountDto,
} from '@repo/shared'
import { request } from '@/lib/api-client'

export function toNotificationListSearchParams(query: NotificationListQuery): URLSearchParams {
  const params = new URLSearchParams()
  params.set('pageSize', String(query.pageSize))
  if (query.cursor) params.set('cursor', query.cursor)
  if (query.unreadOnly) params.set('unreadOnly', 'true')
  return params
}

export function listNotifications(
  query: NotificationListQuery,
): Promise<CursorPaginated<NotificationDto>> {
  return request<CursorPaginated<NotificationDto>>('notifications', {
    searchParams: toNotificationListSearchParams(query),
  })
}

export function getUnreadCount(): Promise<UnreadCountDto> {
  return request<UnreadCountDto>('notifications/unread-count')
}

export function markNotificationRead(id: string): Promise<NotificationDto> {
  return request<NotificationDto>(`notifications/${encodeURIComponent(id)}/read`, {
    method: 'PATCH',
  })
}

export function markAllNotificationsRead(): Promise<MarkAllReadResultDto> {
  return request<MarkAllReadResultDto>('notifications/read-all', { method: 'POST' })
}
