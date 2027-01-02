import { HttpStatus } from '@nestjs/common'
import type { DbTransaction } from '@repo/db'
import {
  type CreateTaskInput,
  ErrorCode,
  MessageKey,
  type TaskDto,
  type TaskListQuery,
  type TaskStatus,
  type UpdateTaskInput,
} from '@repo/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ActivityRepository,
  ActivityWithActorRow,
} from '../../../src/modules/activities/activity.repository.js'
import type { DashboardCacheService } from '../../../src/modules/cache/dashboard-cache.service.js'
import type { TaskCacheService } from '../../../src/modules/cache/task-cache.service.js'
import type { DatabaseTransactionService } from '../../../src/modules/database/database-transaction.service.js'
import type { IdempotencyService } from '../../../src/modules/idempotency/idempotency.service.js'
import type { NotificationOutboxService } from '../../../src/modules/notifications/outbox/notification-outbox.service.js'
import type { ProjectService } from '../../../src/modules/projects/project.service.js'
import type { StorageService } from '../../../src/modules/storage/storage.service.js'
import type {
  CreateTaskRecord,
  TaskRepository,
  TaskRow,
  UpdateTaskRecord,
} from '../../../src/modules/tasks/task.repository.js'
import { TaskService } from '../../../src/modules/tasks/task.service.js'
import type { TaskAttachmentRepository } from '../../../src/modules/tasks/task-attachment.repository.js'

const {
  createMock,
  listVisibleToUserMock,
  findAccessibleByIdMock,
  findAccessibleByIdForUpdateMock,
  updateAccessibleMock,
  deleteAccessibleMock,
  assertMemberMock,
  isMemberMock,
  listMemberIdsMock,
  activityCreateMock,
  listByTaskMock,
  readDetailMock,
  readListMock,
  invalidateUsersMock,
  dashboardInvalidateUsersMock,
  stageMock,
  publishMock,
  listObjectKeysByTaskMock,
  deleteTaskAttachmentObjectMock,
} = vi.hoisted(() => ({
  createMock: vi.fn(),
  listVisibleToUserMock: vi.fn(),
  findAccessibleByIdMock: vi.fn(),
  findAccessibleByIdForUpdateMock: vi.fn(),
  updateAccessibleMock: vi.fn(),
  deleteAccessibleMock: vi.fn(),
  assertMemberMock: vi.fn(),
  isMemberMock: vi.fn(),
  listMemberIdsMock: vi.fn(),
  activityCreateMock: vi.fn(),
  listByTaskMock: vi.fn(),
  readDetailMock: vi.fn(),
  readListMock: vi.fn(),
  invalidateUsersMock: vi.fn(),
  dashboardInvalidateUsersMock: vi.fn(),
  stageMock: vi.fn(),
  publishMock: vi.fn(),
  listObjectKeysByTaskMock: vi.fn(),
  deleteTaskAttachmentObjectMock: vi.fn(),
}))
const repository = {
  create: createMock,
  listVisibleToUser: listVisibleToUserMock,
  findAccessibleById: findAccessibleByIdMock,
  findAccessibleByIdForUpdate: findAccessibleByIdForUpdateMock,
  updateAccessible: updateAccessibleMock,
  deleteAccessible: deleteAccessibleMock,
} as unknown as TaskRepository
const projectService = {
  assertMember: assertMemberMock,
  isMember: isMemberMock,
  listMemberIds: listMemberIdsMock,
} as unknown as ProjectService
const activityRepository = {
  create: activityCreateMock,
  listByTask: listByTaskMock,
} as unknown as ActivityRepository
const taskCache = {
  readDetail: readDetailMock,
  readList: readListMock,
  invalidateUsers: invalidateUsersMock,
} as unknown as TaskCacheService
const dashboardCache = {
  invalidateUsers: dashboardInvalidateUsersMock,
} as unknown as DashboardCacheService
const idempotency = {} as unknown as IdempotencyService
const outbox = { stage: stageMock, publish: publishMock } as unknown as NotificationOutboxService
const attachmentRepository = {
  listObjectKeysByTask: listObjectKeysByTaskMock,
} as unknown as TaskAttachmentRepository
const storage = {
  deleteTaskAttachmentObject: deleteTaskAttachmentObjectMock,
} as unknown as StorageService
const tx = { id: 'tx' } as unknown as DbTransaction
const transactions = {
  run: vi.fn(async (fn: (t: DbTransaction) => Promise<unknown>) => fn(tx)),
} as unknown as DatabaseTransactionService
const service = new TaskService(
  repository,
  projectService,
  activityRepository,
  taskCache,
  dashboardCache,
  transactions,
  idempotency,
  outbox,
  attachmentRepository,
  storage,
)

beforeEach(() => {
  readDetailMock.mockReset()
  readListMock.mockReset()
  invalidateUsersMock.mockReset()
  dashboardInvalidateUsersMock.mockReset()
  listMemberIdsMock.mockReset()
  stageMock.mockReset()
  publishMock.mockReset()
  stageMock.mockResolvedValue('outbox-1')
  publishMock.mockResolvedValue(undefined)
  listObjectKeysByTaskMock.mockReset()
  listObjectKeysByTaskMock.mockResolvedValue([])
  deleteTaskAttachmentObjectMock.mockReset()
  deleteTaskAttachmentObjectMock.mockResolvedValue(true)
  vi.mocked(transactions.run).mockReset()
  vi.mocked(transactions.run).mockImplementation(async (fn) => fn(tx))
  readListMock.mockImplementation(async (_userId, _query, loader) => loader())
  readDetailMock.mockImplementation(async (_userId, _taskId, loader) => loader())
  invalidateUsersMock.mockResolvedValue(undefined)
  dashboardInvalidateUsersMock.mockResolvedValue(undefined)
  listMemberIdsMock.mockResolvedValue([])
})

const baseRow: TaskRow = {
  id: 't1',
  userId: 'u1',
  projectId: null,
  assigneeId: null,
  title: '写计划',
  description: null,
  status: 'todo',
  priority: 'high',
  dueAt: null,
  createdAt: new Date('2026-12-19T10:00:00.000Z'),
  updatedAt: new Date('2026-12-19T10:00:00.000Z'),
  completedAt: null,
}

