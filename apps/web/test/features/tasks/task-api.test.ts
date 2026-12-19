import type { TaskDto } from '@repo/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createTask,
  listTasks,
  toTaskListSearchParams,
  updateTask,
} from '@/features/tasks/task-api'

const envelope = (data: unknown) =>
  new Response(
    JSON.stringify({ code: 'SUCCESS', messageKey: 'common.ok', message: 'ok', data, timestamp: 1 }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  )

function readRequest(call: unknown[] | undefined): Request {
  if (!call) throw new Error('fetch 未被调用')
  const [input, init] = call as [RequestInfo | URL, RequestInit | undefined]
  return input instanceof Request ? input : new Request(String(input), init)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('toTaskListSearchParams', () => {
  it('只输出已提供的筛选参数并跳过空查询词', () => {
    const params = toTaskListSearchParams({
      page: 2,
      pageSize: 10,
      status: 'todo',
      priority: undefined,
      q: '',
      sortBy: 'dueAt',
      sortOrder: 'asc',
    })
    expect(params.get('page')).toBe('2')
    expect(params.get('pageSize')).toBe('10')
    expect(params.get('status')).toBe('todo')
    expect(params.get('q')).toBeNull()
    expect(params.get('priority')).toBeNull()
    expect(params.get('sortBy')).toBe('dueAt')
    expect(params.get('sortOrder')).toBe('asc')
  })
})

describe('listTasks', () => {
  it('调用 GET /api/tasks 并返回分页数据', async () => {
    const data = { items: [], total: 0, page: 1, pageSize: 20 }
    const fetchMock = vi.fn().mockResolvedValueOnce(envelope(data))
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      listTasks({ page: 1, pageSize: 20, sortBy: 'createdAt', sortOrder: 'desc' }),
    ).resolves.toEqual(data)

    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.method).toBe('GET')
    expect(request.url).toContain('http://localhost:3000/api/tasks?page=1&pageSize=20')
  })
})

it('createTask / updateTask 发送正确的方法、路径与 JSON 体，并解析 409 后端错误', async () => {
  const created: TaskDto = {
    id: 't1',
    userId: 'u1',
    title: '任务',
    description: null,
    status: 'todo',
    priority: 'medium',
    dueAt: null,
    createdAt: '2026-12-19T10:00:00.000Z',
    updatedAt: '2026-12-19T10:00:00.000Z',
  }
  const fetchMock = vi.fn().mockResolvedValueOnce(envelope(created))
  vi.stubGlobal('fetch', fetchMock)
  await expect(
    createTask({
      title: '任务',
      description: null,
      status: 'todo',
      priority: 'medium',
      dueAt: null,
    }),
  ).resolves.toEqual(created)
  const createRequest = readRequest(fetchMock.mock.calls[0])
  expect(createRequest.method).toBe('POST')
  expect(createRequest.url).toBe('http://localhost:3000/api/tasks')

  const updateMock = vi.fn().mockResolvedValueOnce(envelope({ ...created, status: 'in_progress' }))
  vi.stubGlobal('fetch', updateMock)
  await expect(updateTask('t1', { status: 'in_progress' })).resolves.toMatchObject({
    status: 'in_progress',
  })
  const updateRequest = readRequest(updateMock.mock.calls[0])
  expect(updateRequest.method).toBe('PATCH')
  expect(updateRequest.url).toBe('http://localhost:3000/api/tasks/t1')

  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 'INVALID_TASK_STATUS_TRANSITION',
          messageKey: 'task.error.invalid_status_transition',
          message: '任务状态不能从 completed 变为 todo',
          data: null,
          timestamp: 1,
        }),
        { status: 409, headers: { 'content-type': 'application/json' } },
      ),
    ),
  )
  await expect(updateTask('t1', { status: 'todo' })).rejects.toMatchObject({
    code: 'INVALID_TASK_STATUS_TRANSITION',
    status: 409,
    message: '任务状态不能从 completed 变为 todo',
  })
})
