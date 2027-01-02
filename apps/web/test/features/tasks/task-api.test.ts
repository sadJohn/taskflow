import type { TaskDto } from '@repo/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createTask,
  getTask,
  listTasks,
  removeTask,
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
    expect(params.get('projectId')).toBeNull()
  })

  it('提供 projectId 时输出 projectId 参数', () => {
    const params = toTaskListSearchParams({
      page: 1,
      pageSize: 5,
      projectId: 'p1',
      sortBy: 'createdAt',
      sortOrder: 'desc',
    })
    expect(params.get('projectId')).toBe('p1')
  })

  it('输出截止快捷筛选 dueScope 与时区参数', () => {
    const params = toTaskListSearchParams({
      page: 1,
      pageSize: 5,
      dueScope: 'due_soon',
      timezone: 'Asia/Shanghai',
      sortBy: 'dueAt',
      sortOrder: 'asc',
    })
    expect(params.get('dueScope')).toBe('due_soon')
    expect(params.get('timezone')).toBe('Asia/Shanghai')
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
    projectId: null,
    assigneeId: null,
    createdAt: '2026-12-19T10:00:00.000Z',
    updatedAt: '2026-12-19T10:00:00.000Z',
    completedAt: null,
  }
  const fetchMock = vi.fn().mockResolvedValueOnce(envelope(created))
  vi.stubGlobal('fetch', fetchMock)
  await expect(
    createTask(
      {
        title: '任务',
        description: null,
        status: 'todo',
        priority: 'medium',
        dueAt: null,
      },
      'task-key-1',
    ),
  ).resolves.toEqual(created)
  const createRequest = readRequest(fetchMock.mock.calls[0])
  expect(createRequest.method).toBe('POST')
  expect(createRequest.url).toBe('http://localhost:3000/api/tasks')
  expect(createRequest.headers.get('Idempotency-Key')).toBe('task-key-1')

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

it('createTask 原样发送 projectId 与 assigneeId', async () => {
  const created: TaskDto = {
    id: 't1',
    userId: 'u1',
    title: '项目任务',
    description: null,
    status: 'todo',
    priority: 'medium',
    dueAt: null,
    projectId: 'p1',
    assigneeId: 'u2',
    createdAt: '2026-12-19T10:00:00.000Z',
    updatedAt: '2026-12-19T10:00:00.000Z',
    completedAt: null,
  }
  let sentBody: unknown
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const request = input instanceof Request ? input : new Request(String(input))
    sentBody = await request.clone().json()
    return envelope(created)
  })
  vi.stubGlobal('fetch', fetchMock)

  await createTask(
    {
      title: '项目任务',
      status: 'todo',
      priority: 'medium',
      projectId: 'p1',
      assigneeId: 'u2',
    },
    'task-key-2',
  )

  const request = readRequest(fetchMock.mock.calls[0])
  expect(request.method).toBe('POST')
  expect(sentBody).toMatchObject({ projectId: 'p1', assigneeId: 'u2' })
})

it('getTask / removeTask 请求正确路径与方法', async () => {
  const task = {
    id: 't1',
    userId: 'u1',
    title: '详情任务',
    description: null,
    status: 'todo',
    priority: 'medium',
    dueAt: null,
    createdAt: '2026-12-19T10:00:00.000Z',
    updatedAt: '2026-12-19T10:00:00.000Z',
  }
  const getMock = vi.fn().mockResolvedValueOnce(envelope(task))
  vi.stubGlobal('fetch', getMock)
  await expect(getTask('t1')).resolves.toEqual(task)
  const getRequest = readRequest(getMock.mock.calls[0])
  expect(getRequest.method).toBe('GET')
  expect(getRequest.url).toBe('http://localhost:3000/api/tasks/t1')

  const deleteMock = vi.fn().mockResolvedValueOnce(envelope(null))
  vi.stubGlobal('fetch', deleteMock)
  await expect(removeTask('t1')).resolves.toBeUndefined()
  const deleteRequest = readRequest(deleteMock.mock.calls[0])
  expect(deleteRequest.method).toBe('DELETE')
  expect(deleteRequest.url).toBe('http://localhost:3000/api/tasks/t1')
})
