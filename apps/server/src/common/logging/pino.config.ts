import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Params } from 'nestjs-pino'
import { readRequestIdHeader } from '../middleware/request-id.middleware.js'

export type PinoLogEnv = 'development' | 'test' | 'production'

/**
 * 生产结构化日志配置：访问日志由 AccessLogMiddleware 统一输出（带 requestId），
 * 因此关闭 pino-http 自动访问日志，避免重复记录与请求头泄漏；
 * 同时对常见的敏感请求/响应头做脱敏。
 */
export function resolvePinoHttpOptions(nodeEnv: PinoLogEnv): Params['pinoHttp'] {
  return {
    level: nodeEnv === 'test' ? 'silent' : 'info',
    autoLogging: false,
    // requestId 的生成与请求/响应头写入由更外层的 RequestIdMiddleware 统一负责，这里只复用其值作为 req.id
    genReqId: (req: IncomingMessage): string => {
      return readRequestIdHeader(req.headers) ?? randomUUID()
    },
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      censor: '[REDACTED]',
    },
  }
}
