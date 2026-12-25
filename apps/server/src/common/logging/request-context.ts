import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import type { Job } from 'bullmq'
import type { PinoLogger } from 'nestjs-pino'

const requestIdStorage = new AsyncLocalStorage<string>()

export function getRequestId(): string | undefined {
  return requestIdStorage.getStore()
}

export function runWithRequestId<T>(requestId: string, fn: () => T): T {
  return requestIdStorage.run(requestId, fn)
}

/**
 * Worker / 定时任务没有 HTTP 请求上下文：
 * 优先复用作业负载中携带的 requestId（来自入队时的请求），
 * 缺失时以作业 id 作为兜底关联 ID（同一作业多次重试可串联），最后生成 UUID。
 */
export function resolveJobRequestId(job: Pick<Job, 'id' | 'data'>): string {
  const data = job.data as { requestId?: unknown } | null | undefined
  if (data !== null && typeof data === 'object') {
    const candidate = data.requestId
    if (typeof candidate === 'string' && candidate.length > 0) return candidate
  }
  if (typeof job.id === 'string' && job.id.length > 0) return job.id
  return randomUUID()
}

/**
 * 同时注入业务侧 requestId 上下文与 pino 日志绑定：
 * 既保证当前 Worker 内的日志携带 requestId，也让其后续入队的通知作业继承同一 requestId。
 */
export function runWithLogContext<T>(pinoLogger: PinoLogger, requestId: string, fn: () => T): T {
  return runWithRequestId(requestId, () => pinoLogger.runInContext(fn, { bindings: { requestId } }))
}
