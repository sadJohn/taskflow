import type { NodeRequest, NodeResponse } from '@nestjs/platform-node'
import { describe, expect, it, vi } from 'vitest'
import {
  REQUEST_ID_HEADER,
  RequestIdMiddleware,
} from '../../../src/common/middleware/request-id.middleware.js'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

describe('RequestIdMiddleware', () => {
  it('透传请求头中已有的 X-Request-Id', () => {
    const middleware = new RequestIdMiddleware()
    const req = { headers: { [REQUEST_ID_HEADER]: 'incoming-id' } } as unknown as NodeRequest
    const setHeader = vi.fn()
    const res = { setHeader } as unknown as NodeResponse
    const next = vi.fn()

    middleware.use(req, res, next)

    expect(req.headers[REQUEST_ID_HEADER]).toBe('incoming-id')
    expect(setHeader).toHaveBeenCalledWith(REQUEST_ID_HEADER, 'incoming-id')
    expect(next).toHaveBeenCalledOnce()
  })

  it('缺失时生成 UUID 并同时写入请求头与响应头', () => {
    const middleware = new RequestIdMiddleware()
    const req = { headers: {} } as unknown as NodeRequest
    const setHeader = vi.fn()
    const res = { setHeader } as unknown as NodeResponse
    const next = vi.fn()

    middleware.use(req, res, next)

    const requestId = req.headers[REQUEST_ID_HEADER]
    expect(typeof requestId).toBe('string')
    expect(requestId).toMatch(UUID_PATTERN)
    expect(setHeader).toHaveBeenCalledWith(REQUEST_ID_HEADER, requestId)
    expect(next).toHaveBeenCalledOnce()
  })
})
