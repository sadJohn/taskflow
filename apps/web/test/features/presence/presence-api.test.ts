import { afterEach, describe, expect, it, vi } from 'vitest'
import { getPresence } from '@/features/presence/presence-api'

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

describe('presence-api', () => {
  it('getPresence 请求 GET /api/presence 并解包 onlineUserIds', async () => {
    const fetchMock = vi.fn().mockResolvedValue(envelope({ onlineUserIds: ['u1'] }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(getPresence(['u1', 'u2'])).resolves.toEqual({ onlineUserIds: ['u1'] })
    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.method).toBe('GET')
    expect(request.url).toBe('http://localhost:3000/api/presence?userIds=u1%2Cu2')
  })
})
