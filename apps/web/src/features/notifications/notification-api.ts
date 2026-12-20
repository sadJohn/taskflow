import type {
  MarkAllReadResultDto,
  NotificationDto,
  NotificationListQuery,
  Paginated,
  UnreadCountDto,
} from '@repo/shared'
import { request } from '@/lib/api-client'

export function toNotificationListSearchParams(query: NotificationListQuery): URLSearchParams {
  const params = new URLSearchParams()
  params.set('page', String(query.page))
  params.set('pageSize', String(query.pageSize))
  if (query.unreadOnly) params.set('unreadOnly', 'true')
  return params
}

export function listNotifications(
  query: NotificationListQuery,
): Promise<Paginated<NotificationDto>> {
  return request<Paginated<NotificationDto>>('notifications', {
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
