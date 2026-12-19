import { HttpStatus } from '@nestjs/common'
import {
  type CreateTaskInput,
  ErrorCode,
  MessageKey,
  type TaskDto,
  type TaskListQuery,
  type UpdateTaskInput,
} from '@repo/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  CreateTaskRecord,
  TaskRepository,
  TaskRow,
  UpdateTaskRecord,
} from '../../../src/modules/tasks/task.repository.js'
import { TaskService } from '../../../src/modules/tasks/task.service.js'

const { createMock, listByOwnerMock, findOwnedByIdMock, updateOwnedMock, deleteOwnedMock } =
  vi.hoisted(() => ({
    createMock: vi.fn(),
    listByOwnerMock: vi.fn(),
    findOwnedByIdMock: vi.fn(),
    updateOwnedMock: vi.fn(),
    deleteOwnedMock: vi.fn(),
  }))
const repository = {
  create: createMock,
  listByOwner: listByOwnerMock,
  findOwnedById: findOwnedByIdMock,
  updateOwned: updateOwnedMock,
  deleteOwned: deleteOwnedMock,
} as unknown as TaskRepository
const service = new TaskService(repository)

const baseRow: TaskRow = {
  id: 't1',
  userId: 'u1',
  title: '写计划',
  description: null,
  status: 'todo',
  priority: 'high',
  dueAt: null,
  createdAt: new Date('2026-12-19T10:00:00.000Z'),
  updatedAt: new Date('2026-12-19T10:00:00.000Z'),
}

describe('TaskService.create', () => {
  beforeEach(() => {
    createMock.mockReset()
  })

  it('把认证用户、生成的 id 与转换后的字段传给仓储，并返回 ISO 字符串 DTO', async () => {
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
        title: '写计划',
        description: '说明',
        status: 'todo',
        priority: 'high',
        dueAt: new Date('2026-12-19T12:00:00.000Z'),
      }),
    )
    const record = createMock.mock.calls[0]?.[0] as CreateTaskRecord
    expect(record.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(dto).toMatchObject({
      id: record.id,
      dueAt: '2026-12-19T12:00:00.000Z',
      createdAt: '2026-12-19T10:00:00.000Z',
      updatedAt: '2026-12-19T10:00:00.000Z',
    })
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
      expect.objectContaining({ description: null, dueAt: null }),
    )
    expect(dto).toMatchObject({ description: null, dueAt: null })
  })
})

