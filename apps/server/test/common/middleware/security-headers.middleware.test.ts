import type { NodeRequest, NodeResponse } from '@nestjs/platform-node'
import { describe, expect, it, vi } from 'vitest'
import { SecurityHeadersMiddleware } from '../../../src/common/middleware/security-headers.middleware.js'

describe('SecurityHeadersMiddleware', () => {
  it('设置基础安全响应头并放行请求', () => {
    const middleware = new SecurityHeadersMiddleware()
    const setHeader = vi.fn()
    const next = vi.fn()

    middleware.use({} as NodeRequest, { setHeader } as unknown as NodeResponse, next)

    expect(setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store')
    expect(setHeader).toHaveBeenCalledWith('X-Content-Type-Options', 'nosniff')
    expect(setHeader).toHaveBeenCalledWith('X-Frame-Options', 'DENY')
    expect(setHeader).toHaveBeenCalledWith('Referrer-Policy', 'no-referrer')
    expect(setHeader).toHaveBeenCalledWith(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains',
    )
    expect(next).toHaveBeenCalledOnce()
  })
})
