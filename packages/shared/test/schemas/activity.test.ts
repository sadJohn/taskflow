import { describe, expect, it } from 'vitest'
import {
  activityDataSchema,
  activityListQuerySchema,
  activitySchema,
  activityTypeSchema,
} from '../../src/schemas/activity.js'
import { encodeCursor } from '../../src/utils/pagination.js'

describe('activityTypeSchema', () => {
  it('仅接受四种活动类型', () => {
    expect(activityTypeSchema.parse('task_created')).toBe('task_created')
    expect(activityTypeSchema.parse('comment_created')).toBe('comment_created')
    expect(activityTypeSchema.safeParse('task_assigned').success).toBe(false)
  })
})

describe('activityDataSchema', () => {
  it('校验 changes 字段白名单与可空 from/to', () => {
    expect(
      activityDataSchema.parse({
        taskId: 't1',
        title: '任务',
        changes: [{ field: 'status', from: 'todo', to: 'in_progress' }],
      }).changes,
    ).toHaveLength(1)
    expect(
      activityDataSchema.safeParse({
        taskId: 't1',
        title: 'x',
        changes: [{ field: 'unknown', from: null, to: null }],
      }).success,
    ).toBe(false)
  })
})

describe('activitySchema', () => {
  it('校验项目/任务可空与 UTC 时间', () => {
    const dto = {
      id: 'a1',
      projectId: null,
      taskId: 't1',
      actorId: 'u1',
      actorName: 'User 1',
      type: 'task_created',
      data: { taskId: 't1', title: '任务' },
      createdAt: '2026-12-19T12:00:00.000Z',
    }
    expect(activitySchema.parse(dto)).toEqual(dto)
  })

  it('actorId 与 actorName 可空，操作者注销后活动仍可解析', () => {
    const parsed = activitySchema.safeParse({
      id: 'a1',
      projectId: null,
      taskId: 't1',
      actorId: null,
      actorName: null,
      type: 'task_created',
      data: { taskId: 't1', title: '任务' },
      createdAt: '2026-12-19T12:00:00.000Z',
    })
    expect(parsed.success).toBe(true)
    expect(parsed.success && parsed.data.actorId).toBeNull()
    expect(parsed.success && parsed.data.actorName).toBeNull()
  })
})

describe('activityListQuerySchema', () => {
  it('缺省时不带游标并返回默认 pageSize', () => {
    expect(activityListQuerySchema.parse({})).toEqual({ pageSize: 20 })
  })

  it('接受合法游标并转换 pageSize', () => {
    const cursor = encodeCursor({ createdAt: '2026-12-19T12:00:00.000Z', id: 'a1' })
    expect(activityListQuerySchema.parse({ cursor, pageSize: '10' })).toEqual({
      cursor,
      pageSize: 10,
    })
  })

  it('拒绝非法游标与越界 pageSize', () => {
    expect(activityListQuerySchema.safeParse({ cursor: 'not-a-cursor' }).success).toBe(false)
    expect(activityListQuerySchema.safeParse({ cursor: '' }).success).toBe(false)
    expect(activityListQuerySchema.safeParse({ pageSize: 0 }).success).toBe(false)
    expect(activityListQuerySchema.safeParse({ pageSize: 101 }).success).toBe(false)
  })
})
