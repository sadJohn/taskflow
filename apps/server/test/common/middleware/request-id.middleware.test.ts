import type { NodeRequest, NodeResponse } from '@nestjs/platform-node'
import { describe, expect, it, vi } from 'vitest'
import { getRequestId } from '../../../src/common/logging/request-context.js'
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

  it('空字符串请求头按缺失处理并生成 UUID', () => {
    const middleware = new RequestIdMiddleware()
    const req = { headers: { [REQUEST_ID_HEADER]: '' } } as unknown as NodeRequest
    const setHeader = vi.fn()
    const res = { setHeader } as unknown as NodeResponse
    const next = vi.fn()

    middleware.use(req, res, next)

    const requestId = req.headers[REQUEST_ID_HEADER]
    expect(typeof requestId).toBe('string')
    expect(requestId).not.toBe('')
    expect(requestId).toMatch(UUID_PATTERN)
    expect(setHeader).toHaveBeenCalledWith(REQUEST_ID_HEADER, requestId)
  })

  it('在后续处理链中注入当前请求的 requestId 上下文', () => {
    const middleware = new RequestIdMiddleware()
    const req = { headers: { [REQUEST_ID_HEADER]: 'incoming-id' } } as unknown as NodeRequest
    const res = { setHeader: vi.fn() } as unknown as NodeResponse
    let observed: string | undefined
    const next = vi.fn(() => {
      observed = getRequestId()
    })

    middleware.use(req, res, next)

    expect(observed).toBe('incoming-id')
    expect(getRequestId()).toBeUndefined()
  })
})
