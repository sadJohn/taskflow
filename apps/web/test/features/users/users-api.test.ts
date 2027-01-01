import { afterEach, describe, expect, it, vi } from 'vitest'
import { getUsersBatch } from '@/features/users/users-api'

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

describe('users-api', () => {
  it('getUsersBatch 请求 GET /api/users/batch 并解包 users', async () => {
    const data = {
      users: [
        { id: 'u1', name: '张三', imageUrl: null },
        { id: 'u2', name: '李四', imageUrl: 'http://media.test/avatars/u2/a.webp' },
      ],
    }
    const fetchMock = vi.fn().mockResolvedValue(envelope(data))
    vi.stubGlobal('fetch', fetchMock)

    await expect(getUsersBatch(['u1', 'u2'])).resolves.toEqual(data)
    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.method).toBe('GET')
    expect(request.url).toBe('http://localhost:3000/api/users/batch?userIds=u1%2Cu2')
  })
})
