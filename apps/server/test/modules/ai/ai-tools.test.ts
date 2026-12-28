import { ErrorCode, MessageKey } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../../../src/common/exceptions/business.exception.js'
import {
  AI_TOOL_NAMES,
  createAssistantTools,
  executeGetProject,
  executeGetTask,
  executeListProjects,
  executeListTasks,
  truncateText,
} from '../../../src/modules/ai/ai-tools.js'
import type { ProjectService } from '../../../src/modules/projects/project.service.js'
import type { TaskService } from '../../../src/modules/tasks/task.service.js'

const projectDto = {
  id: 'p1',
  name: '项目一',
  description: 'd'.repeat(300),
  status: 'active' as const,
  ownerId: 'u1',
  role: 'owner' as const,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-02T00:00:00.000Z',
}
const taskDto = {
  id: 't1',
  userId: 'u1',
  title: '任务一',
  description: 'x'.repeat(400),
  status: 'todo' as const,
  priority: 'high' as const,
  dueAt: null,
  projectId: null,
  assigneeId: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-02T00:00:00.000Z',
}

function createDeps() {
  const projects = {
    list: vi.fn().mockResolvedValue({ items: [projectDto], total: 1, page: 1, pageSize: 20 }),
    get: vi.fn().mockResolvedValue(projectDto),
    listMembers: vi.fn().mockResolvedValue([
      {
        projectId: 'p1',
        userId: 'u1',
        email: 'u1@example.com',
        name: '用户一',
        imageUrl: null,
        role: 'owner',
        joinedAt: '2026-12-01T00:00:00.000Z',
      },
    ]),
  }
  const tasks = {
    list: vi.fn().mockResolvedValue({ items: [taskDto], total: 1, page: 1, pageSize: 20 }),
    get: vi.fn().mockResolvedValue(taskDto),
  }
  return { projects, tasks } as unknown as {
    projects: typeof projects & ProjectService
    tasks: typeof tasks & TaskService
  }
}

describe('AI 只读工具', () => {
  it('只暴露 4 个只读工具', () => {
    const deps = createDeps()
    expect(Object.keys(createAssistantTools('u1', deps)).sort()).toEqual([...AI_TOOL_NAMES].sort())
  })

  it('truncateText 空值返回 null，超长截断并追加省略号', () => {
    expect(truncateText(null, 10)).toBeNull()
    expect(truncateText('abc', 10)).toBe('abc')
    expect(truncateText('a'.repeat(11), 10)).toBe(`${'a'.repeat(10)}…`)
  })

  it('list_projects 用当前 userId 与 limit 查询并裁剪描述', async () => {
    const deps = createDeps()
    const result = await executeListProjects('u1', { status: 'active', limit: 5 }, deps)
    expect(deps.projects.list).toHaveBeenCalledWith('u1', {
      page: 1,
      pageSize: 5,
      status: 'active',
      sortBy: 'updatedAt',
      sortOrder: 'desc',
    })
    expect(result.items[0]?.description).toBe(`${'d'.repeat(200)}…`)
  })

  it('get_project 返回项目与成员；无权限时返回 found:false', async () => {
    const deps = createDeps()
    const found = await executeGetProject('u1', { projectId: 'p1' }, deps)
    expect(found.found).toBe(true)
    if (found.found)
      expect(found.members).toEqual([{ name: '用户一', email: 'u1@example.com', role: 'owner' }])

    deps.projects.get.mockRejectedValue(
      new BusinessException(ErrorCode.NotFound, MessageKey.ProjectNotFound),
    )
    await expect(executeGetProject('u2', { projectId: 'p1' }, deps)).resolves.toEqual({
      found: false,
    })
  })

  it('list_tasks 透传时间与筛选条件并裁剪描述摘要', async () => {
    const deps = createDeps()
    const result = await executeListTasks(
      'u1',
      {
        projectId: 'p1',
        dueFrom: '2026-12-28T00:00:00.000Z',
        dueTo: '2027-01-04T00:00:00.000Z',
        limit: 10,
      },
      deps,
    )
    expect(deps.tasks.list).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({
        page: 1,
        pageSize: 10,
        projectId: 'p1',
        dueFrom: '2026-12-28T00:00:00.000Z',
        dueTo: '2027-01-04T00:00:00.000Z',
        sortBy: 'dueAt',
        sortOrder: 'asc',
      }),
    )
    expect(result.total).toBe(1)
    expect(result.items[0]?.description).toBe(`${'x'.repeat(300)}…`)
  })

  it('list_tasks 对无权限项目返回空结果而非抛错', async () => {
    const deps = createDeps()
    deps.tasks.list.mockRejectedValue(
      new BusinessException(ErrorCode.NotFound, MessageKey.ProjectNotFound),
    )
    await expect(executeListTasks('u2', { projectId: 'p1' }, deps)).resolves.toEqual({
      total: 0,
      items: [],
    })
  })

  it('get_task 无权限或不存在时返回 found:false', async () => {
    const deps = createDeps()
    await expect(executeGetTask('u1', { taskId: 't1' }, deps)).resolves.toMatchObject({
      found: true,
    })
    deps.tasks.get.mockRejectedValue(
      new BusinessException(ErrorCode.NotFound, MessageKey.TaskNotFound),
    )
    await expect(executeGetTask('u2', { taskId: 't1' }, deps)).resolves.toEqual({ found: false })
  })
})
