import { NOTIFICATION_TYPES, type NotificationDto } from '@repo/shared'
import { describe, expect, it } from 'vitest'
import {
  getNotificationBodyParams,
  NOTIFICATION_BODY_KEYS,
  NOTIFICATION_TYPE_LABEL_KEYS,
} from '@/features/notifications/notification-format'

function makeNotification(overrides: Partial<NotificationDto>): NotificationDto {
  return {
    id: 'n1',
    type: 'task_assigned',
    taskId: null,
    data: { title: '写计划' },
    readAt: null,
    createdAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  }
}

describe('通知文案 Key 映射', () => {
  it('五种通知类型均有 label Key 与 body Key', () => {
    expect(Object.keys(NOTIFICATION_TYPE_LABEL_KEYS).sort()).toEqual([...NOTIFICATION_TYPES].sort())
    expect(Object.keys(NOTIFICATION_BODY_KEYS).sort()).toEqual([...NOTIFICATION_TYPES].sort())
    expect(NOTIFICATION_TYPE_LABEL_KEYS.task_assigned).toBe('notifications.type.task_assigned')
    expect(NOTIFICATION_BODY_KEYS.task_assigned).toBe('notifications.body.task_assigned')
  })
})

describe('getNotificationBodyParams', () => {
  it('任务类通知返回 data.title，缺失时为空字符串', () => {
    expect(getNotificationBodyParams(makeNotification({ data: { title: '写计划' } }))).toEqual({
      title: '写计划',
    })
    expect(getNotificationBodyParams(makeNotification({ data: {} }))).toEqual({ title: '' })
  })

  it('daily_summary 返回 summary 统计，缺失时全为 0', () => {
    expect(
      getNotificationBodyParams(
        makeNotification({
          type: 'daily_summary',
          data: { summary: { todo: 2, inProgress: 3, overdue: 1 } },
        }),
      ),
    ).toEqual({ todo: 2, inProgress: 3, overdue: 1 })
    expect(
      getNotificationBodyParams(makeNotification({ type: 'daily_summary', data: {} })),
    ).toEqual({ todo: 0, inProgress: 0, overdue: 0 })
  })
})
