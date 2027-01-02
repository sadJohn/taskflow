import type { NotificationDto, NotificationType } from '@repo/shared'
import type { TranslationKey } from '@/i18n'

export const NOTIFICATION_TYPE_LABEL_KEYS: Record<NotificationType, TranslationKey> = {
  task_assigned: 'notifications.type.task_assigned',
  task_commented: 'notifications.type.task_commented',
  task_due_soon: 'notifications.type.task_due_soon',
  task_overdue: 'notifications.type.task_overdue',
  daily_summary: 'notifications.type.daily_summary',
  project_ownership_transferred: 'notifications.type.project_ownership_transferred',
  organization_ownership_transferred: 'notifications.type.organization_ownership_transferred',
  organization_member_joined: 'notifications.type.organization_member_joined',
  organization_member_left: 'notifications.type.organization_member_left',
  organization_member_removed: 'notifications.type.organization_member_removed',
  project_member_added: 'notifications.type.project_member_added',
  project_member_removed: 'notifications.type.project_member_removed',
}

export const NOTIFICATION_BODY_KEYS: Record<NotificationType, TranslationKey> = {
  task_assigned: 'notifications.body.task_assigned',
  task_commented: 'notifications.body.task_commented',
  task_due_soon: 'notifications.body.task_due_soon',
  task_overdue: 'notifications.body.task_overdue',
  daily_summary: 'notifications.body.daily_summary',
  project_ownership_transferred: 'notifications.body.project_ownership_transferred',
  organization_ownership_transferred: 'notifications.body.organization_ownership_transferred',
  organization_member_joined: 'notifications.body.organization_member_joined',
  organization_member_left: 'notifications.body.organization_member_left',
  organization_member_removed: 'notifications.body.organization_member_removed',
  project_member_added: 'notifications.body.project_member_added',
  project_member_removed: 'notifications.body.project_member_removed',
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
  // 被移出组织且名下有任务被清空负责人时，使用带任务数的文案变体
  if (
    notification.type === 'organization_member_removed' &&
    (notification.data.unassignedCount ?? 0) > 0
  ) {
    return {
      organizationName: notification.data.organizationName ?? '',
      unassignedCount: notification.data.unassignedCount ?? 0,
    }
  }
  if (notification.type === 'project_ownership_transferred') {
    return { projectTitle: notification.data.projectTitle ?? '' }
  }
  if (
    notification.type === 'organization_ownership_transferred' ||
    notification.type === 'organization_member_joined' ||
    notification.type === 'organization_member_left' ||
    notification.type === 'organization_member_removed'
  ) {
    return { organizationName: notification.data.organizationName ?? '' }
  }
  if (
    notification.type === 'project_member_added' ||
    notification.type === 'project_member_removed'
  ) {
    return { projectTitle: notification.data.projectTitle ?? '' }
  }
  return { title: notification.data.title ?? '' }
}

/** 被移出组织且名下有任务被清空负责人时使用带任务数的文案变体 */
export function getNotificationBodyKey(notification: NotificationDto): TranslationKey {
  if (
    notification.type === 'organization_member_removed' &&
    (notification.data.unassignedCount ?? 0) > 0
  ) {
    return 'notifications.body.organization_member_removed_tasks'
  }
  return NOTIFICATION_BODY_KEYS[notification.type]
}
