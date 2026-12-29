import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import {
  getUnreadCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from './notification-api'
import {
  invalidateNotificationQueries,
  type NotificationListFilter,
  notificationKeys,
} from './notification-query'
import {
  resolveNotificationRefetchInterval,
  useNotificationRealtimeConnected,
} from './notification-realtime'

export function useNotificationList(filter: NotificationListFilter) {
  const connected = useNotificationRealtimeConnected()
  return useInfiniteQuery({
    queryKey: notificationKeys.list(filter),
    queryFn: ({ pageParam }) => listNotifications({ ...filter, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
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
