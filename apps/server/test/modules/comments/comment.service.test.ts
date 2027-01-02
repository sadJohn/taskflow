import { HttpStatus } from '@nestjs/common'
import type { DbTransaction } from '@repo/db'
import {
  commentListQuerySchema,
  ErrorCode,
  encodeCursor,
  MessageKey,
  type TaskDto,
} from '@repo/shared'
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
import type { NotificationOutboxService } from '../../../src/modules/notifications/outbox/notification-outbox.service.js'
import type { TaskService } from '../../../src/modules/tasks/task.service.js'
import { storageStub } from '../../helpers/storage-stub.js'

const {
  getTaskMock,
  createCommentMock,
  findWithAuthorByIdMock,
  listByTaskMock,
  activityCreateMock,
  stageMock,
  publishMock,
} = vi.hoisted(() => ({
  getTaskMock: vi.fn(),
  createCommentMock: vi.fn(),
  findWithAuthorByIdMock: vi.fn(),
  listByTaskMock: vi.fn(),
  activityCreateMock: vi.fn(),
  stageMock: vi.fn(),
  publishMock: vi.fn(),
}))

const taskService = { get: getTaskMock } as unknown as TaskService
const repository = {
  create: createCommentMock,
  findWithAuthorById: findWithAuthorByIdMock,
  listByTask: listByTaskMock,
} as unknown as CommentRepository
const activityRepository = { create: activityCreateMock } as unknown as ActivityRepository
const outbox = { stage: stageMock, publish: publishMock } as unknown as NotificationOutboxService
const tx = { id: 'tx' } as unknown as DbTransaction
const transactions = {
  run: vi.fn(async (fn: (t: DbTransaction) => Promise<unknown>) => fn(tx)),
} as unknown as DatabaseTransactionService
const service = new CommentService(
  taskService,
  repository,
  activityRepository,
  transactions,
  outbox,
  storageStub,
)

let outboxSeq = 0

