import { describe, expect, it } from 'vitest'
import { ApiError } from '@/lib/api-error'
import { shouldRetryQuery } from '@/lib/query-client'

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