describe('TaskService.list', () => {
  beforeEach(() => {
    listByOwnerMock.mockReset()
  })

  it('把 userId 与查询条件传给仓储并组装分页 DTO', async () => {
    listByOwnerMock.mockResolvedValue({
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

    expect(listByOwnerMock).toHaveBeenCalledWith('u1', query)
    expect(result).toEqual({
      items: [
        {
          id: 't2',
          userId: 'u1',
          title: '任务二',
          description: null,
          status: 'todo',
          priority: 'high',
          dueAt: null,
          createdAt: '2026-12-19T10:00:00.000Z',
          updatedAt: '2026-12-19T10:00:00.000Z',
        },
        {
          id: 't1',
          userId: 'u1',
          title: '任务一',
          description: null,
          status: 'todo',
          priority: 'high',
          dueAt: '2026-12-20T00:00:00.000Z',
          createdAt: '2026-12-19T10:00:00.000Z',
          updatedAt: '2026-12-19T10:00:00.000Z',
        },
      ],
      total: 3,
      page: 2,
      pageSize: 2,
    })
  })
})

describe('TaskService.get', () => {
  beforeEach(() => {
    findOwnedByIdMock.mockReset()
  })

  it('查询自己的任务返回完整 DTO（可空字段为 null）', async () => {
    findOwnedByIdMock.mockResolvedValue({
      id: 't1',
      userId: 'u1',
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
      description: null,
      dueAt: null,
      createdAt: '2026-12-19T12:00:00.000Z',
    })
    expect(findOwnedByIdMock).toHaveBeenCalledWith('t1', 'u1')
  })

  it('任务不存在或不属于当前用户时抛出 404 TaskNotFound', async () => {
    findOwnedByIdMock.mockResolvedValue(null)

    await expect(service.get('u1', 'missing')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(findOwnedByIdMock).toHaveBeenCalledWith('missing', 'u1')
  })
})

describe('TaskService.update', () => {
  beforeEach(() => {
    findOwnedByIdMock.mockReset()
    updateOwnedMock.mockReset()
  })

  it('仅传入出现的字段，转换 dueAt 并返回更新后的 DTO', async () => {
    updateOwnedMock.mockImplementation(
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

    expect(updateOwnedMock).toHaveBeenCalledWith('t1', 'u1', {
      description: null,
      dueAt: new Date('2026-12-19T12:00:00.000Z'),
    })
    expect(dto).toMatchObject({
      id: 't1',
      description: null,
      dueAt: '2026-12-19T12:00:00.000Z',
      updatedAt: '2026-12-19T11:30:00.000Z',
    })
  })

  it('未传的字段不会出现在 patch 中，未传 status 时不查询当前状态', async () => {
    updateOwnedMock.mockResolvedValue(baseRow)

    await service.update('u1', 't1', { title: '新标题' })

    expect(updateOwnedMock).toHaveBeenCalledWith('t1', 'u1', { title: '新标题' })
    expect(findOwnedByIdMock).not.toHaveBeenCalled()
  })

  it('任务不存在或非本人任务时抛出 404 TaskNotFound', async () => {
    updateOwnedMock.mockResolvedValue(null)

    await expect(service.update('u2', 't1', { title: 'hack' })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: HttpStatus.NOT_FOUND,
    })
  })

  it.each([
    ['todo', 'in_progress'],
    ['todo', 'completed'],
    ['in_progress', 'completed'],
    ['completed', 'in_progress'],
  ] as const)('允许状态流转 %s -> %s 并调用更新', async (from, to) => {
    findOwnedByIdMock.mockResolvedValue({ ...baseRow, status: from })
    updateOwnedMock.mockImplementation(
      async (_id: string, _userId: string, patch: UpdateTaskRecord) => ({
        ...baseRow,
        ...patch,
      }),
    )

    const dto = await service.update('u1', 't1', { status: to })

    expect(findOwnedByIdMock).toHaveBeenCalledWith('t1', 'u1')
    expect(updateOwnedMock).toHaveBeenCalledWith('t1', 'u1', { status: to })
    expect(dto.status).toBe(to)
  })

  it.each([
    ['in_progress', 'todo'],
    ['completed', 'todo'],
  ] as const)('不允许状态流转 %s -> %s 时抛出 409 且不调用更新', async (from, to) => {
    findOwnedByIdMock.mockResolvedValue({ ...baseRow, status: from })

    await expect(service.update('u1', 't1', { status: to })).rejects.toMatchObject({
      code: ErrorCode.InvalidTaskStatusTransition,
      messageKey: MessageKey.InvalidTaskStatusTransition,
      params: { from, to },
      status: HttpStatus.CONFLICT,
    })
    expect(updateOwnedMock).not.toHaveBeenCalled()
  })

  it('改状态时任务不存在或非本人任务抛出 404', async () => {
    findOwnedByIdMock.mockResolvedValue(null)

    await expect(service.update('u2', 't1', { status: 'in_progress' })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(updateOwnedMock).not.toHaveBeenCalled()
  })
})

describe('TaskService.remove', () => {
  beforeEach(() => {
    deleteOwnedMock.mockReset()
  })

  it('删除自己的任务成功', async () => {
    deleteOwnedMock.mockResolvedValue(true)

    await expect(service.remove('u1', 't1')).resolves.toBeUndefined()
    expect(deleteOwnedMock).toHaveBeenCalledWith('t1', 'u1')
  })

  it('任务不存在或非本人任务时删除返回 404', async () => {
    deleteOwnedMock.mockResolvedValue(false)

    await expect(service.remove('u1', 't1')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: HttpStatus.NOT_FOUND,
    })
  })
})
