import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@/lib/api-error'
import { clearQueryCaches, shouldRetryQuery } from '@/lib/query-client'

describe('clearQueryCaches', () => {
  it('仅清理传入 Key 前缀对应的缓存', async () => {
    const client = new QueryClient()
    client.setQueryData(['tasks', 'list'], 'tasks')
    client.setQueryData(['session'], 'session')

    await clearQueryCaches(client, [['tasks']])

    expect(client.getQueryData(['tasks', 'list'])).toBeUndefined()
    expect(client.getQueryData(['session'])).toBe('session')
  })
})

describe('shouldRetryQuery', () => {
  it('4xx 业务错误不重试，5xx 与网络错误最多重试一次', () => {
    expect(
      shouldRetryQuery(0, new ApiError({ code: 'NOT_FOUND', status: 404, message: 'x' })),
    ).toBe(false)
    expect(
      shouldRetryQuery(0, new ApiError({ code: 'INTERNAL_ERROR', status: 500, message: 'x' })),
    ).toBe(true)
    expect(shouldRetryQuery(0, new Error('network'))).toBe(true)
    expect(shouldRetryQuery(1, new Error('network'))).toBe(true)
    expect(shouldRetryQuery(2, new Error('network'))).toBe(false)
  })
})
