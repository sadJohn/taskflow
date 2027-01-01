import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  listProjectActivities,
  listTaskActivities,
  toActivityListSearchParams,
} from '@/features/activities/activity-api'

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

describe('toActivityListSearchParams', () => {
  it('首页只输出 pageSize', () => {
    expect(toActivityListSearchParams({ pageSize: 10 }).toString()).toBe('pageSize=10')
  })

  it('翻页时携带 cursor 与 pageSize', () => {
    expect(toActivityListSearchParams({ cursor: 'abc', pageSize: 10 }).toString()).toBe(
      'cursor=abc&pageSize=10',
    )
  })
})

describe('活动 API 请求', () => {
  it('listTaskActivities 返回游标分页数据', async () => {
    const data = { items: [], nextCursor: 'next-cursor' }
    const fetchMock = vi.fn().mockResolvedValueOnce(envelope(data))
    vi.stubGlobal('fetch', fetchMock)

    await expect(listTaskActivities('t1', { pageSize: 10, cursor: 'c1' })).resolves.toEqual(data)

    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.method).toBe('GET')
    expect(request.url).toContain(
      'http://localhost:3000/api/tasks/t1/activities?cursor=c1&pageSize=10',
    )
  })

  it('listProjectActivities 编码项目 id 并返回游标分页数据', async () => {
    const data = { items: [], nextCursor: null }
    const fetchMock = vi.fn().mockResolvedValueOnce(envelope(data))
    vi.stubGlobal('fetch', fetchMock)

    await expect(listProjectActivities('p/1', { pageSize: 20 })).resolves.toEqual(data)

    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.url).toContain('http://localhost:3000/api/projects/p%2F1/activities?pageSize=20')
  })
})
