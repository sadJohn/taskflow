import { EventEmitter } from 'node:events'
import { Logger } from '@nestjs/common'
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerGlobalMiddleware } from '../../../src/common/middleware/register-global-middleware.js'

type MiddlewareHandler = (req: NodeRequest, res: NodeResponse, next: () => void) => void

describe('registerGlobalMiddleware', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined)
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('按 RequestId → 安全响应头 → 访问日志顺序注册并覆盖认证路由', () => {
    const handlers: MiddlewareHandler[] = []
    const app = {
      use: (...args: unknown[]) => {
        handlers.push(args[0] as MiddlewareHandler)
      },
    } as unknown as Parameters<typeof registerGlobalMiddleware>[0]

    registerGlobalMiddleware(app)
    expect(handlers).toHaveLength(3)

    const responseHeaders: Record<string, string> = {}
    const setHeader = vi.fn((name: string, value: string) => {
      responseHeaders[name.toLowerCase()] = value
    })
    const req = {
      headers: {},
      method: 'GET',
      url: '/api/auth/get-session',
    } as unknown as NodeRequest
    const res = Object.assign(new EventEmitter(), {
      statusCode: 200,
      setHeader,
    }) as unknown as NodeResponse

    let index = 0
    const run = (): void => {
      const handler = handlers[index++]
      if (handler) handler(req, res, run)
    }
    run()

    expect(responseHeaders['x-request-id']).toEqual(expect.any(String))
    expect(responseHeaders['cache-control']).toBe('no-store')
    expect(responseHeaders['x-content-type-options']).toBe('nosniff')
    expect(responseHeaders['x-frame-options']).toBe('DENY')

    res.emit('finish')
    expect(Logger.prototype.log).toHaveBeenCalledWith(
      {
        requestId: expect.any(String),
        method: 'GET',
        url: '/api/auth/get-session',
        statusCode: 200,
        durationMs: expect.any(Number),
      },
      '请求完成',
    )
  })
})
