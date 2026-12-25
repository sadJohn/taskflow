import { randomUUID } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import { Injectable, type NestMiddleware } from '@nestjs/common'
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node'
import { runWithRequestId } from '../logging/request-context.js'

export const REQUEST_ID_HEADER = 'x-request-id'

/** 读取有效的 x-request-id 请求头；缺失、空字符串或数组形式返回 undefined。 */
export function readRequestIdHeader(headers: IncomingHttpHeaders): string | undefined {
  const incoming = headers[REQUEST_ID_HEADER]
  return typeof incoming === 'string' && incoming.length > 0 ? incoming : undefined
}

/**
 * 为每个请求分配或透传 X-Request-Id，写入响应头与请求头，并注入 requestId 上下文；
 * pino 的 genReqId 复用该请求头生成 req.id，供日志与 Worker 作业串联同一次请求的调用链。
 */
@Injectable()
export class RequestIdMiddleware implements NestMiddleware<NodeRequest, NodeResponse> {
  use(req: NodeRequest, res: NodeResponse, next: () => void): void {
    const requestId = readRequestIdHeader(req.headers) ?? randomUUID()

    req.headers[REQUEST_ID_HEADER] = requestId
    res.setHeader(REQUEST_ID_HEADER, requestId)
    // 在请求上下文内继续执行，供 Service/Outbox 读取并随作业负载传递到 Worker
    runWithRequestId(requestId, next)
  }
}
