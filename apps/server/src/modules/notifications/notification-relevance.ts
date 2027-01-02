import type { NotificationJobPayload } from '@repo/shared'
import type { NotificationTaskState } from './notification-job.repository.js'

/**
 * 投递前校验通知是否仍然有效：通知可能在队列中重试、延迟，或扫描后任务已被修改。
 * 失效通知不应打扰用户，由调用方转为不可重试失败保留记录。
 */
export function isNotificationRelevant(
  payload: NotificationJobPayload,
  task: NotificationTaskState | null,
): boolean {
  if (payload.type === 'daily_summary') {
    return payload.taskId === null
  }
  // 所有权变更与成员变更类通知不关联任务，入队即有效
  if (
    payload.type === 'project_ownership_transferred' ||
    payload.type === 'organization_ownership_transferred' ||
    payload.type === 'organization_member_joined' ||
    payload.type === 'organization_member_left' ||
    payload.type === 'organization_member_removed' ||
    payload.type === 'project_member_added' ||
    payload.type === 'project_member_removed'
  ) {
    return payload.taskId === null
  }
  if (task === null || payload.taskId === null) {
    return false
  }

  switch (payload.type) {
    case 'task_assigned':
      return task.assigneeId === payload.recipientId
    case 'task_commented': {
      const actorId = payload.data.actorId
      if (actorId === undefined || actorId === payload.recipientId) {
        return false
      }
      return task.userId === payload.recipientId || task.assigneeId === payload.recipientId
    }
    case 'task_due_soon':
    case 'task_overdue':
      return task.status !== 'completed' && task.dueAt?.toISOString() === payload.data.dueAt
  }
}
