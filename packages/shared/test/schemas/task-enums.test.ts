import { describe, expect, it } from 'vitest'
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  taskPrioritySchema,
  taskStatusSchema,
} from '../../src/schemas/task.js'

describe('任务状态与优先级枚举', () => {
  it('状态仅允许 todo / in_progress / completed', () => {
    expect(TASK_STATUSES).toEqual(['todo', 'in_progress', 'completed'])
    expect(taskStatusSchema.parse('in_progress')).toBe('in_progress')
    expect(taskStatusSchema.safeParse('done').success).toBe(false)
  })

  it('优先级仅允许 low / medium / high / urgent', () => {
    expect(TASK_PRIORITIES).toEqual(['low', 'medium', 'high', 'urgent'])
    expect(taskPrioritySchema.parse('urgent')).toBe('urgent')
    expect(taskPrioritySchema.safeParse('critical').success).toBe(false)
  })
})