describe('TaskService.create', () => {
  beforeEach(() => {
    createMock.mockReset()
    assertMemberMock.mockReset()
    isMemberMock.mockReset()
    activityCreateMock.mockReset()
  })

  it('把认证用户与转换后的字段传给仓储，并返回 ISO 字符串 DTO', async () => {
    createMock.mockImplementation(async (record: CreateTaskRecord) => ({
      ...baseRow,
      ...record,
    }))
    const input: CreateTaskInput = {
      title: '写计划',
      description: '说明',
      status: 'todo',
      priority: 'high',
      dueAt: '2026-12-19T20:00:00+08:00',
    }

    const dto: TaskDto = await service.create('u1', input)

    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        projectId: null,
        assigneeId: null,
        title: '写计划',
        description: '说明',
        status: 'todo',
        priority: 'high',
        dueAt: new Date('2026-12-19T12:00:00.000Z'),
      }),
      tx,
    )
    expect(createMock.mock.calls[0]?.[0]).not.toHaveProperty('id')
    expect(dto).toMatchObject({
      id: 't1',
      projectId: null,
      assigneeId: null,
      dueAt: '2026-12-19T12:00:00.000Z',
      createdAt: '2026-12-19T10:00:00.000Z',
      updatedAt: '2026-12-19T10:00:00.000Z',
      completedAt: null,
    })
    expect(assertMemberMock).not.toHaveBeenCalled()
    expect(activityCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: null,
        taskId: 't1',
        actorId: 'u1',
        type: 'task_created',
        data: { taskId: 't1', title: '写计划' },
      }),
      tx,
    )
    expect(activityCreateMock.mock.calls[0]?.[0]).not.toHaveProperty('id')
  })

  it('直接以已完成状态创建时记录 completedAt 并在 DTO 中返回', async () => {
    createMock.mockImplementation(async (record: CreateTaskRecord) => ({
      ...baseRow,
      ...record,
    }))
    const input: CreateTaskInput = {
      title: '已完成任务',
      status: 'completed',
      priority: 'medium',
    }

    const dto = await service.create('u1', input)

    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ completedAt: expect.any(Date) }),
      tx,
    )
    expect(dto.completedAt).not.toBeNull()
  })

  it('省略可空字段时传 null，DTO 可空字段返回 null', async () => {
    createMock.mockResolvedValue(baseRow)
    const input: CreateTaskInput = {
      title: '写计划',
      status: 'todo',
      priority: 'high',
    }

    const dto = await service.create('u1', input)

    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        description: null,
        dueAt: null,
        projectId: null,
        assigneeId: null,
      }),
      tx,
    )
    expect(dto).toMatchObject({
      description: null,
      dueAt: null,
      projectId: null,
      assigneeId: null,
    })
  })

  it('创建项目任务前校验成员身份，并把 projectId 写入记录', async () => {
    assertMemberMock.mockResolvedValue('member')
    createMock.mockImplementation(async (record: CreateTaskRecord) => ({
      ...baseRow,
      ...record,
    }))
    const input: CreateTaskInput = {
      title: '项目任务',
      status: 'todo',
      priority: 'medium',
      projectId: 'p1',
    }

    const dto = await service.create('u1', input)

    expect(assertMemberMock).toHaveBeenCalledWith('p1', 'u1', tx)
    expect(createMock).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'p1' }), tx)
    expect(dto.projectId).toBe('p1')
    expect(activityCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'p1',
        taskId: dto.id,
        actorId: 'u1',
        type: 'task_created',
        data: { taskId: dto.id, title: '项目任务' },
      }),
      tx,
    )
  })

  it('非项目成员创建项目任务时抛出项目 404 且不写入任务', async () => {
    assertMemberMock.mockRejectedValue(new Error('project not found'))

    await expect(
      service.create('u1', {
        title: '项目任务',
        status: 'todo',
        priority: 'medium',
        projectId: 'p1',
      }),
    ).rejects.toThrow('project not found')
    expect(createMock).not.toHaveBeenCalled()
  })

  it('个人任务带 assigneeId 返回 400 assignee_requires_project 且不写库', async () => {
    await expect(
      service.create('u1', {
        title: '个人任务',
        status: 'todo',
        priority: 'medium',
        assigneeId: 'u2',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.InvalidTaskAssignee,
      messageKey: MessageKey.TaskAssigneeRequiresProject,
      status: HttpStatus.BAD_REQUEST,
    })
    expect(isMemberMock).not.toHaveBeenCalled()
    expect(createMock).not.toHaveBeenCalled()
  })

  it('项目任务分配成员写入 assigneeId，非项目成员返回 400 assignee_not_member', async () => {
    assertMemberMock.mockResolvedValue('owner')
    isMemberMock.mockResolvedValue(true)
    createMock.mockImplementation(async (record: CreateTaskRecord) => ({
      ...baseRow,
      ...record,
    }))

    const dto = await service.create('u1', {
      title: '项目任务',
      status: 'todo',
      priority: 'medium',
      projectId: 'p1',
      assigneeId: 'u2',
    })

    expect(isMemberMock).toHaveBeenCalledWith('p1', 'u2', tx)
    expect(createMock).toHaveBeenCalledWith(expect.objectContaining({ assigneeId: 'u2' }), tx)
    expect(dto.assigneeId).toBe('u2')

    createMock.mockClear()
    isMemberMock.mockResolvedValue(false)
    await expect(
      service.create('u1', {
        title: '项目任务',
        status: 'todo',
        priority: 'medium',
        projectId: 'p1',
        assigneeId: 'u3',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.InvalidTaskAssignee,
      messageKey: MessageKey.TaskAssigneeNotMember,
      status: HttpStatus.BAD_REQUEST,
    })
    expect(createMock).not.toHaveBeenCalled()
  })
})

