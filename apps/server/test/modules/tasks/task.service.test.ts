import type { CreateTaskInput, TaskDto, TaskListQuery } from '@repo/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  CreateTaskRecord,
  TaskRepository,
  TaskRow,
} from '../../../src/modules/tasks/task.repository.js'
import { TaskService } from '../../../src/modules/tasks/task.service.js'

const { createMock, listByOwnerMock } = vi.hoisted(() => ({
  createMock: vi.fn(),
  listByOwnerMock: vi.fn(),
}))
const repository = {
  create: createMock,
  listByOwner: listByOwnerMock,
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
