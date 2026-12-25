import type { IncomingMessage, ServerResponse } from 'node:http'
import { describe, expect, it } from 'vitest'
import { resolvePinoHttpOptions } from '../../../src/common/logging/pino.config.js'

function fakeReq(headers: Record<string, string> = {}): IncomingMessage {
  return { headers } as unknown as IncomingMessage
}

function fakeRes(): ServerResponse & { headers: Map<string, string> } {
  const headers = new Map<string, string>()
  return {
    headers,
    setHeader: (name: string, value: string) => headers.set(name.toLowerCase(), value),
  } as unknown as ServerResponse & { headers: Map<string, string> }
}

describe('resolvePinoHttpOptions', () => {
  it('生产环境输出 info 级别 JSON 日志且关闭自动访问日志', () => {
    const options = resolvePinoHttpOptions('production') as Record<string, unknown>
    expect(options.level).toBe('info')
    expect(options.autoLogging).toBe(false)
    expect(options.redact).toEqual({
      paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      censor: '[REDACTED]',
    })
  })

  it('测试环境静默日志', () => {
    const options = resolvePinoHttpOptions('test') as Record<string, unknown>
    expect(options.level).toBe('silent')
  })

  it('复用入站 x-request-id 并写回响应头，缺失时生成 UUID', () => {
    const options = resolvePinoHttpOptions('production') as {
      genReqId: (req: IncomingMessage, res: ServerResponse) => string
    }
    const res = fakeRes()
    expect(options.genReqId(fakeReq({ 'x-request-id': 'req-123' }), res)).toBe('req-123')
    expect(res.headers.get('x-request-id')).toBe('req-123')

    const generated = options.genReqId(fakeReq(), fakeRes())
    expect(generated).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
  })
})
