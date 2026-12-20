import type { NotificationDto, NotificationType } from '@repo/shared'
import type { TranslationKey } from '@/i18n'

export const NOTIFICATION_TYPE_LABEL_KEYS: Record<NotificationType, TranslationKey> = {
  task_assigned: 'notifications.type.task_assigned',
  task_commented: 'notifications.type.task_commented',
  task_due_soon: 'notifications.type.task_due_soon',
  task_overdue: 'notifications.type.task_overdue',
  daily_summary: 'notifications.type.daily_summary',
}

export const NOTIFICATION_BODY_KEYS: Record<NotificationType, TranslationKey> = {
  task_assigned: 'notifications.body.task_assigned',
  task_commented: 'notifications.body.task_commented',
  task_due_soon: 'notifications.body.task_due_soon',
  task_overdue: 'notifications.body.task_overdue',
  daily_summary: 'notifications.body.daily_summary',
}

export function getNotificationBodyParams(
  notification: NotificationDto,
): Record<string, string | number> {
  if (notification.type === 'daily_summary') {
    const summary = notification.data.summary
    return {
      todo: summary?.todo ?? 0,
      inProgress: summary?.inProgress ?? 0,
      overdue: summary?.overdue ?? 0,
    }
  }
  return { title: notification.data.title ?? '' }
}
