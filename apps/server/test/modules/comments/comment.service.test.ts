import { HttpStatus } from '@nestjs/common'
import { ErrorCode, MessageKey, type TaskDto } from '@repo/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../../../src/common/exceptions/business.exception.js'
import type { ActivityRepository } from '../../../src/modules/activities/activity.repository.js'
import type {
  CommentRepository,
  CommentRow,
  CommentWithAuthorRow,
} from '../../../src/modules/comments/comment.repository.js'
import { CommentService } from '../../../src/modules/comments/comment.service.js'
import type { TaskService } from '../../../src/modules/tasks/task.service.js'

const {
  getTaskMock,
  createCommentMock,
  findWithAuthorByIdMock,
  listByTaskMock,
  activityCreateMock,
} = vi.hoisted(() => ({
  getTaskMock: vi.fn(),
  createCommentMock: vi.fn(),
  findWithAuthorByIdMock: vi.fn(),
  listByTaskMock: vi.fn(),
  activityCreateMock: vi.fn(),
}))

const taskService = { get: getTaskMock } as unknown as TaskService
const repository = {
  create: createCommentMock,
  findWithAuthorById: findWithAuthorByIdMock,
  listByTask: listByTaskMock,
} as unknown as CommentRepository
const activityRepository = { create: activityCreateMock } as unknown as ActivityRepository
const service = new CommentService(taskService, repository, activityRepository)

const task: TaskDto = {
  id: 't1',
  userId: 'u1',
  title: '任务',
  description: null,
  status: 'todo',
  priority: 'medium',
  dueAt: null,
  projectId: 'p1',
  assigneeId: null,
  createdAt: '2026-12-19T10:00:00.000Z',
  updatedAt: '2026-12-19T10:00:00.000Z',
}

const commentRow: CommentRow = {
  id: 'c1',
  taskId: 't1',
  authorId: 'u1',
  content: '你好',
  createdAt: new Date('2026-12-19T11:00:00.000Z'),
  updatedAt: new Date('2026-12-19T11:00:00.000Z'),
}

const commentWithAuthor: CommentWithAuthorRow = {
  ...commentRow,
  authorName: 'User 1',
}

function taskNotFound(): BusinessException {
  return new BusinessException(
    ErrorCode.NotFound,
    MessageKey.TaskNotFound,
    undefined,
    HttpStatus.NOT_FOUND,
  )
}

describe('CommentService.create', () => {
  beforeEach(() => {
    getTaskMock.mockReset()
    createCommentMock.mockReset()
    findWithAuthorByIdMock.mockReset()
    activityCreateMock.mockReset()
  })

  it('校验任务可达后写入评论并记录 comment_created 活动', async () => {
    getTaskMock.mockResolvedValue(task)
    createCommentMock.mockImplementation(
      async (record: { id: string; taskId: string; authorId: string; content: string }) => ({
        ...commentRow,
        ...record,
      }),
    )
    findWithAuthorByIdMock.mockImplementation(async (id: string) => ({
      ...commentWithAuthor,
      id,
    }))

    const dto = await service.create('u1', 't1', { content: '你好' })

    expect(getTaskMock).toHaveBeenCalledWith('u1', 't1')
    expect(createCommentMock).toHaveBeenCalledWith({
      id: expect.any(String),
      taskId: 't1',
      authorId: 'u1',
      content: '你好',
    })
    const record = createCommentMock.mock.calls[0]?.[0] as { id: string }
    expect(record.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(findWithAuthorByIdMock).toHaveBeenCalledWith(record.id)
    expect(dto).toEqual({
      id: record.id,
      taskId: 't1',
      authorId: 'u1',
      authorName: 'User 1',
      content: '你好',
      createdAt: '2026-12-19T11:00:00.000Z',
      updatedAt: '2026-12-19T11:00:00.000Z',
    })
    expect(activityCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'p1',
        taskId: 't1',
        actorId: 'u1',
        type: 'comment_created',
        data: { taskId: 't1', title: '任务', commentId: record.id },
      }),
    )
    const activityRecord = activityCreateMock.mock.calls[0]?.[0] as { id: string }
    expect(activityRecord.id).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('任务不可访问时抛出 404 且不写评论与活动', async () => {
    getTaskMock.mockRejectedValue(taskNotFound())

    await expect(service.create('u2', 't1', { content: '你好' })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(createCommentMock).not.toHaveBeenCalled()
    expect(findWithAuthorByIdMock).not.toHaveBeenCalled()
    expect(activityCreateMock).not.toHaveBeenCalled()
  })
})

describe('CommentService.list', () => {
  beforeEach(() => {
    getTaskMock.mockReset()
    listByTaskMock.mockReset()
  })

  it('校验任务可达后返回分页评论 DTO', async () => {
    getTaskMock.mockResolvedValue(task)
    listByTaskMock.mockResolvedValue({ items: [commentWithAuthor], total: 1 })
    const query = { page: 1, pageSize: 20 }

    const result = await service.list('u1', 't1', query)

    expect(getTaskMock).toHaveBeenCalledWith('u1', 't1')
    expect(listByTaskMock).toHaveBeenCalledWith('t1', query)
    expect(result).toEqual({
      items: [
        {
          id: 'c1',
          taskId: 't1',
          authorId: 'u1',
          authorName: 'User 1',
          content: '你好',
          createdAt: '2026-12-19T11:00:00.000Z',
          updatedAt: '2026-12-19T11:00:00.000Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    })
  })

  it('任务不可访问时抛出 404 且不查询评论', async () => {
    getTaskMock.mockRejectedValue(taskNotFound())

    await expect(service.list('u2', 't1', { page: 1, pageSize: 20 })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(listByTaskMock).not.toHaveBeenCalled()
  })
})
