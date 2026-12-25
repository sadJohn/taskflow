import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Params } from 'nestjs-pino'
import { REQUEST_ID_HEADER } from '../middleware/request-id.middleware.js'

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
    genReqId: (req: IncomingMessage, res: ServerResponse): string => {
      const incoming = req.headers[REQUEST_ID_HEADER]
      const requestId =
        typeof incoming === 'string' && incoming.length > 0 ? incoming : randomUUID()
      res.setHeader(REQUEST_ID_HEADER, requestId)
      return requestId
    },
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      censor: '[REDACTED]',
    },
  }
}
