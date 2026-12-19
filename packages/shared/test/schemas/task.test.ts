import { describe, expect, it } from 'vitest'
import { createTaskSchema, taskSchema } from '../../src/schemas/task.js'

describe('createTaskSchema', () => {
  it('仅传 title 时补齐默认值并裁剪标题两端空白', () => {
    expect(createTaskSchema.parse({ title: '  写计划  ' })).toEqual({
      title: '写计划',
      status: 'todo',
      priority: 'medium',
    })
  })

  it('description / dueAt 省略与 null 等价，接受带时区偏移的 ISO 时间', () => {
    const parsed = createTaskSchema.parse({
      title: '任务',
      description: null,
      dueAt: '2026-12-19T20:00:00+08:00',
    })
    expect(parsed.description).toBeNull()
    expect(parsed.dueAt).toBe('2026-12-19T20:00:00+08:00')
  })

  it('剔除未知字段（客户端不能指定 userId / id）', () => {
    const parsed = createTaskSchema.parse({ title: 'x', userId: 'attacker', id: 'forced' })
    expect(parsed).not.toHaveProperty('userId')
    expect(parsed).not.toHaveProperty('id')
  })

  it('拒绝空标题、超长标题、非法枚举与非法时间', () => {
    expect(createTaskSchema.safeParse({ title: '   ' }).success).toBe(false)
    expect(createTaskSchema.safeParse({ title: 'a'.repeat(201) }).success).toBe(false)
    expect(createTaskSchema.safeParse({ title: 'x', status: 'done' }).success).toBe(false)
    expect(createTaskSchema.safeParse({ title: 'x', priority: 'p0' }).success).toBe(false)
    expect(createTaskSchema.safeParse({ title: 'x', dueAt: '2026-12-19' }).success).toBe(false)
  })
})

describe('taskSchema', () => {
  it('响应契约要求 UTC ISO 字符串且可空字段为 null', () => {
    const dto = {
      id: '0193a5b0-0000-7000-8000-000000000000',
      userId: 'u1',
      title: '任务',
      description: null,
      status: 'todo',
      priority: 'medium',
      dueAt: null,
      createdAt: '2026-12-19T12:00:00.000Z',
      updatedAt: '2026-12-19T12:00:00.000Z',
    }
    expect(taskSchema.parse(dto)).toEqual(dto)
    expect(taskSchema.safeParse({ ...dto, dueAt: 'not-a-date' }).success).toBe(false)
  })
})