describe('TaskService.list', () => {
  beforeEach(() => {
    listVisibleToUserMock.mockReset()
    assertMemberMock.mockReset()
  })

  it('把 userId 与查询条件传给仓储并组装分页 DTO', async () => {
    listVisibleToUserMock.mockResolvedValue({
      items: [
        { ...baseRow, id: 't2', title: '任务二' },
        { ...baseRow, id: 't1', title: '任务一', dueAt: new Date('2026-12-20T00:00:00.000Z') },
      ],
      total: 3,
    })
    const query: TaskListQuery = {
      page: 2,
      pageSize: 2,
      status: 'todo',
      sortBy: 'createdAt',
      sortOrder: 'desc',
    }

    const result = await service.list('u1', query)

    expect(listVisibleToUserMock).toHaveBeenCalledWith('u1', query)
    expect(readListMock).toHaveBeenCalledWith('u1', query, expect.any(Function))
    expect(assertMemberMock).not.toHaveBeenCalled()
    expect(result).toEqual({
      items: [
        {
          id: 't2',
          userId: 'u1',
          projectId: null,
          assigneeId: null,
          title: '任务二',
          description: null,
          status: 'todo',
          priority: 'high',
          dueAt: null,
          createdAt: '2026-12-19T10:00:00.000Z',
          updatedAt: '2026-12-19T10:00:00.000Z',
          completedAt: null,
        },
        {
          id: 't1',
          userId: 'u1',
          projectId: null,
          assigneeId: null,
          title: '任务一',
          description: null,
          status: 'todo',
          priority: 'high',
          dueAt: '2026-12-20T00:00:00.000Z',
          createdAt: '2026-12-19T10:00:00.000Z',
          updatedAt: '2026-12-19T10:00:00.000Z',
          completedAt: null,
        },
      ],
      total: 3,
      page: 2,
      pageSize: 2,
    })
  })

  it('按项目筛选时先校验成员身份', async () => {
    assertMemberMock.mockResolvedValue('owner')
    listVisibleToUserMock.mockResolvedValue({ items: [], total: 0 })
    const query: TaskListQuery = {
      page: 1,
      pageSize: 20,
      projectId: 'p1',
      sortBy: 'createdAt',
      sortOrder: 'desc',
    }

    await service.list('u1', query)

    expect(assertMemberMock).toHaveBeenCalledWith('p1', 'u1')
    expect(listVisibleToUserMock).toHaveBeenCalledWith('u1', query)
  })

  it('非项目成员按项目筛选时抛出项目 404 且不查询任务', async () => {
    assertMemberMock.mockRejectedValue(new Error('project not found'))

    await expect(
      service.list('u1', {
        page: 1,
        pageSize: 20,
        projectId: 'p1',
        sortBy: 'createdAt',
        sortOrder: 'desc',
      }),
    ).rejects.toThrow('project not found')
    expect(listVisibleToUserMock).not.toHaveBeenCalled()
  })
})