beforeEach(() => {
  vi.mocked(transactions.run).mockReset()
  vi.mocked(transactions.run).mockImplementation(async (fn) => fn(tx))
  stageMock.mockReset()
  publishMock.mockReset()
  outboxSeq = 0
  stageMock.mockImplementation(async () => `outbox-${++outboxSeq}`)
  publishMock.mockResolvedValue(undefined)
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
  completedAt: null,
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
  authorImage: null,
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
      async (record: { taskId: string; authorId: string; content: string }) => ({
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
        taskId: 't1',
        authorId: 'u1',
        content: '你好',
      },
      tx,
    )
    expect(createCommentMock.mock.calls[0]?.[0]).not.toHaveProperty('id')
    expect(findWithAuthorByIdMock).toHaveBeenCalledWith('c1', tx)
    expect(dto).toEqual({
      id: 'c1',
      taskId: 't1',
      authorId: 'u1',
      authorName: 'User 1',
      authorImageUrl: null,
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
        data: { taskId: 't1', title: '任务', commentId: 'c1' },
      }),
      tx,
    )
    expect(activityCreateMock.mock.calls[0]?.[0]).not.toHaveProperty('id')
  })

  it('活动写入失败时评论事务回滚且不暂存、发布通知', async () => {
    getTaskMock.mockResolvedValue(task)
    createCommentMock.mockImplementation(
      async (record: { taskId: string; authorId: string; content: string }) => ({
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
    expect(stageMock).not.toHaveBeenCalled()
    expect(publishMock).not.toHaveBeenCalled()
  })

  it('通知在事务内暂存、事务完成后才发布', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    getTaskMock.mockResolvedValue({ ...task, userId: 'u1', assigneeId: 'u2' })
    createCommentMock.mockImplementation(
      async (record: { taskId: string; authorId: string; content: string }) => ({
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
    expect(stageMock).toHaveBeenCalledTimes(2)
    expect(publishMock).not.toHaveBeenCalled()

    release()
    await expect(promise).resolves.toMatchObject({ taskId: 't1' })
    expect(publishMock).toHaveBeenCalledWith(['outbox-1', 'outbox-2'])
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
    expect(stageMock).not.toHaveBeenCalled()
    expect(publishMock).not.toHaveBeenCalled()
  })
})

describe('CommentService 通知触发', () => {
  beforeEach(() => {
    getTaskMock.mockReset()
    createCommentMock.mockReset()
    findWithAuthorByIdMock.mockReset()
    activityCreateMock.mockReset()
    createCommentMock.mockImplementation(
      async (record: { taskId: string; authorId: string; content: string }) => ({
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

  it('评论成功后向任务归属人与负责人各暂存一条 task_commented，且排除作者', async () => {
    getTaskMock.mockResolvedValue({ ...task, userId: 'u1', assigneeId: 'u2' })

    await service.create('u3', 't1', { content: '进展如何' })

    const commentId = commentRow.id
    expect(stageMock).toHaveBeenCalledTimes(2)
    expect(stageMock).toHaveBeenCalledWith(tx, {
      recipientId: 'u1',
      type: 'task_commented',
      taskId: 't1',
      dedupeKey: `task_commented:${commentId}`,
      data: { taskId: 't1', title: '任务', commentId, actorId: 'u3' },
    })
    expect(stageMock).toHaveBeenCalledWith(tx, {
      recipientId: 'u2',
      type: 'task_commented',
      taskId: 't1',
      dedupeKey: `task_commented:${commentId}`,
      data: { taskId: 't1', title: '任务', commentId, actorId: 'u3' },
    })
    expect(publishMock).toHaveBeenCalledWith(['outbox-1', 'outbox-2'])
  })

  it('归属人即评论作者且无负责人时不暂存通知，提交后以空列表发布', async () => {
    getTaskMock.mockResolvedValue({ ...task, userId: 'u1', assigneeId: null })

    await service.create('u1', 't1', { content: '自评' })

    expect(stageMock).not.toHaveBeenCalled()
    expect(publishMock).toHaveBeenCalledWith([])
  })

  it('归属人与负责人相同且非作者时只暂存一条', async () => {
    getTaskMock.mockResolvedValue({ ...task, userId: 'u1', assigneeId: 'u1' })

    await service.create('u3', 't1', { content: '提醒' })

    expect(stageMock).toHaveBeenCalledTimes(1)
    expect(stageMock).toHaveBeenCalledWith(tx, expect.objectContaining({ recipientId: 'u1' }))
    expect(publishMock).toHaveBeenCalledWith(['outbox-1'])
  })

  it('任务创建者已注销（userId 为 null）时只通知负责人，不向 null 暂存', async () => {
    getTaskMock.mockResolvedValue({ ...task, userId: null, assigneeId: 'u2' })

    await service.create('u3', 't1', { content: '进展如何' })

    expect(stageMock).toHaveBeenCalledTimes(1)
    expect(stageMock).toHaveBeenCalledWith(tx, expect.objectContaining({ recipientId: 'u2' }))
    expect(stageMock.mock.calls.every(([_, payload]) => payload.recipientId !== null)).toBe(true)
    expect(publishMock).toHaveBeenCalledWith(['outbox-1'])
  })

  it('任务创建者与负责人都为空时不暂存通知，提交后以空列表发布', async () => {
    getTaskMock.mockResolvedValue({ ...task, userId: null, assigneeId: null })

    await service.create('u3', 't1', { content: '无人认领' })

    expect(stageMock).not.toHaveBeenCalled()
    expect(publishMock).toHaveBeenCalledWith([])
  })

  it('Outbox 暂存抛错时 create 抛出异常且不发布', async () => {
    getTaskMock.mockResolvedValue({ ...task, userId: 'u1', assigneeId: 'u2' })
    stageMock.mockRejectedValueOnce(new Error('outbox down'))

    await expect(service.create('u3', 't1', { content: '你好' })).rejects.toThrow('outbox down')
    expect(publishMock).not.toHaveBeenCalled()
  })
})

describe('CommentService.list', () => {
  beforeEach(() => {
    getTaskMock.mockReset()
    listByTaskMock.mockReset()
  })

  it('校验任务可达后返回游标分页评论 DTO', async () => {
    getTaskMock.mockResolvedValue(task)
    listByTaskMock.mockResolvedValue({
      items: [{ ...commentWithAuthor, authorImage: 'avatars/u1/d.webp' }],
      hasMore: true,
    })
    const query = commentListQuerySchema.parse({ pageSize: 20 })

    const result = await service.list('u1', 't1', query)

    expect(getTaskMock).toHaveBeenCalledWith('u1', 't1')
    expect(listByTaskMock).toHaveBeenCalledWith('t1', { cursor: null, limit: 20 })
    expect(result).toEqual({
      items: [
        {
          id: 'c1',
          taskId: 't1',
          authorId: 'u1',
          authorName: 'User 1',
          authorImageUrl: 'http://media.test/avatars/u1/d.webp',
          content: '你好',
          createdAt: '2026-12-19T11:00:00.000Z',
          updatedAt: '2026-12-19T11:00:00.000Z',
        },
      ],
      nextCursor: encodeCursor({ createdAt: '2026-12-19T11:00:00.000Z', id: 'c1' }),
    })
  })

  it('没有更多评论时 nextCursor 为 null', async () => {
    getTaskMock.mockResolvedValue(task)
    listByTaskMock.mockResolvedValue({ items: [commentWithAuthor], hasMore: false })

    await expect(service.list('u1', 't1', { pageSize: 20 })).resolves.toEqual({
      items: [
        {
          id: 'c1',
          taskId: 't1',
          authorId: 'u1',
          authorName: 'User 1',
          authorImageUrl: null,
          content: '你好',
          createdAt: '2026-12-19T11:00:00.000Z',
          updatedAt: '2026-12-19T11:00:00.000Z',
        },
      ],
      nextCursor: null,
    })
  })

  it('作者注销后评论保留，authorId / authorName / authorImageUrl 均为 null', async () => {
    getTaskMock.mockResolvedValue(task)
    listByTaskMock.mockResolvedValue({
      items: [{ ...commentWithAuthor, authorId: null, authorName: null }],
      hasMore: false,
    })

    const result = await service.list('u1', 't1', { pageSize: 20 })

    expect(result.items[0]).toMatchObject({
      id: 'c1',
      authorId: null,
      authorName: null,
      authorImageUrl: null,
      content: '你好',
    })
  })

  it('携带游标时把解码后的 (createdAt, id) 传给仓储', async () => {
    getTaskMock.mockResolvedValue(task)
    listByTaskMock.mockResolvedValue({ items: [], hasMore: false })
    const cursor = encodeCursor({ createdAt: '2026-12-19T11:00:00.000Z', id: 'c1' })

    await service.list('u1', 't1', { cursor, pageSize: 10 })

    expect(listByTaskMock).toHaveBeenCalledWith('t1', {
      cursor: { createdAt: new Date('2026-12-19T11:00:00.000Z'), id: 'c1' },
      limit: 10,
    })
  })

  it('非法游标抛出校验错误且不查询评论', async () => {
    getTaskMock.mockResolvedValue(task)

    await expect(
      service.list('u1', 't1', { cursor: 'not-a-cursor', pageSize: 20 }),
    ).rejects.toMatchObject({
      code: ErrorCode.ValidationError,
      messageKey: MessageKey.ValidationError,
      status: HttpStatus.BAD_REQUEST,
    })
    expect(listByTaskMock).not.toHaveBeenCalled()
  })

  it('任务不可访问时抛出 404 且不查询评论', async () => {
    getTaskMock.mockRejectedValue(taskNotFound())

    await expect(service.list('u2', 't1', { pageSize: 20 })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(listByTaskMock).not.toHaveBeenCalled()
  })
})
