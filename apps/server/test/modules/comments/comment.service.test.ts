import { HttpStatus } from '@nestjs/common'
import type { DbTransaction } from '@repo/db'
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
import type { DatabaseTransactionService } from '../../../src/modules/database/database-transaction.service.js'
import type { NotificationEnqueuer } from '../../../src/modules/notifications/queue/notification-enqueuer.js'
import type { TaskService } from '../../../src/modules/tasks/task.service.js'

const {
  getTaskMock,
  createCommentMock,
  findWithAuthorByIdMock,
  listByTaskMock,
  activityCreateMock,
  enqueueMock,
} = vi.hoisted(() => ({
  getTaskMock: vi.fn(),
  createCommentMock: vi.fn(),
  findWithAuthorByIdMock: vi.fn(),
  listByTaskMock: vi.fn(),
  activityCreateMock: vi.fn(),
  enqueueMock: vi.fn(),
}))

const taskService = { get: getTaskMock } as unknown as TaskService
const repository = {
  create: createCommentMock,
  findWithAuthorById: findWithAuthorByIdMock,
  listByTask: listByTaskMock,
} as unknown as CommentRepository
const activityRepository = { create: activityCreateMock } as unknown as ActivityRepository
const notificationEnqueuer = { enqueue: enqueueMock } as unknown as NotificationEnqueuer
const tx = { id: 'tx' } as unknown as DbTransaction
const transactions = {
  run: vi.fn(async (fn: (t: DbTransaction) => Promise<unknown>) => fn(tx)),
} as unknown as DatabaseTransactionService
const service = new CommentService(
  taskService,
  repository,
  activityRepository,
  transactions,
  notificationEnqueuer,
)

beforeEach(() => {
  vi.mocked(transactions.run).mockReset()
  vi.mocked(transactions.run).mockImplementation(async (fn) => fn(tx))
})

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
    enqueueMock.mockReset()
    enqueueMock.mockResolvedValue(true)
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
    expect(createCommentMock).toHaveBeenCalledWith(
      {
        id: expect.any(String),
        taskId: 't1',
        authorId: 'u1',
        content: '你好',
      },
      tx,
    )
    const record = createCommentMock.mock.calls[0]?.[0] as { id: string }
    expect(record.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(findWithAuthorByIdMock).toHaveBeenCalledWith(record.id, tx)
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
      tx,
    )
    const activityRecord = activityCreateMock.mock.calls[0]?.[0] as { id: string }
    expect(activityRecord.id).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('活动写入失败时评论事务回滚且不通知入队', async () => {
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
      authorId: 'u3',
    }))
    activityCreateMock.mockRejectedValueOnce(new Error('activity insert failed'))

    await expect(service.create('u3', 't1', { content: '回滚评论' })).rejects.toThrow(
      'activity insert failed',
    )
    expect(enqueueMock).not.toHaveBeenCalled()
  })

  it('通知入队在事务完成后执行', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    getTaskMock.mockResolvedValue({ ...task, userId: 'u1', assigneeId: 'u2' })
    createCommentMock.mockImplementation(
      async (record: { id: string; taskId: string; authorId: string; content: string }) => ({
        ...commentRow,
        ...record,
      }),
    )
    findWithAuthorByIdMock.mockImplementation(async (id: string) => ({
      ...commentWithAuthor,
      id,
      authorId: 'u3',
    }))
    vi.mocked(transactions.run).mockImplementationOnce(async (fn) => {
      const result = await fn(tx)
      await gate
      return result
    })

    const promise = service.create('u3', 't1', { content: '延迟提交' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(enqueueMock).not.toHaveBeenCalled()

    release()
    await expect(promise).resolves.toMatchObject({ taskId: 't1' })
    expect(enqueueMock).toHaveBeenCalledTimes(2)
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

describe('CommentService 通知触发', () => {
  beforeEach(() => {
    getTaskMock.mockReset()
    createCommentMock.mockReset()
    findWithAuthorByIdMock.mockReset()
    activityCreateMock.mockReset()
    enqueueMock.mockReset()
    enqueueMock.mockResolvedValue(true)
    createCommentMock.mockImplementation(
      async (record: { id: string; taskId: string; authorId: string; content: string }) => ({
        ...commentRow,
        ...record,
      }),
    )
    findWithAuthorByIdMock.mockImplementation(async (id: string) => ({
      ...commentWithAuthor,
      id,
      authorId: 'u3',
    }))
  })

  it('评论成功后向任务归属人与负责人各入队一条 task_commented，且排除作者', async () => {
    getTaskMock.mockResolvedValue({ ...task, userId: 'u1', assigneeId: 'u2' })

    await service.create('u3', 't1', { content: '进展如何' })

    const commentRecord = createCommentMock.mock.calls[0]?.[0] as { id: string } | undefined
    const commentId = commentRecord?.id ?? ''
    expect(enqueueMock).toHaveBeenCalledTimes(2)
    expect(enqueueMock).toHaveBeenCalledWith({
      recipientId: 'u1',
      type: 'task_commented',
      taskId: 't1',
      dedupeKey: `task_commented:${commentId}`,
      data: { taskId: 't1', title: '任务', commentId, actorId: 'u3' },
    })
    expect(enqueueMock).toHaveBeenCalledWith({
      recipientId: 'u2',
      type: 'task_commented',
      taskId: 't1',
      dedupeKey: `task_commented:${commentId}`,
      data: { taskId: 't1', title: '任务', commentId, actorId: 'u3' },
    })
  })

  it('归属人即评论作者且无负责人时不入队', async () => {
    getTaskMock.mockResolvedValue({ ...task, userId: 'u1', assigneeId: null })

    await service.create('u1', 't1', { content: '自评' })

    expect(enqueueMock).not.toHaveBeenCalled()
  })

  it('归属人与负责人相同且非作者时只入队一条', async () => {
    getTaskMock.mockResolvedValue({ ...task, userId: 'u1', assigneeId: 'u1' })

    await service.create('u3', 't1', { content: '提醒' })

    expect(enqueueMock).toHaveBeenCalledTimes(1)
    expect(enqueueMock).toHaveBeenCalledWith(expect.objectContaining({ recipientId: 'u1' }))
  })

  it('入队返回 false 时 create 仍正常返回评论 DTO', async () => {
    getTaskMock.mockResolvedValue({ ...task, userId: 'u1', assigneeId: 'u2' })
    enqueueMock.mockResolvedValue(false)

    await expect(service.create('u3', 't1', { content: '你好' })).resolves.toMatchObject({
      taskId: 't1',
      authorId: 'u3',
      content: '你好',
    })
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
