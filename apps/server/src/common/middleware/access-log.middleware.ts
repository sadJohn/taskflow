import { performance } from 'node:perf_hooks'
import { Injectable, Logger, type NestMiddleware } from '@nestjs/common'
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node'
import { readRequestIdHeader } from './request-id.middleware.js'

/**
 * 访问日志中间件：请求结束时记录方法、路径、状态码与耗时，并带上 requestId。
 * 需在 RequestIdMiddleware 之后注册，保证 requestId 已生成。
 */
@Injectable()
export class AccessLogMiddleware implements NestMiddleware<NodeRequest, NodeResponse> {
  private readonly logger = new Logger('HTTP')

  use(req: NodeRequest, res: NodeResponse, next: () => void): void {
    const start = performance.now()
    // 进入中间件时快照路径：/api/auth 挂载点会让 NodeRouter 在派发时裁掉前缀
    const method = req.method ?? '-'
    const url = req.url ?? '-'

    res.on('finish', () => {
      const requestId = readRequestIdHeader(req.headers) ?? '-'
      const duration = Math.round(performance.now() - start)
      const fields = {
        requestId,
        method,
        url,
        statusCode: res.statusCode,
        durationMs: duration,
      }

      if (res.statusCode >= 500) {
        this.logger.error(fields, '请求错误')
      } else if (res.statusCode >= 400) {
        this.logger.warn(fields, '请求警告')
      } else {
        this.logger.log(fields, '请求完成')
      }
    })

    next()
  }
}
