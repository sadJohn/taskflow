import { describe, expect, it } from 'vitest'
import {
  createTaskSchema,
  taskListQuerySchema,
  taskSchema,
  updateTaskSchema,
} from '../../src/schemas/task.js'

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

  it('projectId 接受字符串或 null，省略时不补默认值', () => {
    expect(createTaskSchema.parse({ title: 'x', projectId: 'p1' }).projectId).toBe('p1')
    expect(createTaskSchema.parse({ title: 'x', projectId: null }).projectId).toBeNull()
    expect(createTaskSchema.parse({ title: 'x' })).not.toHaveProperty('projectId')
  })

  it('assigneeId 接受字符串或 null，拒绝数字', () => {
    expect(createTaskSchema.parse({ title: 'x', assigneeId: 'u2' }).assigneeId).toBe('u2')
    expect(createTaskSchema.parse({ title: 'x', assigneeId: null }).assigneeId).toBeNull()
    expect(createTaskSchema.parse({ title: 'x' })).not.toHaveProperty('assigneeId')
    expect(createTaskSchema.safeParse({ title: 'x', assigneeId: 123 }).success).toBe(false)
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
      projectId: null,
      assigneeId: null,
      createdAt: '2026-12-19T12:00:00.000Z',
      updatedAt: '2026-12-19T12:00:00.000Z',
      completedAt: null,
    }
    expect(taskSchema.parse(dto)).toEqual(dto)
    expect(taskSchema.safeParse({ ...dto, dueAt: 'not-a-date' }).success).toBe(false)
    expect(taskSchema.parse({ ...dto, completedAt: '2026-12-19T12:30:00.000Z' }).completedAt).toBe(
      '2026-12-19T12:30:00.000Z',
    )
  })

  it('userId 可空，允许创建者注销后的项目任务', () => {
    const base = {
      id: '0193a5b0-0000-7000-8000-000000000000',
      userId: null,
      title: '任务',
      description: null,
      status: 'todo',
      priority: 'medium',
      dueAt: null,
      projectId: 'p1',
      assigneeId: null,
      createdAt: '2026-12-19T12:00:00.000Z',
      updatedAt: '2026-12-19T12:00:00.000Z',
      completedAt: null,
    }
    const parsed = taskSchema.safeParse(base)
    expect(parsed.success).toBe(true)
    expect(parsed.success && parsed.data.userId).toBeNull()
  })
})

describe('taskListQuerySchema', () => {
  it('空查询使用默认分页、默认排序 createdAt desc', () => {
    expect(taskListQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 20,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    })
  })

  it('强制转换分页数字并解析筛选条件', () => {
    expect(
      taskListQuerySchema.parse({
        page: '2',
        pageSize: '10',
        status: 'in_progress',
        priority: 'high',
        q: '  关键词  ',
        projectId: 'p1',
        sortBy: 'dueAt',
        sortOrder: 'asc',
      }),
    ).toEqual({
      page: 2,
      pageSize: 10,
      status: 'in_progress',
      priority: 'high',
      q: '关键词',
      projectId: 'p1',
      sortBy: 'dueAt',
      sortOrder: 'asc',
    })
  })

  it('拒绝非字符串 projectId', () => {
    expect(taskListQuerySchema.safeParse({ projectId: 123 }).success).toBe(false)
  })

  it('解析截止快捷筛选与 IANA 时区', () => {
    const parsed = taskListQuerySchema.parse({
      dueScope: 'due_soon',
      timezone: 'Asia/Shanghai',
    })
    expect(parsed.dueScope).toBe('due_soon')
    expect(parsed.timezone).toBe('Asia/Shanghai')
    expect(taskListQuerySchema.parse({})).not.toHaveProperty('dueScope')
  })

  it('拒绝非法 dueScope 与时区', () => {
    expect(taskListQuerySchema.safeParse({ dueScope: 'tomorrow' }).success).toBe(false)
    expect(taskListQuerySchema.safeParse({ timezone: 'Mars/Base' }).success).toBe(false)
  })

  it('拒绝非法状态、优先级、排序字段、排序方向与超长关键词', () => {
    expect(taskListQuerySchema.safeParse({ status: 'done' }).success).toBe(false)
    expect(taskListQuerySchema.safeParse({ priority: 'p0' }).success).toBe(false)
    expect(taskListQuerySchema.safeParse({ sortBy: 'title' }).success).toBe(false)
    expect(taskListQuerySchema.safeParse({ sortOrder: 'up' }).success).toBe(false)
    expect(taskListQuerySchema.safeParse({ q: 'a'.repeat(101) }).success).toBe(false)
  })
})

describe('updateTaskSchema', () => {
  it('支持部分更新，仅包含传入字段', () => {
    expect(updateTaskSchema.parse({ title: '  新标题  ' })).toEqual({ title: '新标题' })
  })

  it('显式 null 仅用于清空可空字段', () => {
    expect(updateTaskSchema.parse({ description: null, dueAt: null })).toEqual({
      description: null,
      dueAt: null,
    })
    expect(updateTaskSchema.parse({ projectId: null })).toEqual({ projectId: null })
    expect(updateTaskSchema.parse({ projectId: 'p1' })).toEqual({ projectId: 'p1' })
    expect(updateTaskSchema.safeParse({ projectId: 123 }).success).toBe(false)
    expect(updateTaskSchema.parse({ assigneeId: null })).toEqual({ assigneeId: null })
    expect(updateTaskSchema.parse({ assigneeId: 'u2' })).toEqual({ assigneeId: 'u2' })
    expect(updateTaskSchema.safeParse({ assigneeId: 123 }).success).toBe(false)
    expect(updateTaskSchema.safeParse({ title: null }).success).toBe(false)
    expect(updateTaskSchema.safeParse({ status: null }).success).toBe(false)
    expect(updateTaskSchema.safeParse({ priority: null }).success).toBe(false)
  })

  it('剔除 userId / id 等不允许字段，仅含不允许字段时校验失败', () => {
    expect(updateTaskSchema.parse({ title: 'x', userId: 'u2', id: 'forced' })).toEqual({
      title: 'x',
    })
    expect(updateTaskSchema.safeParse({ userId: 'u2' }).success).toBe(false)
    expect(updateTaskSchema.safeParse({}).success).toBe(false)
  })

  it('拒绝空标题、超长描述、非法状态与非法时间', () => {
    expect(updateTaskSchema.safeParse({ title: '   ' }).success).toBe(false)
    expect(updateTaskSchema.safeParse({ description: 'a'.repeat(5001) }).success).toBe(false)
    expect(updateTaskSchema.safeParse({ status: 'done' }).success).toBe(false)
    expect(updateTaskSchema.safeParse({ dueAt: '2026-12-19' }).success).toBe(false)
  })
})
