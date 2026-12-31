import { Injectable } from '@nestjs/common'
import type { DeepReadonly } from '@repo/shared'

export class SingleflightTimeoutError extends Error {
  constructor(
    readonly key: string,
    readonly timeoutMs: number,
  ) {
    super(`Singleflight 执行超时: ${key} (${timeoutMs}ms)`)
    this.name = 'SingleflightTimeoutError'
  }
}

@Injectable()
export class SingleflightService {
  private readonly inflight = new Map<string, Promise<unknown>>()

  do<T>(key: string, fn: () => Promise<T>, timeoutMs?: number): Promise<DeepReadonly<T>> {
    const existing = this.inflight.get(key) as Promise<DeepReadonly<T>> | undefined
    if (existing) return existing

    // 同步异常也能转换成 Promise rejection
    const run = () => Promise.resolve().then(fn)

    // 多个调用方共享同一结果引用，以 DeepReadonly 约束调用方不要修改共享数据
    const execution = (
      timeoutMs === undefined ? run() : this.withTimeout(key, run, timeoutMs)
    ).finally(() => {
      // 只有当前 Promise 仍然拥有这个 key，才允许删除
      if (this.inflight.get(key) === execution) {
        this.inflight.delete(key)
      }
    }) as Promise<DeepReadonly<T>>

    // 同步登记，避免并发调用重复启动
    this.inflight.set(key, execution)

    return execution
  }

  get inflightCount(): number {
    return this.inflight.size
  }

  private async withTimeout<T>(key: string, fn: () => Promise<T>, timeoutMs: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined

    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new SingleflightTimeoutError(key, timeoutMs))
      }, timeoutMs)
    })

    try {
      return await Promise.race([fn(), timeout])
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer)
      }
    }
  }
}
