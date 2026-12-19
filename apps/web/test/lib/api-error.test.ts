import { describe, expect, it } from 'vitest'
import { ApiError, isApiErrorStatus } from '@/lib/api-error'

describe('isApiErrorStatus', () => {
  it('仅匹配 ApiError 且状态码一致', () => {
    const error = new ApiError({ code: 'NOT_FOUND', status: 404, message: 'x' })
    expect(isApiErrorStatus(error, 404)).toBe(true)
    expect(isApiErrorStatus(error, 401)).toBe(false)
    expect(isApiErrorStatus(new Error('404'), 404)).toBe(false)
  })
})
