import { describe, expect, it } from 'vitest'
import {
  markAllReadResultSchema,
  notificationDtoSchema,
  notificationListQuerySchema,
  unreadCountSchema,
} from '../../src/schemas/notification.js'

describe('notificationListQuerySchema', () => {
  it('缺省分页与 unreadOnly=false', () => {
    expect(notificationListQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 20,
      unreadOnly: false,
    })
  })

  it('解析 unreadOnly 的 true / false 字符串', () => {
    expect(notificationListQuerySchema.parse({ unreadOnly: 'true' }).unreadOnly).toBe(true)
    expect(notificationListQuerySchema.parse({ unreadOnly: 'false' }).unreadOnly).toBe(false)
  })

  it('拒绝非法 unreadOnly', () => {
    expect(notificationListQuerySchema.safeParse({ unreadOnly: '1' }).success).toBe(false)
  })
})

describe('通知响应契约', () => {
  it('DTO 允许 readAt 为 null 或 ISO 时间字符串', () => {
    const base = {
      id: 'n1',
      type: 'task_assigned',
      taskId: 't1',
      data: { taskId: 't1', title: '任务' },
      createdAt: '2026-12-20T10:00:00.000Z',
    }
    expect(notificationDtoSchema.parse({ ...base, readAt: null }).readAt).toBeNull()
    expect(
      notificationDtoSchema.parse({ ...base, readAt: '2026-12-20T11:00:00.000Z' }).readAt,
    ).toBe('2026-12-20T11:00:00.000Z')
  })

  it('未读数与全部已读结果要求非负整数', () => {
    expect(unreadCountSchema.parse({ count: 3 }).count).toBe(3)
    expect(markAllReadResultSchema.parse({ updated: 0 }).updated).toBe(0)
    expect(unreadCountSchema.safeParse({ count: -1 }).success).toBe(false)
  })
})
