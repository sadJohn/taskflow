import type { NotificationListQuery } from '@repo/shared'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getUnreadCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from './notification-api'
import { invalidateNotificationQueries, notificationKeys } from './notification-query'
import {
  resolveNotificationRefetchInterval,
  useNotificationRealtimeConnected,
} from './notification-realtime'

export function useNotificationList(query: NotificationListQuery) {
  const connected = useNotificationRealtimeConnected()
  return useQuery({
    queryKey: notificationKeys.list(query),
    queryFn: () => listNotifications(query),
    placeholderData: keepPreviousData,
    refetchInterval: resolveNotificationRefetchInterval(connected),
    refetchOnWindowFocus: true,
  })
}

export function useUnreadNotificationCount() {
  const connected = useNotificationRealtimeConnected()
  return useQuery({
    queryKey: notificationKeys.unreadCount(),
    queryFn: getUnreadCount,
    refetchInterval: resolveNotificationRefetchInterval(connected),
    refetchOnWindowFocus: true,
  })
}

export function useMarkNotificationRead() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: () => invalidateNotificationQueries(queryClient),
  })
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: () => invalidateNotificationQueries(queryClient),
  })
}
