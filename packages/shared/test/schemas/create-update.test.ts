import { describe, expect, it } from 'vitest'
import {
  type CreateProjectPayload,
  createProjectSchema,
  updateProjectSchema,
} from '../../src/schemas/project.js'
import {
  type CreateTaskPayload,
  createTaskSchema,
  updateTaskSchema,
} from '../../src/schemas/task.js'

// 更新 schema 由创建 schema 的共享字段规则 .partial() 推导而来，
// 必须确保创建侧的默认值不会泄漏到更新侧（否则空 PATCH 会被补上默认值）
describe('任务创建与更新 schema', () => {
  it('创建时填充默认状态与优先级', () => {
    // 请求体类型（z.input）允许省略带默认值的字段
    const payload: CreateTaskPayload = { title: '写文档' }
    expect(payload.title).toBe('写文档')

    expect(createTaskSchema.parse({ title: '写文档' })).toEqual({
      title: '写文档',
      status: 'todo',
      priority: 'medium',
    })
  })

  it('更新时拒绝空对象，且不填充默认值', () => {
    expect(updateTaskSchema.safeParse({}).success).toBe(false)
    expect(updateTaskSchema.parse({ status: 'completed' })).toEqual({ status: 'completed' })
  })
})

describe('项目创建与更新 schema', () => {
  it('创建时填充默认状态', () => {
    const payload: CreateProjectPayload = { name: 'TaskFlow' }
    expect(payload.name).toBe('TaskFlow')

    expect(createProjectSchema.parse({ name: 'TaskFlow' })).toEqual({
      name: 'TaskFlow',
      status: 'active',
      orgId: null,
    })
  })

  it('更新时拒绝空对象，且不填充默认值', () => {
    expect(updateProjectSchema.safeParse({}).success).toBe(false)
    expect(updateProjectSchema.parse({ name: 'TaskFlow 2' })).toEqual({ name: 'TaskFlow 2' })
  })
})
