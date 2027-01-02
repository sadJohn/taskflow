import type { NotificationDto } from '@repo/shared'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DelayedSkeleton, Skeleton } from '@/components/ui/skeleton'
import { NotificationListItem } from '@/features/notifications/components/notification-list-item'
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotificationList,
  useUnreadNotificationCount,
} from '@/features/notifications/notification-hooks'
import {
  collectNotificationPages,
  DEFAULT_NOTIFICATION_LIST_QUERY,
  type NotificationListFilter,
} from '@/features/notifications/notification-query'
import { ApiError } from '@/lib/api-error'
import { cn, toastError, toastSuccess } from '@/lib/utils'

export const Route = createFileRoute('/_auth/notifications')({
  component: NotificationsPage,
})

function NotificationsPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [unreadOnly, setUnreadOnly] = useState(false)
  const filter: NotificationListFilter = {
    pageSize: DEFAULT_NOTIFICATION_LIST_QUERY.pageSize,
    unreadOnly,
  }
  const {
    data,
    isPending,
    isError,
    error,
    isFetching,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
    refetch,
  } = useNotificationList(filter)
  const unreadCountQuery = useUnreadNotificationCount()
  const markReadMutation = useMarkNotificationRead()
  const markAllReadMutation = useMarkAllNotificationsRead()

  const unreadCount = unreadCountQuery.data?.count ?? 0
  const items = collectNotificationPages(data?.pages)

  const handleMarkAllRead = async () => {
    try {
      await markAllReadMutation.mutateAsync()
      toastSuccess('notifications.toast.readAll')
    } catch (err) {
      toastError(err)
    }
  }

  const handleOpen = (notification: NotificationDto) => {
    if (notification.readAt === null) {
      markReadMutation.mutate(notification.id)
    }
    // 关联任务可能已删除（taskId 为 null），此时只标记已读不跳转
    if (notification.taskId !== null) {
      void navigate({ to: '/tasks/$taskId', params: { taskId: notification.taskId } })
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t('notifications.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('notifications.description')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant={unreadOnly ? 'outline' : 'default'}
              aria-pressed={!unreadOnly}
              onClick={() => setUnreadOnly(false)}
            >
              {t('notifications.all')}
            </Button>
            <Button
              size="sm"
              variant={unreadOnly ? 'default' : 'outline'}
              aria-pressed={unreadOnly}
              onClick={() => setUnreadOnly(true)}
            >
              {t('notifications.unreadOnly')}
            </Button>
          </div>
          <Button
            size="sm"
            disabled={unreadCount === 0 || markAllReadMutation.isPending}
            onClick={() => {
              void handleMarkAllRead()
            }}
          >
            {t('notifications.markAllRead')}
          </Button>
        </div>
      </div>

      {isPending ? (
        <DelayedSkeleton pending={isPending} className="space-y-3">
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} className="h-20 w-full" />
          ))}
        </DelayedSkeleton>
      ) : isError ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('notifications.loadError')}</CardTitle>
            <CardDescription role="alert">
              {error instanceof ApiError ? error.message : t('common.internal_error')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant="outline"
              onClick={() => {
                void refetch()
              }}
            >
              {t('common.retry')}
            </Button>
          </CardContent>
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {t(unreadOnly ? 'notifications.empty.unread' : 'notifications.empty.title')}
            </CardTitle>
          </CardHeader>
        </Card>
      ) : (
        <>
          <div
            className={cn(
              'space-y-3',
              isFetching && !isFetchingNextPage && 'opacity-60 transition-opacity',
            )}
          >
            <AnimatePresence mode="popLayout">
              {items.map((notification) => (
                <NotificationListItem
                  key={notification.id}
                  notification={notification}
                  onOpen={handleOpen}
                  isPending={
                    markReadMutation.isPending && markReadMutation.variables === notification.id
                  }
                />
              ))}
            </AnimatePresence>
          </div>
          {hasNextPage ? (
            <div className="flex justify-center">
              <Button
                variant="outline"
                className="min-w-32"
                disabled={isFetchingNextPage}
                onClick={() => {
                  void fetchNextPage()
                }}
              >
                {isFetchingNextPage ? <Loader2 className="size-4 animate-spin" /> : null}
                {t('notifications.loadMore')}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}
