import type { TaskDto } from '@repo/shared'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { changeLanguage } from '@/i18n'

const updateTaskMock = vi.hoisted(() => vi.fn())
const createTaskMock = vi.hoisted(() => vi.fn())
const uploadTaskImageMock = vi.hoisted(() => vi.fn())

vi.mock('@/features/tasks/task-image-api', () => ({ uploadTaskImage: uploadTaskImageMock }))
vi.mock('@/features/tasks/task-hooks', () => ({
  useCreateTask: () => ({ mutateAsync: createTaskMock, isPending: false }),
  useUpdateTask: () => ({ mutateAsync: updateTaskMock, isPending: false }),
}))
vi.mock('@/features/projects/project-hooks', () => ({
  useProjectList: () => ({ data: undefined }),
  useProjectMembers: () => ({ data: [] }),
}))
vi.mock('@/features/projects/project-query', () => ({ PROJECT_OPTIONS_QUERY: {} }))
vi.mock('@/components/user-select', () => ({ UserSelect: () => null }))

const { TaskForm } = await import('@/features/tasks/components/task-form')

const task: TaskDto = {
  id: 't1',
  userId: 'u1',
  title: '原始标题',
  description: '任务描述',
  status: 'todo',
  priority: 'medium',
  dueAt: null,
  projectId: null,
  assigneeId: null,
  createdAt: '2026-12-19T12:00:00.000Z',
  updatedAt: '2026-12-19T12:00:00.000Z',
}

let container: HTMLDivElement
let root: Root

beforeEach(async () => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  await changeLanguage('zh-CN')
  updateTaskMock.mockReset()
  createTaskMock.mockReset()
  uploadTaskImageMock.mockReset()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => {
    root.unmount()
  })
  container.remove()
})

describe('TaskForm 页面布局', () => {
  it('按两栏分组渲染，取消回到详情，保存成功后回调', async () => {
    updateTaskMock.mockResolvedValue(task)
    const onCancel = vi.fn()
    const onSubmitted = vi.fn()

    await act(async () => {
      root.render(
        <TaskForm layout="page" task={task} onCancel={onCancel} onSubmitted={onSubmitted} />,
      )
    })

    expect(container.textContent).toContain('任务内容')
    expect(container.textContent).toContain('属性')
    expect(container.querySelector<HTMLInputElement>('#task-form-title')?.value).toBe('原始标题')
    expect(container.querySelector<HTMLTextAreaElement>('#task-form-description')?.value).toBe(
      '任务描述',
    )

    const cancelButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('取消'),
    )
    if (!cancelButton) throw new Error('cancel button not found')
    await act(async () => {
      cancelButton.click()
    })
    expect(onCancel).toHaveBeenCalledTimes(1)

    const form = container.querySelector('form')
    if (!form) throw new Error('form not found')
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })

    expect(updateTaskMock).toHaveBeenCalledWith({
      id: 't1',
      input: expect.objectContaining({ title: '原始标题' }),
    })
    expect(onSubmitted).toHaveBeenCalledTimes(1)
  })
})
