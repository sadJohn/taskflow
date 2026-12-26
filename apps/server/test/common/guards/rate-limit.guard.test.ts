import { type ExecutionContext, HttpStatus } from '@nestjs/common'
import type { Reflector } from '@nestjs/core'
import { ErrorCode, MessageKey } from '@repo/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RateLimitOptions } from '../../../src/common/decorators/rate-limit.decorator.js'
import { BusinessException } from '../../../src/common/exceptions/business.exception.js'
import {
  MAX_RATE_LIMIT_BUCKETS,
  RateLimitGuard,
} from '../../../src/common/guards/rate-limit.guard.js'

const options: RateLimitOptions = { name: 'member-add', limit: 2, windowMs: 60_000 }

interface MockResponse {
  setHeader: ReturnType<typeof vi.fn>
}

function createContext(
  ip: string,
  userId?: string,
): { context: ExecutionContext; response: MockResponse } {
  const response: MockResponse = { setHeader: vi.fn() }
  const request = { ip, ...(userId ? { user: { id: userId } } : {}) }
  const context = {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext
  return { context, response }
}

function createGuard(configured: RateLimitOptions | undefined) {
  const getAllAndOverride = vi.fn().mockReturnValue(configured)
  const reflector = { getAllAndOverride } as unknown as Reflector
  return { guard: new RateLimitGuard(reflector), getAllAndOverride }
}

function expectTooManyRequests(fn: () => unknown): BusinessException {
  try {
    fn()
    expect.unreachable('应当抛出 429 异常')
  } catch (error) {
    expect(error).toBeInstanceOf(BusinessException)
    const exception = error as BusinessException
    expect(exception.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS)
    expect(exception.code).toBe(ErrorCode.TooManyRequests)
    expect(exception.messageKey).toBe(MessageKey.TooManyRequests)
    return exception
  }
}

describe('RateLimitGuard', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-20T00:00:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('未配置限流元数据时直接放行且不创建桶', () => {
    const { guard, getAllAndOverride } = createGuard(undefined)
    const { context } = createContext('10.0.0.1')

    expect(guard.canActivate(context)).toBe(true)
    expect(getAllAndOverride).toHaveBeenCalledWith('taskflow:rate-limit', [
      context.getHandler(),
      context.getClass(),
    ])
    expect((guard as unknown as { buckets: Map<string, unknown> }).buckets.size).toBe(0)
  })

  it('同一 IP 前 2 次通过，第 3 次抛出 429 并设置 Retry-After', () => {
    const { guard } = createGuard(options)
    const { context, response } = createContext('10.0.0.1')

    expect(guard.canActivate(context)).toBe(true)
    expect(guard.canActivate(context)).toBe(true)

    expectTooManyRequests(() => guard.canActivate(context))
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '60')
  })

  it('同一 IP 的不同用户共享计数', () => {
    const { guard } = createGuard(options)
    const first = createContext('10.0.0.1', 'u1')
    const second = createContext('10.0.0.1', 'u2')

    expect(guard.canActivate(first.context)).toBe(true)
    expect(guard.canActivate(second.context)).toBe(true)
    expectTooManyRequests(() => guard.canActivate(first.context))
  })

  it('不同 IP 拥有独立计数，互不影响', () => {
    const { guard } = createGuard(options)
    const first = createContext('10.0.0.1')
    const second = createContext('10.0.0.2')

    expect(guard.canActivate(first.context)).toBe(true)
    expect(guard.canActivate(first.context)).toBe(true)
    expectTooManyRequests(() => guard.canActivate(first.context))

    expect(guard.canActivate(second.context)).toBe(true)
    expect(guard.canActivate(second.context)).toBe(true)
  })

  it('窗口过期后计数重置，该 IP 恢复可调用', () => {
    const { guard } = createGuard(options)
    const { context } = createContext('10.0.0.1')

    expect(guard.canActivate(context)).toBe(true)
    expect(guard.canActivate(context)).toBe(true)
    expectTooManyRequests(() => guard.canActivate(context))

    vi.advanceTimersByTime(60_000)

    expect(guard.canActivate(context)).toBe(true)
    expect(guard.canActivate(context)).toBe(true)
    expectTooManyRequests(() => guard.canActivate(context))
  })

  it('桶数量超过上限时清理已过期桶并保留未过期桶', () => {
    const { guard } = createGuard(options)
    const buckets = (
      guard as unknown as {
        buckets: Map<string, { count: number; resetAt: number }>
      }
    ).buckets
    const now = Date.now()

    buckets.set('member-add:active', { count: 1, resetAt: now + 60_000 })
    for (let i = 0; i <= MAX_RATE_LIMIT_BUCKETS; i += 1) {
      buckets.set(`expired:${i}`, { count: 1, resetAt: now - 1 })
    }
    expect(buckets.size).toBe(MAX_RATE_LIMIT_BUCKETS + 2)

    const { context } = createContext('10.0.0.1')
    expect(guard.canActivate(context)).toBe(true)

    expect(buckets.has('member-add:active')).toBe(true)
    expect(buckets.has('expired:0')).toBe(false)
    expect(buckets.has('member-add:10.0.0.1')).toBe(true)
    expect(buckets.size).toBe(2)
  })
})
