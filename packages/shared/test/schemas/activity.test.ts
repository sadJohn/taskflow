import { describe, expect, it } from 'vitest'
import {
  activityDataSchema,
  activitySchema,
  activityTypeSchema,
} from '../../src/schemas/activity.js'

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
})
