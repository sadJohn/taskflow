import type { NotificationDto } from '@repo/shared'
import { motion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { Card } from '@/components/ui/card'
import { formatDateTime } from '@/features/tasks/task-format'
import { useLanguage } from '@/hooks/use-language'
import { listItemVariants } from '@/lib/motion'
import { cn } from '@/lib/utils'
import {
  getNotificationBodyParams,
  NOTIFICATION_BODY_KEYS,
  NOTIFICATION_TYPE_LABEL_KEYS,
} from '../notification-format'

interface NotificationListItemProps {
  notification: NotificationDto
  onOpen: (notification: NotificationDto) => void
  isPending: boolean
}

export function NotificationListItem({
  notification,
  onOpen,
  isPending,
}: NotificationListItemProps) {
  const { t } = useTranslation()
  const { language } = useLanguage()
  const unread = notification.readAt === null

  return (
    <motion.div
      layout="position"
      variants={listItemVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
    >
      <Card className="p-0">
        <button
          type="button"
          disabled={isPending}
          onClick={() => onOpen(notification)}
          className="flex w-full items-start gap-3 p-4 text-left transition-colors hover:bg-accent/50 disabled:pointer-events-none disabled:opacity-50"
        >
          <span
            aria-hidden
            className={cn(
              'mt-1.5 size-2 shrink-0 rounded-full',
              unread ? 'bg-primary' : 'bg-transparent',
            )}
          />
          <span className="min-w-0 flex-1 space-y-1">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={cn(
                  'text-sm',
                  unread ? 'font-semibold' : 'font-medium text-muted-foreground',
                )}
              >
                {t(NOTIFICATION_TYPE_LABEL_KEYS[notification.type])}
              </span>
              <time className="text-xs text-muted-foreground">
                {formatDateTime(notification.createdAt, language)}
              </time>
            </span>
            <span
              className={cn('block text-sm wrap-break-word', !unread && 'text-muted-foreground')}
            >
              {t(
                NOTIFICATION_BODY_KEYS[notification.type],
                getNotificationBodyParams(notification),
              )}
            </span>
          </span>
        </button>
      </Card>
    </motion.div>
  )
}
