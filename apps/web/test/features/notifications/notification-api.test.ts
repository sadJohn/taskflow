import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getUnreadCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  toNotificationListSearchParams,
} from '@/features/notifications/notification-api'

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

describe('toNotificationListSearchParams', () => {
  it('unreadOnly=false 时只输出分页参数', () => {
    const params = toNotificationListSearchParams({ pageSize: 10, unreadOnly: false })
    expect(params.toString()).toBe('pageSize=10')
  })

  it('带游标与 unreadOnly=true 时输出 cursor 与 unreadOnly', () => {
    const params = toNotificationListSearchParams({
      cursor: 'abc',
      pageSize: 20,
      unreadOnly: true,
    })
    expect(params.toString()).toBe('pageSize=20&cursor=abc&unreadOnly=true')
  })
})

describe('通知 API 请求', () => {
  it('listNotifications 发起 GET /api/notifications 并返回游标分页数据', async () => {
    const data = { items: [], nextCursor: null }
    const fetchMock = vi.fn().mockResolvedValueOnce(envelope(data))
    vi.stubGlobal('fetch', fetchMock)

    await expect(listNotifications({ pageSize: 20, unreadOnly: false })).resolves.toEqual(data)

    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.method).toBe('GET')
    expect(request.url).toContain('http://localhost:3000/api/notifications?pageSize=20')
  })

  it('getUnreadCount 发起 GET /api/notifications/unread-count', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(envelope({ count: 2 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(getUnreadCount()).resolves.toEqual({ count: 2 })
    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.method).toBe('GET')
    expect(request.url).toBe('http://localhost:3000/api/notifications/unread-count')
  })

  it('markNotificationRead 发起 PATCH /api/notifications/:id/read 并编码 id', async () => {
    const dto = {
      id: 'n 1',
      type: 'task_assigned',
      taskId: null,
      data: { title: '任务' },
      readAt: '2026-12-20T11:00:00.000Z',
      createdAt: '2026-12-20T10:00:00.000Z',
    }
    const fetchMock = vi.fn().mockResolvedValueOnce(envelope(dto))
    vi.stubGlobal('fetch', fetchMock)

    await expect(markNotificationRead('n 1')).resolves.toEqual(dto)
    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.method).toBe('PATCH')
    expect(request.url).toBe('http://localhost:3000/api/notifications/n%201/read')
  })

  it('markAllNotificationsRead 发起 POST /api/notifications/read-all', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(envelope({ updated: 3 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(markAllNotificationsRead()).resolves.toEqual({ updated: 3 })
    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.method).toBe('POST')
    expect(request.url).toBe('http://localhost:3000/api/notifications/read-all')
  })
})
