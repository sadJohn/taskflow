import { afterEach, describe, expect, it, vi } from 'vitest'
import { listTasks, toTaskListSearchParams } from '@/features/tasks/task-api'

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
