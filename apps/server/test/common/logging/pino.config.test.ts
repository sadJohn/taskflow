import type { IncomingMessage } from 'node:http'
import { describe, expect, it } from 'vitest'
import { resolvePinoHttpOptions } from '../../../src/common/logging/pino.config.js'

function fakeReq(headers: Record<string, string> = {}): IncomingMessage {
  return { headers } as unknown as IncomingMessage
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

  it('复用 RequestIdMiddleware 写入的 x-request-id，缺失时生成 UUID', () => {
    const options = resolvePinoHttpOptions('production') as {
      genReqId: (req: IncomingMessage) => string
    }
    expect(options.genReqId(fakeReq({ 'x-request-id': 'req-123' }))).toBe('req-123')

    const generated = options.genReqId(fakeReq())
    expect(generated).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
  })
})
