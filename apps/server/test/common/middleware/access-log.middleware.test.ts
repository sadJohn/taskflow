import { EventEmitter } from 'node:events'
import { Logger } from '@nestjs/common'
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessLogMiddleware } from '../../../src/common/middleware/access-log.middleware.js'
import { REQUEST_ID_HEADER } from '../../../src/common/middleware/request-id.middleware.js'

function createRequest(): NodeRequest {
  return {
    headers: { [REQUEST_ID_HEADER]: 'req-1' },
    method: 'GET',
    url: '/api/health',
  } as unknown as NodeRequest
}

function createResponse(statusCode: number) {
  return Object.assign(new EventEmitter(), { statusCode })
}

describe('AccessLogMiddleware', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined)
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('请求完成时记录日志并立即放行', () => {
    const middleware = new AccessLogMiddleware()
    const req = createRequest()
    const res = createResponse(200)
    const next = vi.fn()

    middleware.use(req, res as unknown as NodeResponse, next)
    expect(next).toHaveBeenCalledOnce()
    expect(Logger.prototype.log).not.toHaveBeenCalled()

    res.emit('finish')

    expect(Logger.prototype.log).toHaveBeenCalledWith(
      {
        requestId: 'req-1',
        method: 'GET',
        url: '/api/health',
        statusCode: 200,
        durationMs: expect.any(Number),
      },
      '请求完成',
    )
  })

  it('请求处理过程中 URL 被改写时仍记录初始路径', () => {
    const middleware = new AccessLogMiddleware()
    const req = createRequest()
    const res = createResponse(200)

    middleware.use(req, res as unknown as NodeResponse, () => {
      req.url = '/get-session'
    })
    res.emit('finish')

    expect(Logger.prototype.log).toHaveBeenCalledWith(
      {
        requestId: 'req-1',
        method: 'GET',
        url: '/api/health',
        statusCode: 200,
        durationMs: expect.any(Number),
      },
      '请求完成',
    )
  })

  it('4xx 使用 warn、5xx 使用 error', () => {
    const middleware = new AccessLogMiddleware()
    const notFound = createResponse(404)
    const failing = createResponse(500)

    middleware.use(createRequest(), notFound as unknown as NodeResponse, vi.fn())
    notFound.emit('finish')
    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      {
        requestId: 'req-1',
        method: 'GET',
        url: '/api/health',
        statusCode: 404,
        durationMs: expect.any(Number),
      },
      '请求警告',
    )

    middleware.use(createRequest(), failing as unknown as NodeResponse, vi.fn())
    failing.emit('finish')
    expect(Logger.prototype.error).toHaveBeenCalledWith(
      {
        requestId: 'req-1',
        method: 'GET',
        url: '/api/health',
        statusCode: 500,
        durationMs: expect.any(Number),
      },
      '请求错误',
    )
  })
})