describe('TaskService.get', () => {
  beforeEach(() => {
    findAccessibleByIdMock.mockReset()
  })

  it('查询可访问的任务返回完整 DTO（可空字段为 null）', async () => {
    findAccessibleByIdMock.mockResolvedValue({
      id: 't1',
      userId: 'u1',
      projectId: null,
      assigneeId: null,
      title: '任务',
      description: null,
      status: 'todo',
      priority: 'medium',
      dueAt: null,
      createdAt: new Date('2026-12-19T12:00:00.000Z'),
      updatedAt: new Date('2026-12-19T12:00:00.000Z'),
    })

    await expect(service.get('u1', 't1')).resolves.toMatchObject({
      id: 't1',
      projectId: null,
      description: null,
      dueAt: null,
      createdAt: '2026-12-19T12:00:00.000Z',
    })
    expect(findAccessibleByIdMock).toHaveBeenCalledWith('t1', 'u1')
  })

  it('任务不存在或无权访问时抛出 404 TaskNotFound', async () => {
    findAccessibleByIdMock.mockResolvedValue(null)

    await expect(service.get('u1', 'missing')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(findAccessibleByIdMock).toHaveBeenCalledWith('missing', 'u1')
  })

  it('创建者已注销（userId 为 null）的任务仍返回 DTO，userId 为 null', async () => {
    findAccessibleByIdMock.mockResolvedValue({ ...baseRow, projectId: 'p1', userId: null })

    await expect(service.get('u1', 't1')).resolves.toMatchObject({
      id: 't1',
      projectId: 'p1',
      userId: null,
    })
  })

  it('命中缓存时直接返回缓存 DTO 且不访问仓储', async () => {
    const cachedDto: TaskDto = {
      id: 't1',
      userId: 'u1',
      projectId: null,
      assigneeId: null,
      title: '缓存任务',
      description: null,
      status: 'todo',
      priority: 'medium',
      dueAt: null,
      createdAt: '2026-12-19T10:00:00.000Z',
      updatedAt: '2026-12-19T10:00:00.000Z',
      completedAt: null,
    }
    readDetailMock.mockResolvedValueOnce(cachedDto)

    await expect(service.get('u1', 't1')).resolves.toEqual(cachedDto)
    expect(readDetailMock).toHaveBeenCalledWith('u1', 't1', expect.any(Function))
    expect(findAccessibleByIdMock).not.toHaveBeenCalled()
  })

  it('缓存返回 null 时抛出 404 TaskNotFound', async () => {
    readDetailMock.mockResolvedValueOnce(null)

    await expect(service.get('u1', 'missing')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(findAccessibleByIdMock).not.toHaveBeenCalled()
  })
})

describe('TaskService.update', () => {
  beforeEach(() => {
    findAccessibleByIdForUpdateMock.mockReset()
    updateAccessibleMock.mockReset()
    assertMemberMock.mockReset()
    isMemberMock.mockReset()
    activityCreateMock.mockReset()
  })

  it('仅传入出现的字段，转换 dueAt 并返回更新后的 DTO', async () => {
    findAccessibleByIdForUpdateMock.mockResolvedValue(baseRow)
    updateAccessibleMock.mockImplementation(
      async (_id: string, _userId: string, patch: UpdateTaskRecord) => ({
        ...baseRow,
        ...patch,
        updatedAt: new Date('2026-12-19T11:30:00.000Z'),
      }),
    )
    const input: UpdateTaskInput = {
      description: null,
      dueAt: '2026-12-19T20:00:00+08:00',
    }

    const dto = await service.update('u1', 't1', input)

    expect(updateAccessibleMock).toHaveBeenCalledWith(
      't1',
      'u1',
      {
        description: null,
        dueAt: new Date('2026-12-19T12:00:00.000Z'),
      },
      tx,
    )
    expect(dto).toMatchObject({
      id: 't1',
      description: null,
      dueAt: '2026-12-19T12:00:00.000Z',
      updatedAt: '2026-12-19T11:30:00.000Z',
    })
  })

  it('未传的字段不会出现在 patch 中，且始终先锁定并查询当前可访问任务', async () => {
    findAccessibleByIdForUpdateMock.mockResolvedValue(baseRow)
    updateAccessibleMock.mockResolvedValue(baseRow)

    await service.update('u1', 't1', { title: '新标题' })

    expect(findAccessibleByIdForUpdateMock).toHaveBeenCalledWith('t1', 'u1', tx)
    expect(updateAccessibleMock).toHaveBeenCalledWith('t1', 'u1', { title: '新标题' }, tx)
  })

  it('任务不存在或无权访问时抛出 404 TaskNotFound', async () => {
    findAccessibleByIdForUpdateMock.mockResolvedValue(null)

    await expect(service.update('u2', 't1', { title: 'hack' })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(updateAccessibleMock).not.toHaveBeenCalled()
  })

  it('移动任务到另一项目时校验目标项目成员身份并写入新 projectId', async () => {
    findAccessibleByIdForUpdateMock.mockResolvedValue(baseRow)
    assertMemberMock.mockResolvedValue('member')
    updateAccessibleMock.mockImplementation(
      async (_id: string, _userId: string, patch: UpdateTaskRecord) => ({
        ...baseRow,
        ...patch,
      }),
    )

    const dto = await service.update('u1', 't1', { projectId: 'p2' })

    expect(assertMemberMock).toHaveBeenCalledWith('p2', 'u1', tx)
    expect(updateAccessibleMock).toHaveBeenCalledWith('t1', 'u1', { projectId: 'p2' }, tx)
    expect(dto.projectId).toBe('p2')
  })

  it('将任务移出项目（projectId 置 null）时不校验项目成员身份', async () => {
    findAccessibleByIdForUpdateMock.mockResolvedValue({ ...baseRow, projectId: 'p1' })
    updateAccessibleMock.mockImplementation(
      async (_id: string, _userId: string, patch: UpdateTaskRecord) => ({
        ...baseRow,
        ...patch,
      }),
    )

    const dto = await service.update('u1', 't1', { projectId: null })

    expect(assertMemberMock).not.toHaveBeenCalled()
    expect(updateAccessibleMock).toHaveBeenCalledWith('t1', 'u1', { projectId: null }, tx)
    expect(dto.projectId).toBeNull()
  })

  it('projectId 与当前值相同时不重复校验成员身份但仍写入 patch', async () => {
    findAccessibleByIdForUpdateMock.mockResolvedValue({ ...baseRow, projectId: 'p1' })
    updateAccessibleMock.mockImplementation(
      async (_id: string, _userId: string, patch: UpdateTaskRecord) => ({
        ...baseRow,
        ...patch,
      }),
    )

    await service.update('u1', 't1', { projectId: 'p1', title: '改名' })

    expect(assertMemberMock).not.toHaveBeenCalled()
    expect(updateAccessibleMock).toHaveBeenCalledWith(
      't1',
      'u1',
      {
        projectId: 'p1',
        title: '改名',
      },
      tx,
    )
  })

  const statusTransitions: Array<[TaskStatus, TaskStatus, Record<string, unknown>]> = [
    ['todo', 'in_progress', {}],
    ['todo', 'completed', { completedAt: expect.any(Date) }],
    ['in_progress', 'completed', { completedAt: expect.any(Date) }],
    ['completed', 'in_progress', { completedAt: null }],
  ]

  it.each(statusTransitions)(
    '允许状态流转 %s -> %s 并维护完成时间',
    async (from, to, extraPatch) => {
      findAccessibleByIdForUpdateMock.mockResolvedValue({ ...baseRow, status: from })
      updateAccessibleMock.mockImplementation(
        async (_id: string, _userId: string, patch: UpdateTaskRecord) => ({
          ...baseRow,
          ...patch,
        }),
      )

      const dto = await service.update('u1', 't1', { status: to })

      expect(findAccessibleByIdForUpdateMock).toHaveBeenCalledWith('t1', 'u1', tx)
      expect(updateAccessibleMock).toHaveBeenCalledWith(
        't1',
        'u1',
        { status: to, ...extraPatch },
        tx,
      )
      expect(dto.status).toBe(to)
    },
  )

  it('更新已完成任务的其它字段且状态不变时不会重写 completedAt', async () => {
    const completedAt = new Date('2026-12-18T08:00:00.000Z')
    findAccessibleByIdForUpdateMock.mockResolvedValue({
      ...baseRow,
      status: 'completed',
      completedAt,
    })
    updateAccessibleMock.mockImplementation(
      async (_id: string, _userId: string, patch: UpdateTaskRecord) => ({
        ...baseRow,
        status: 'completed',
        completedAt,
        ...patch,
      }),
    )

    const dto = await service.update('u1', 't1', { title: '改标题' })

    expect(updateAccessibleMock).toHaveBeenCalledWith('t1', 'u1', { title: '改标题' }, tx)
    expect(dto.completedAt).toBe('2026-12-18T08:00:00.000Z')
  })

  it.each([
    ['in_progress', 'todo'],
    ['completed', 'todo'],
  ] as const)('不允许状态流转 %s -> %s 时抛出 409 且不调用更新', async (from, to) => {
    findAccessibleByIdForUpdateMock.mockResolvedValue({ ...baseRow, status: from })

    await expect(service.update('u1', 't1', { status: to })).rejects.toMatchObject({
      code: ErrorCode.InvalidTaskStatusTransition,
      messageKey: MessageKey.InvalidTaskStatusTransition,
      params: { from, to },
      status: HttpStatus.CONFLICT,
    })
    expect(updateAccessibleMock).not.toHaveBeenCalled()
    expect(activityCreateMock).not.toHaveBeenCalled()
    expect(stageMock).not.toHaveBeenCalled()
    expect(publishMock).not.toHaveBeenCalled()
  })

  it('改状态时任务不存在或无权访问抛出 404 且不调用更新', async () => {
    findAccessibleByIdForUpdateMock.mockResolvedValue(null)

    await expect(service.update('u2', 't1', { status: 'in_progress' })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(updateAccessibleMock).not.toHaveBeenCalled()
  })

  it('项目任务改 assigneeId 时校验目标项目成员；取消分配不调用 isMember', async () => {
    const projectRow = { ...baseRow, projectId: 'p1', assigneeId: 'u2' }
    findAccessibleByIdForUpdateMock.mockResolvedValue(projectRow)
    updateAccessibleMock.mockImplementation(
      async (_id: string, _userId: string, patch: UpdateTaskRecord) => ({
        ...projectRow,
        ...patch,
      }),
    )
    isMemberMock.mockResolvedValue(true)

    const assigned = await service.update('u1', 't1', { assigneeId: 'u3' })
    expect(isMemberMock).toHaveBeenCalledWith('p1', 'u3', tx)
    expect(updateAccessibleMock).toHaveBeenCalledWith('t1', 'u1', { assigneeId: 'u3' }, tx)
    expect(assigned.assigneeId).toBe('u3')

    updateAccessibleMock.mockClear()
    isMemberMock.mockClear()
    const cleared = await service.update('u1', 't1', { assigneeId: null })
    expect(isMemberMock).not.toHaveBeenCalled()
    expect(updateAccessibleMock).toHaveBeenCalledWith('t1', 'u1', { assigneeId: null }, tx)
    expect(cleared.assigneeId).toBeNull()
  })

  it('负责人不再属于项目时返回 400 且不更新', async () => {
    findAccessibleByIdForUpdateMock.mockResolvedValue({ ...baseRow, projectId: 'p1' })
    isMemberMock.mockResolvedValue(false)

    await expect(service.update('u1', 't1', { assigneeId: 'u2' })).rejects.toMatchObject({
      code: ErrorCode.InvalidTaskAssignee,
      messageKey: MessageKey.TaskAssigneeNotMember,
      status: HttpStatus.BAD_REQUEST,
    })
    expect(updateAccessibleMock).not.toHaveBeenCalled()
    expect(activityCreateMock).not.toHaveBeenCalled()
    expect(stageMock).not.toHaveBeenCalled()
    expect(publishMock).not.toHaveBeenCalled()
  })

  it('仅改 projectId 时自动清空原负责人且不校验原负责人', async () => {
    findAccessibleByIdForUpdateMock.mockResolvedValue({
      ...baseRow,
      projectId: 'p1',
      assigneeId: 'u2',
    })
    assertMemberMock.mockResolvedValue('member')
    updateAccessibleMock.mockImplementation(
      async (_id: string, _userId: string, patch: UpdateTaskRecord) => ({
        ...baseRow,
        ...patch,
      }),
    )

    const dto = await service.update('u1', 't1', { projectId: 'p2' })

    expect(assertMemberMock).toHaveBeenCalledWith('p2', 'u1', tx)
    expect(isMemberMock).not.toHaveBeenCalled()
    expect(updateAccessibleMock).toHaveBeenCalledWith(
      't1',
      'u1',
      {
        projectId: 'p2',
        assigneeId: null,
      },
      tx,
    )
    expect(dto.assigneeId).toBeNull()
  })

  it('同时改 projectId 与显式 assigneeId 时按目标项目校验并写入', async () => {
    findAccessibleByIdForUpdateMock.mockResolvedValue({
      ...baseRow,
      projectId: 'p1',
      assigneeId: 'u2',
    })
    assertMemberMock.mockResolvedValue('member')
    isMemberMock.mockResolvedValue(true)
    updateAccessibleMock.mockImplementation(
      async (_id: string, _userId: string, patch: UpdateTaskRecord) => ({
        ...baseRow,
        ...patch,
      }),
    )

    const dto = await service.update('u1', 't1', { projectId: 'p2', assigneeId: 'u3' })

    expect(assertMemberMock).toHaveBeenCalledWith('p2', 'u1', tx)
    expect(isMemberMock).toHaveBeenCalledWith('p2', 'u3', tx)
    expect(updateAccessibleMock).toHaveBeenCalledWith(
      't1',
      'u1',
      {
        projectId: 'p2',
        assigneeId: 'u3',
      },
      tx,
    )
    expect(dto.assigneeId).toBe('u3')
  })

  it('个人任务仅改 assigneeId 返回 400 assignee_requires_project', async () => {
    findAccessibleByIdForUpdateMock.mockResolvedValue(baseRow)

    await expect(service.update('u1', 't1', { assigneeId: 'u2' })).rejects.toMatchObject({
      code: ErrorCode.InvalidTaskAssignee,
      messageKey: MessageKey.TaskAssigneeRequiresProject,
      status: HttpStatus.BAD_REQUEST,
    })
    expect(isMemberMock).not.toHaveBeenCalled()
    expect(updateAccessibleMock).not.toHaveBeenCalled()
  })

  it('更新状态时写入 task_updated 活动并记录真实字段变更', async () => {
    findAccessibleByIdForUpdateMock.mockResolvedValue(baseRow)
    updateAccessibleMock.mockResolvedValue({ ...baseRow, status: 'in_progress' })

    await service.update('u1', 't1', { status: 'in_progress' })

    expect(activityCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: null,
        taskId: 't1',
        actorId: 'u1',
        type: 'task_updated',
        data: {
          taskId: 't1',
          title: baseRow.title,
          changes: [{ field: 'status', from: 'todo', to: 'in_progress' }],
        },
      }),
      tx,
    )
  })

  it('更新无实际变化时不写入活动', async () => {
    findAccessibleByIdForUpdateMock.mockResolvedValue(baseRow)
    updateAccessibleMock.mockResolvedValue(baseRow)

    await service.update('u1', 't1', { title: baseRow.title })

    expect(activityCreateMock).not.toHaveBeenCalled()
  })
})

describe('TaskService.remove', () => {
  beforeEach(() => {
    findAccessibleByIdMock.mockReset()
    deleteAccessibleMock.mockReset()
    activityCreateMock.mockReset()
  })

  it('删除可访问的任务成功并写入 task_deleted 活动', async () => {
    findAccessibleByIdMock.mockResolvedValue(baseRow)
    deleteAccessibleMock.mockResolvedValue(true)

    await expect(service.remove('u1', 't1')).resolves.toBeUndefined()
    expect(findAccessibleByIdMock).toHaveBeenCalledWith('t1', 'u1', tx)
    expect(deleteAccessibleMock).toHaveBeenCalledWith('t1', 'u1', tx)
    expect(activityCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: null,
        taskId: null,
        actorId: 'u1',
        type: 'task_deleted',
        data: { taskId: baseRow.id, title: baseRow.title },
      }),
      tx,
    )
  })

  it('任务不存在或无权访问时删除返回 404 且不写活动', async () => {
    findAccessibleByIdMock.mockResolvedValue(null)

    await expect(service.remove('u1', 't1')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(deleteAccessibleMock).not.toHaveBeenCalled()
    expect(activityCreateMock).not.toHaveBeenCalled()
  })

  it('删除未命中行时返回 404 且不写活动', async () => {
    findAccessibleByIdMock.mockResolvedValue(baseRow)
    deleteAccessibleMock.mockResolvedValue(false)

    await expect(service.remove('u1', 't1')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(activityCreateMock).not.toHaveBeenCalled()
  })

  it('删除任务后按对象 key 逐一尽力删除附件对象', async () => {
    findAccessibleByIdMock.mockResolvedValue(baseRow)
    deleteAccessibleMock.mockResolvedValue(true)
    listObjectKeysByTaskMock.mockResolvedValue([
      'task-attachments/t1/u1/a.pdf',
      'task-attachments/t1/u1/b.zip',
    ])
    // 第一个对象删除失败（返回 false）不影响继续清理后续对象
    deleteTaskAttachmentObjectMock.mockResolvedValueOnce(false).mockResolvedValueOnce(true)

    await expect(service.remove('u1', 't1')).resolves.toBeUndefined()
    expect(listObjectKeysByTaskMock).toHaveBeenCalledWith('t1', tx)
    expect(deleteTaskAttachmentObjectMock).toHaveBeenCalledTimes(2)
    expect(deleteTaskAttachmentObjectMock).toHaveBeenNthCalledWith(
      1,
      'task-attachments/t1/u1/a.pdf',
    )
    expect(deleteTaskAttachmentObjectMock).toHaveBeenNthCalledWith(
      2,
      'task-attachments/t1/u1/b.zip',
    )
  })
})

describe('TaskService.listActivities', () => {
  beforeEach(() => {
    findAccessibleByIdMock.mockReset()
    listByTaskMock.mockReset()
  })

  it('不可访问任务返回 404 且不查询活动', async () => {
    findAccessibleByIdMock.mockResolvedValue(null)

    await expect(service.listActivities('u2', 't1', { pageSize: 20 })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(listByTaskMock).not.toHaveBeenCalled()
  })

  it('可访问任务返回分页活动 DTO', async () => {
    findAccessibleByIdMock.mockResolvedValue({ ...baseRow, projectId: 'p1' })
    const activityRow: ActivityWithActorRow = {
      id: 'a1',
      projectId: 'p1',
      taskId: 't1',
      actorId: 'u1',
      actorName: 'User 1',
      type: 'task_updated',
      data: {
        taskId: 't1',
        title: '写计划',
        changes: [{ field: 'title', from: '旧标题', to: '新标题' }],
      },
      createdAt: new Date('2026-12-19T12:00:00.000Z'),
    }
    listByTaskMock.mockResolvedValue({ items: [activityRow], hasMore: false })
    const query = { pageSize: 20 }

    const result = await service.listActivities('u1', 't1', query)

    expect(findAccessibleByIdMock).toHaveBeenCalledWith('t1', 'u1')
    expect(listByTaskMock).toHaveBeenCalledWith('t1', { cursor: null, limit: 20 })
    expect(result).toEqual({
      items: [
        {
          id: 'a1',
          projectId: 'p1',
          taskId: 't1',
          actorId: 'u1',
          actorName: 'User 1',
          type: 'task_updated',
          data: activityRow.data,
          createdAt: '2026-12-19T12:00:00.000Z',
        },
      ],
      nextCursor: null,
    })
  })

  it('还有下一页时按最后一条活动生成游标，并透传解码后的游标', async () => {
    findAccessibleByIdMock.mockResolvedValue({ ...baseRow, projectId: 'p1' })
    const activityRow: ActivityWithActorRow = {
      id: 'a1',
      projectId: 'p1',
      taskId: 't1',
      actorId: 'u1',
      actorName: 'User 1',
      type: 'task_created',
      data: { taskId: 't1', title: '任务' },
      createdAt: new Date('2026-12-19T12:00:00.000Z'),
    }
    listByTaskMock.mockResolvedValue({ items: [activityRow], hasMore: true })

    const first = await service.listActivities('u1', 't1', { pageSize: 1 })
    expect(first.nextCursor).toEqual(expect.any(String))

    listByTaskMock.mockResolvedValue({ items: [activityRow], hasMore: false })
    const second = await service.listActivities('u1', 't1', {
      pageSize: 1,
      cursor: first.nextCursor ?? undefined,
    })
    expect(listByTaskMock).toHaveBeenLastCalledWith('t1', {
      cursor: { createdAt: new Date('2026-12-19T12:00:00.000Z'), id: 'a1' },
      limit: 1,
    })
    expect(second.nextCursor).toBeNull()
  })
})

describe('TaskService 通知触发', () => {
  beforeEach(() => {
    createMock.mockReset()
    findAccessibleByIdMock.mockReset()
    findAccessibleByIdForUpdateMock.mockReset()
    updateAccessibleMock.mockReset()
    assertMemberMock.mockReset()
    isMemberMock.mockReset()
    activityCreateMock.mockReset()
    stageMock.mockReset()
    publishMock.mockReset()
    stageMock.mockResolvedValue('outbox-1')
    publishMock.mockResolvedValue(undefined)
  })

  it('create 分配项目任务给他人时在事务内暂存 task_assigned 并在提交后发布', async () => {
    assertMemberMock.mockResolvedValue('owner')
    isMemberMock.mockResolvedValue(true)
    createMock.mockImplementation(async (record: CreateTaskRecord) => ({ ...baseRow, ...record }))

    const dto = await service.create('u1', {
      title: '写计划',
      status: 'todo',
      priority: 'high',
      projectId: 'p1',
      assigneeId: 'u2',
    })

    expect(stageMock).toHaveBeenCalledTimes(1)
    expect(stageMock).toHaveBeenCalledWith(tx, {
      recipientId: 'u2',
      type: 'task_assigned',
      taskId: dto.id,
      dedupeKey: `task_assigned:${dto.id}:${baseRow.updatedAt.toISOString()}`,
      data: { taskId: dto.id, title: '写计划', actorId: 'u1' },
    })
    expect(publishMock).toHaveBeenCalledWith(['outbox-1'])
  })

  it('create 未分配或负责人为创建者自身时不暂存通知，提交后以空列表发布', async () => {
    assertMemberMock.mockResolvedValue('owner')
    isMemberMock.mockResolvedValue(true)
    createMock.mockImplementation(async (record: CreateTaskRecord) => ({ ...baseRow, ...record }))

    await service.create('u1', {
      title: '自己任务',
      status: 'todo',
      priority: 'medium',
      projectId: 'p1',
      assigneeId: 'u1',
    })
    expect(stageMock).not.toHaveBeenCalled()
    expect(publishMock).toHaveBeenCalledWith([])

    publishMock.mockClear()
    await service.create('u1', {
      title: '未分配任务',
      status: 'todo',
      priority: 'medium',
      projectId: 'p1',
    })
    expect(stageMock).not.toHaveBeenCalled()
    expect(publishMock).toHaveBeenCalledWith([])
  })

  it('update 仅在新负责人非空、发生变化且非操作者时暂存并发布 task_assigned', async () => {
    const current = { ...baseRow, projectId: 'p1', assigneeId: null }
    findAccessibleByIdForUpdateMock.mockResolvedValue(current)
    isMemberMock.mockResolvedValue(true)
    updateAccessibleMock.mockImplementation(
      async (_id: string, _userId: string, patch: UpdateTaskRecord) => ({
        ...current,
        ...patch,
        updatedAt: new Date('2026-12-19T11:00:00.000Z'),
      }),
    )

    const dto = await service.update('u1', 't1', { assigneeId: 'u2' })
    expect(stageMock).toHaveBeenCalledTimes(1)
    expect(stageMock).toHaveBeenCalledWith(tx, {
      recipientId: 'u2',
      type: 'task_assigned',
      taskId: 't1',
      dedupeKey: `task_assigned:t1:${dto.updatedAt}`,
      data: { taskId: 't1', title: baseRow.title, actorId: 'u1' },
    })
    expect(publishMock).toHaveBeenCalledWith(['outbox-1'])

    stageMock.mockClear()
    publishMock.mockClear()
    findAccessibleByIdForUpdateMock.mockResolvedValue({ ...current, assigneeId: 'u2' })
    await service.update('u1', 't1', { assigneeId: 'u2' })
    expect(stageMock).not.toHaveBeenCalled()
    expect(publishMock).toHaveBeenCalledWith([])

    await service.update('u1', 't1', { assigneeId: null })
    expect(stageMock).not.toHaveBeenCalled()

    findAccessibleByIdForUpdateMock.mockResolvedValue(current)
    await service.update('u1', 't1', { assigneeId: 'u1' })
    expect(stageMock).not.toHaveBeenCalled()
  })
})

describe('TaskService 写路径缓存失效', () => {
  beforeEach(() => {
    createMock.mockReset()
    findAccessibleByIdMock.mockReset()
    findAccessibleByIdForUpdateMock.mockReset()
    updateAccessibleMock.mockReset()
    deleteAccessibleMock.mockReset()
    assertMemberMock.mockReset()
    isMemberMock.mockReset()
    activityCreateMock.mockReset()
  })

  it('create 为项目任务时递增操作者与全部项目成员版本', async () => {
    assertMemberMock.mockResolvedValue('owner')
    isMemberMock.mockResolvedValue(true)
    listMemberIdsMock.mockResolvedValue(['u1', 'u2'])
    createMock.mockImplementation(async (record: CreateTaskRecord) => ({ ...baseRow, ...record }))

    await service.create('u1', {
      title: 'x',
      projectId: 'p1',
      assigneeId: 'u2',
      status: 'todo',
      priority: 'medium',
    })

    expect(listMemberIdsMock).toHaveBeenCalledWith('p1')
    expect(invalidateUsersMock).toHaveBeenCalledTimes(1)
    const ids = invalidateUsersMock.mock.calls[0]?.[0] as string[]
    expect([...new Set(ids)].sort()).toEqual(['u1', 'u2'])
  })

  it('create 个人任务只递增操作者版本', async () => {
    createMock.mockResolvedValue(baseRow)

    await service.create('u1', {
      title: '个人任务',
      status: 'todo',
      priority: 'medium',
    })

    expect(listMemberIdsMock).not.toHaveBeenCalled()
    expect(invalidateUsersMock).toHaveBeenCalledWith(['u1'])
    // 任务变更需同步失效仪表盘短缓存
    expect(dashboardInvalidateUsersMock).toHaveBeenCalledWith(['u1'])
  })

  it('update 跨项目迁移时失效原项目与新项目全部成员', async () => {
    findAccessibleByIdForUpdateMock.mockResolvedValue({
      ...baseRow,
      projectId: 'p1',
      userId: 'u1',
    })
    assertMemberMock.mockResolvedValue('member')
    updateAccessibleMock.mockImplementation(
      async (_id: string, _userId: string, patch: UpdateTaskRecord) => ({
        ...baseRow,
        projectId: 'p2',
        ...patch,
      }),
    )
    listMemberIdsMock.mockImplementation(async (projectId: string) =>
      projectId === 'p1' ? ['u1', 'u2'] : ['u1', 'u3'],
    )

    await service.update('u1', 't1', { projectId: 'p2' })

    expect(listMemberIdsMock).toHaveBeenCalledWith('p1')
    expect(listMemberIdsMock).toHaveBeenCalledWith('p2')
    expect(invalidateUsersMock).toHaveBeenCalledTimes(1)
    const ids = invalidateUsersMock.mock.calls[0]?.[0] as string[]
    expect([...new Set(ids)].sort()).toEqual(['u1', 'u2', 'u3'])
  })

  it('remove 失效原项目全部成员', async () => {
    findAccessibleByIdMock.mockResolvedValue({ ...baseRow, projectId: 'p1', userId: 'u1' })
    deleteAccessibleMock.mockResolvedValue(true)
    listMemberIdsMock.mockResolvedValue(['u1', 'u2'])

    await service.remove('u1', 't1')

    expect(listMemberIdsMock).toHaveBeenCalledWith('p1')
    expect(invalidateUsersMock).toHaveBeenCalledTimes(1)
    const ids = invalidateUsersMock.mock.calls[0]?.[0] as string[]
    expect(new Set(ids)).toEqual(new Set(['u1', 'u2']))
  })

  it('创建者已注销（userId 为 null）时缓存失效列表过滤 null', async () => {
    const orphaned = { ...baseRow, projectId: 'p1', userId: null }
    findAccessibleByIdForUpdateMock.mockResolvedValue(orphaned)
    updateAccessibleMock.mockResolvedValue(orphaned)
    listMemberIdsMock.mockResolvedValue(['u1'])

    await service.update('u1', 't1', { title: '改名' })

    const updateIds = invalidateUsersMock.mock.calls[0]?.[0] as string[]
    expect(updateIds).toEqual(['u1'])
    expect(dashboardInvalidateUsersMock.mock.calls[0]?.[0]).toEqual(['u1'])

    invalidateUsersMock.mockClear()
    findAccessibleByIdMock.mockResolvedValue(orphaned)
    deleteAccessibleMock.mockResolvedValue(true)

    await service.remove('u1', 't1')

    expect(invalidateUsersMock.mock.calls[0]?.[0]).toEqual(['u1'])
  })

  it('缓存失效抛错不影响写操作成功', async () => {
    assertMemberMock.mockResolvedValue('owner')
    isMemberMock.mockResolvedValue(true)
    listMemberIdsMock.mockResolvedValue(['u1', 'u2'])
    createMock.mockImplementation(async (record: CreateTaskRecord) => ({ ...baseRow, ...record }))
    invalidateUsersMock.mockRejectedValueOnce(new Error('redis down'))

    await expect(
      service.create('u1', {
        title: 'x',
        projectId: 'p1',
        assigneeId: 'u2',
        status: 'todo',
        priority: 'medium',
      }),
    ).resolves.toMatchObject({ title: 'x' })

    findAccessibleByIdForUpdateMock.mockResolvedValue(baseRow)
    updateAccessibleMock.mockResolvedValue({ ...baseRow, priority: 'high' })
    invalidateUsersMock.mockRejectedValueOnce(new Error('redis down'))

    await expect(service.update('u1', 't1', { priority: 'high' })).resolves.toMatchObject({
      priority: 'high',
    })
  })
})

describe('TaskService 事务边界', () => {
  beforeEach(() => {
    createMock.mockReset()
    findAccessibleByIdMock.mockReset()
    findAccessibleByIdForUpdateMock.mockReset()
    updateAccessibleMock.mockReset()
    deleteAccessibleMock.mockReset()
    assertMemberMock.mockReset()
    isMemberMock.mockReset()
    listMemberIdsMock.mockReset()
    listMemberIdsMock.mockResolvedValue([])
    activityCreateMock.mockReset()
    invalidateUsersMock.mockReset()
    invalidateUsersMock.mockResolvedValue(undefined)
    dashboardInvalidateUsersMock.mockReset()
    dashboardInvalidateUsersMock.mockResolvedValue(undefined)
    stageMock.mockReset()
    publishMock.mockReset()
    stageMock.mockResolvedValue('outbox-1')
    publishMock.mockResolvedValue(undefined)
  })

  it('create / update / remove 的业务写入与活动写入共享同一事务执行器', async () => {
    createMock.mockImplementation(async (record: CreateTaskRecord) => ({ ...baseRow, ...record }))
    await service.create('u1', { title: '共享事务', status: 'todo', priority: 'medium' })
    expect(createMock.mock.calls[0]?.[1]).toBe(tx)
    expect(activityCreateMock.mock.calls[0]?.[1]).toBe(tx)

    findAccessibleByIdForUpdateMock.mockResolvedValue(baseRow)
    updateAccessibleMock.mockResolvedValue({ ...baseRow, status: 'in_progress' })
    activityCreateMock.mockClear()
    await service.update('u1', 't1', { status: 'in_progress' })
    expect(updateAccessibleMock.mock.calls[0]?.[3]).toBe(tx)
    expect(activityCreateMock.mock.calls[0]?.[1]).toBe(tx)

    findAccessibleByIdMock.mockResolvedValue(baseRow)
    deleteAccessibleMock.mockResolvedValue(true)
    activityCreateMock.mockClear()
    await service.remove('u1', 't1')
    expect(deleteAccessibleMock.mock.calls[0]?.[2]).toBe(tx)
    expect(activityCreateMock.mock.calls[0]?.[1]).toBe(tx)
  })

  it('事务内活动写入失败时不执行缓存失效与 Outbox 暂存、发布', async () => {
    assertMemberMock.mockResolvedValue('owner')
    isMemberMock.mockResolvedValue(true)
    createMock.mockImplementation(async (record: CreateTaskRecord) => ({ ...baseRow, ...record }))
    activityCreateMock.mockRejectedValueOnce(new Error('activity failed'))

    await expect(
      service.create('u1', {
        title: '失败任务',
        status: 'todo',
        priority: 'medium',
        projectId: 'p1',
        assigneeId: 'u2',
      }),
    ).rejects.toThrow('activity failed')
    expect(invalidateUsersMock).not.toHaveBeenCalled()
    expect(stageMock).not.toHaveBeenCalled()
    expect(publishMock).not.toHaveBeenCalled()

    findAccessibleByIdForUpdateMock.mockResolvedValue({ ...baseRow, projectId: 'p1' })
    isMemberMock.mockResolvedValue(true)
    updateAccessibleMock.mockResolvedValue({ ...baseRow, projectId: 'p1', assigneeId: 'u2' })
    activityCreateMock.mockRejectedValueOnce(new Error('activity failed'))

    await expect(service.update('u1', 't1', { assigneeId: 'u2' })).rejects.toThrow(
      'activity failed',
    )
    expect(invalidateUsersMock).not.toHaveBeenCalled()
    expect(stageMock).not.toHaveBeenCalled()
    expect(publishMock).not.toHaveBeenCalled()
  })

  it('Outbox 暂存在事务内执行，缓存失效与发布在事务完成后才执行', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    assertMemberMock.mockResolvedValue('owner')
    isMemberMock.mockResolvedValue(true)
    createMock.mockImplementation(async (record: CreateTaskRecord) => ({ ...baseRow, ...record }))
    vi.mocked(transactions.run).mockImplementationOnce(async (fn) => {
      const result = await fn(tx)
      await gate
      return result
    })

    const promise = service.create('u1', {
      title: '延迟提交',
      status: 'todo',
      priority: 'medium',
      projectId: 'p1',
      assigneeId: 'u2',
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(stageMock).toHaveBeenCalledTimes(1)
    expect(invalidateUsersMock).not.toHaveBeenCalled()
    expect(publishMock).not.toHaveBeenCalled()

    release()
    await expect(promise).resolves.toMatchObject({ title: '延迟提交' })
    expect(invalidateUsersMock).toHaveBeenCalledTimes(1)
    expect(publishMock).toHaveBeenCalledTimes(1)
  })

  it('非法状态流转不写活动与不触发副作用', async () => {
    findAccessibleByIdForUpdateMock.mockResolvedValue({ ...baseRow, status: 'in_progress' })

    await expect(service.update('u1', 't1', { status: 'todo' })).rejects.toMatchObject({
      code: ErrorCode.InvalidTaskStatusTransition,
    })
    expect(updateAccessibleMock).not.toHaveBeenCalled()
    expect(activityCreateMock).not.toHaveBeenCalled()
    expect(invalidateUsersMock).not.toHaveBeenCalled()
    expect(stageMock).not.toHaveBeenCalled()
    expect(publishMock).not.toHaveBeenCalled()
  })
})
