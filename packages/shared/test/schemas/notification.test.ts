import { describe, expect, it } from 'vitest'
import {
  markAllReadResultSchema,
  NOTIFICATION_SSE_EVENT,
  notificationDtoSchema,
  notificationJobPayloadSchema,
  notificationListQuerySchema,
  unreadCountSchema,
} from '../../src/schemas/notification.js'
import { encodeCursor } from '../../src/utils/pagination.js'

describe('notificationListQuerySchema', () => {
  it('缺省分页与 unreadOnly=false', () => {
    expect(notificationListQuerySchema.parse({})).toEqual({
      pageSize: 20,
      unreadOnly: false,
    })
  })

  it('解析合法游标与 unreadOnly 的 true / false 字符串', () => {
    const cursor = encodeCursor({ createdAt: '2026-12-20T10:00:00.000Z', id: 'n1' })
    expect(notificationListQuerySchema.parse({ cursor, unreadOnly: 'true' })).toEqual({
      cursor,
      pageSize: 20,
      unreadOnly: true,
    })
    expect(notificationListQuerySchema.parse({ unreadOnly: 'false' }).unreadOnly).toBe(false)
  })

  it('拒绝非法游标与 unreadOnly', () => {
    expect(notificationListQuerySchema.safeParse({ cursor: 'invalid-cursor' }).success).toBe(false)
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

describe('NOTIFICATION_SSE_EVENT', () => {
  it('前后端共享的通知推送事件名保持为 notification:new', () => {
    expect(NOTIFICATION_SSE_EVENT).toBe('notification:new')
  })
})

describe('notificationJobPayloadSchema', () => {
  const payload = {
    recipientId: 'u2',
    type: 'task_assigned',
    taskId: 't1',
    dedupeKey: 'task_assigned:t1:2026-12-19T10:00:00.000Z',
    data: { taskId: 't1', title: '任务', actorId: 'u1' },
  }

  it('解析合法的通知作业负载', () => {
    expect(notificationJobPayloadSchema.parse(payload)).toEqual(payload)
    expect(notificationJobPayloadSchema.parse({ ...payload, taskId: null }).taskId).toBeNull()
    expect(notificationJobPayloadSchema.parse({ ...payload, requestId: 'req-1' }).requestId).toBe(
      'req-1',
    )
  })

  it('拒绝缺少 recipientId 或非法 type 的负载', () => {
    const { recipientId: _omitted, ...missingRecipient } = payload
    expect(notificationJobPayloadSchema.safeParse(missingRecipient).success).toBe(false)
    expect(
      notificationJobPayloadSchema.safeParse({ ...payload, type: 'unknown_type' }).success,
    ).toBe(false)
  })

  it('所有权与成员变更类通知类型可解析，且负载不关联任务', () => {
    for (const type of [
      'project_ownership_transferred',
      'organization_ownership_transferred',
      'organization_member_joined',
      'organization_member_left',
      'organization_member_removed',
      'project_member_added',
      'project_member_removed',
    ] as const) {
      const memberPayload = {
        recipientId: 'u2',
        type,
        taskId: null,
        dedupeKey: `${type}:o1:u2:${Date.now()}`,
        data: { projectTitle: '项目', organizationName: '组织', unassignedCount: 2, actorId: 'u1' },
      }
      expect(notificationJobPayloadSchema.parse(memberPayload).type).toBe(type)
    }
  })
})
