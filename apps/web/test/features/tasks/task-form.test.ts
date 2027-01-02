import type { TaskDto } from '@repo/shared'
import { describe, expect, it } from 'vitest'
import {
  emptyTaskFormValues,
  fromLocalDateTimeInput,
  getAllowedStatusOptions,
  taskFormSchema,
  taskToFormValues,
  toCreateTaskInput,
  toLocalDateTimeInput,
  toUpdateTaskInput,
} from '@/features/tasks/task-form'

const task: TaskDto = {
  id: 't1',
  userId: 'u1',
  title: '任务',
  description: '描述',
  status: 'in_progress',
  priority: 'high',
  dueAt: '2026-12-19T12:00:00.000Z',
  projectId: null,
  assigneeId: null,
  createdAt: '2026-12-19T10:00:00.000Z',
  updatedAt: '2026-12-19T10:00:00.000Z',
  completedAt: null,
}

describe('taskFormSchema', () => {
  it('标题必填且不超过 200，描述不超过 5000', () => {
    expect(taskFormSchema.safeParse({ ...emptyTaskFormValues, title: '写计划' }).success).toBe(true)
    expect(taskFormSchema.safeParse({ ...emptyTaskFormValues, title: '  ' }).success).toBe(false)
    expect(
      taskFormSchema.safeParse({ ...emptyTaskFormValues, title: 'a'.repeat(201) }).success,
    ).toBe(false)
    expect(
      taskFormSchema.safeParse({
        ...emptyTaskFormValues,
        title: 'x',
        description: 'a'.repeat(5001),
      }).success,
    ).toBe(false)
  })
})

describe('datetime-local 转换', () => {
  it('空值转为 null，分钟精度时间往返一致', () => {
    expect(fromLocalDateTimeInput('')).toBeNull()
    const local = toLocalDateTimeInput('2026-12-19T12:00:00.000Z')
    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    expect(fromLocalDateTimeInput(local)).toBe('2026-12-19T12:00:00.000Z')
  })
})

describe('表单值与契约转换', () => {
  it('空描述与空截止时间提交为 null，其余字段原样进入请求体', () => {
    expect(
      toCreateTaskInput({
        title: '写计划',
        description: '   ',
        status: 'todo',
        priority: 'high',
        dueAt: '',
        projectId: '',
        assigneeId: '',
      }),
    ).toEqual({
      title: '写计划',
      description: null,
      status: 'todo',
      priority: 'high',
      dueAt: null,
      projectId: null,
      assigneeId: null,
    })

    const update = toUpdateTaskInput({
      title: '新标题',
      description: '说明',
      status: 'completed',
      priority: 'medium',
      dueAt: toLocalDateTimeInput('2026-12-19T12:00:00.000Z'),
      projectId: '',
      assigneeId: '',
    })
    expect(update).toEqual({
      title: '新标题',
      description: '说明',
      status: 'completed',
      priority: 'medium',
      dueAt: '2026-12-19T12:00:00.000Z',
      projectId: null,
      assigneeId: null,
    })
  })

  it('项目与负责人空串提交为 null，非空原样提交，回填正确', () => {
    expect(
      toCreateTaskInput({ ...emptyTaskFormValues, title: 't', projectId: 'p1', assigneeId: 'u2' }),
    ).toMatchObject({ projectId: 'p1', assigneeId: 'u2' })
    expect(
      toUpdateTaskInput({ ...emptyTaskFormValues, title: 't', projectId: '', assigneeId: '' }),
    ).toMatchObject({ projectId: null, assigneeId: null })
    expect(taskToFormValues({ ...task, projectId: 'p1', assigneeId: 'u2' })).toMatchObject({
      projectId: 'p1',
      assigneeId: 'u2',
    })
    expect(taskToFormValues({ ...task, projectId: null, assigneeId: null })).toMatchObject({
      projectId: '',
      assigneeId: '',
    })
  })

  it('个人任务表单不允许填写负责人', () => {
    expect(
      taskFormSchema.safeParse({
        ...emptyTaskFormValues,
        title: 't',
        projectId: '',
        assigneeId: 'u2',
      }).success,
    ).toBe(false)
    expect(
      taskFormSchema.safeParse({
        ...emptyTaskFormValues,
        title: 't',
        projectId: 'p1',
        assigneeId: 'u2',
      }).success,
    ).toBe(true)
  })

  it('从任务回填表单与允许状态选项正确', () => {
    expect(taskToFormValues(task)).toMatchObject({
      title: '任务',
      description: '描述',
      status: 'in_progress',
      priority: 'high',
    })
    expect(taskToFormValues({ ...task, description: null })).toMatchObject({ description: '' })
    expect(getAllowedStatusOptions('todo')).toEqual(['todo', 'in_progress', 'completed'])
    expect(getAllowedStatusOptions('in_progress')).toEqual(['in_progress', 'completed'])
    expect(getAllowedStatusOptions('completed')).toEqual(['completed', 'in_progress'])
  })

  it('描述原样保留 Markdown 语法与多行内容，空描述归一为 null', () => {
    const markdown = '## 步骤\n\n- [ ] 第一步\n- **注意** 缩进'
    expect(
      toCreateTaskInput({ ...emptyTaskFormValues, title: 'T', description: markdown }).description,
    ).toBe(markdown)
    expect(
      toCreateTaskInput({ ...emptyTaskFormValues, title: 'T', description: '  \n ' }).description,
    ).toBeNull()
  })

  it('描述最多包含 10 张 Markdown 图片', () => {
    const images = (count: number) =>
      Array.from({ length: count }, (_, i) => `![i${i}](https://media.test/${i}.png)`).join('\n')
    expect(
      taskFormSchema.safeParse({
        ...emptyTaskFormValues,
        title: 't',
        description: images(10),
      }).success,
    ).toBe(true)
    const tooMany = taskFormSchema.safeParse({
      ...emptyTaskFormValues,
      title: 't',
      description: images(11),
    })
    expect(tooMany.success).toBe(false)
    if (!tooMany.success) {
      expect(tooMany.error.issues[0]?.path).toEqual(['description'])
      expect(tooMany.error.issues[0]?.message).toBe('tasks.validation.tooManyImages')
    }
  })
})
