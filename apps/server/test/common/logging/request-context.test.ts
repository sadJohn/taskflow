import type { Job } from 'bullmq'
import type { PinoLogger } from 'nestjs-pino'
import { describe, expect, it, vi } from 'vitest'
import {
  getRequestId,
  resolveJobRequestId,
  runWithLogContext,
  runWithRequestId,
} from '../../../src/common/logging/request-context.js'

function jobOf(overrides: { id?: string; data?: unknown } = {}): Pick<Job, 'id' | 'data'> {
  return { id: overrides.id, data: overrides.data } as unknown as Pick<Job, 'id' | 'data'>
}

describe('resolveJobRequestId', () => {
  it('优先复用作业负载中携带的来源 requestId', () => {
    expect(resolveJobRequestId(jobOf({ id: 'j1', data: { requestId: 'req-origin' } }))).toBe(
      'req-origin',
    )
  })

  it('负载缺失时以作业 id 兜底，保证同一作业多次重试可串联', () => {
    expect(resolveJobRequestId(jobOf({ id: 'j1', data: {} }))).toBe('j1')
    expect(resolveJobRequestId(jobOf({ id: 'j1', data: null }))).toBe('j1')
  })

  it('作业 id 与负载均缺失时生成 UUID', () => {
    expect(resolveJobRequestId(jobOf())).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
  })
})

describe('runWithRequestId', () => {
  it('在回调及其异步延续中可读取 requestId，结束后恢复为空', async () => {
    const observed = await runWithRequestId('req-1', async () => {
      const beforeAwait = getRequestId()
      await Promise.resolve()
      return [beforeAwait, getRequestId()]
    })

    expect(observed).toEqual(['req-1', 'req-1'])
    expect(getRequestId()).toBeUndefined()
  })
})

describe('runWithLogContext', () => {
  it('同时向 pino 绑定 requestId 并注入业务上下文', () => {
    const runInContext = vi.fn((fn: () => unknown) => fn())
    const pinoLogger = { runInContext } as unknown as PinoLogger

    const requestId = runWithLogContext(pinoLogger, 'req-abc', () => getRequestId())

    expect(runInContext).toHaveBeenCalledWith(expect.any(Function), {
      bindings: { requestId: 'req-abc' },
    })
    expect(requestId).toBe('req-abc')
    expect(getRequestId()).toBeUndefined()
  })
})
