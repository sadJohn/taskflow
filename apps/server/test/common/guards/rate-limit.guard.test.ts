import { type ExecutionContext, HttpStatus } from '@nestjs/common'
import type { Reflector } from '@nestjs/core'
import { ErrorCode, MessageKey } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import type { RateLimitOptions } from '../../../src/common/decorators/rate-limit.decorator.js'
import { BusinessException } from '../../../src/common/exceptions/business.exception.js'
import { RateLimitGuard } from '../../../src/common/guards/rate-limit.guard.js'
import type {
  RateLimitResult,
  RateLimitService,
} from '../../../src/common/rate-limit/rate-limit.service.js'

const options: RateLimitOptions = { name: 'member-add', limit: 2, windowMs: 60_000 }

interface MockResponse {
  setHeader: ReturnType<typeof vi.fn>
}

function createContext(
  ip: string | undefined,
  userId?: string,
): { context: ExecutionContext; response: MockResponse } {
  const response: MockResponse = { setHeader: vi.fn() }
  const request = {
    ...(ip !== undefined ? { ip } : {}),
    ...(userId ? { user: { id: userId } } : {}),
  }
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

function createGuard(
  configured: RateLimitOptions | undefined,
  result: RateLimitResult = { allowed: true, remaining: 1, retryAfterSeconds: 0 },
) {
  const getAllAndOverride = vi.fn().mockReturnValue(configured)
  const consume = vi.fn().mockResolvedValue(result)
  const reflector = { getAllAndOverride } as unknown as Reflector
  const rateLimitService = { consume } as unknown as RateLimitService
  return { guard: new RateLimitGuard(reflector, rateLimitService), getAllAndOverride, consume }
}

async function expectTooManyRequests(fn: () => Promise<unknown>): Promise<BusinessException> {
  try {
    await fn()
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
  it('未配置限流元数据时直接放行且不调用令牌桶', async () => {
    const { guard, getAllAndOverride, consume } = createGuard(undefined)
    const { context } = createContext('10.0.0.1')

    await expect(guard.canActivate(context)).resolves.toBe(true)
    expect(getAllAndOverride).toHaveBeenCalledWith('taskflow:rate-limit', [
      context.getHandler(),
      context.getClass(),
    ])
    expect(consume).not.toHaveBeenCalled()
  })

  it('令牌桶放行时以接口名与客户端 IP 为限流主体，并返回额度响应头', async () => {
    const { guard, consume } = createGuard(options)
    const { context, response } = createContext('10.0.0.1')

    await expect(guard.canActivate(context)).resolves.toBe(true)
    expect(consume).toHaveBeenCalledWith(options, '10.0.0.1')
    expect(response.setHeader).toHaveBeenCalledWith('RateLimit-Limit', '2')
    expect(response.setHeader).toHaveBeenCalledWith('RateLimit-Remaining', '1')
    // 2 个令牌 / 60s，剩余 1 个：补满需 30s
    expect(response.setHeader).toHaveBeenCalledWith('RateLimit-Reset', '30')
    expect(response.setHeader).not.toHaveBeenCalledWith('Retry-After', expect.anything())
  })

  it('RateLimit-Reset 按剩余令牌与补充速率向上取整到秒', async () => {
    const { guard } = createGuard(
      { name: 'other', limit: 3, windowMs: 10_000 },
      { allowed: true, remaining: 2, retryAfterSeconds: 0 },
    )
    const { context, response } = createContext('10.0.0.1')

    await guard.canActivate(context)
    expect(response.setHeader).toHaveBeenCalledWith('RateLimit-Limit', '3')
    expect(response.setHeader).toHaveBeenCalledWith('RateLimit-Remaining', '2')
    // 补 1 个令牌需 10000 / 3 ≈ 3.34s，向上取整为 4s
    expect(response.setHeader).toHaveBeenCalledWith('RateLimit-Reset', '4')
  })

  it('同一 IP 的不同用户共享限流主体（按 IP 而非用户计数）', async () => {
    const { guard, consume } = createGuard(options)
    const first = createContext('10.0.0.1', 'u1')
    const second = createContext('10.0.0.1', 'u2')

    await guard.canActivate(first.context)
    await guard.canActivate(second.context)
    expect(consume).toHaveBeenNthCalledWith(1, options, '10.0.0.1')
    expect(consume).toHaveBeenNthCalledWith(2, options, '10.0.0.1')
  })

  it('请求缺少 IP 时以 unknown 作为限流主体', async () => {
    const { guard, consume } = createGuard(options)
    const { context } = createContext(undefined)

    await expect(guard.canActivate(context)).resolves.toBe(true)
    expect(consume).toHaveBeenCalledWith(options, 'unknown')
  })

  it('令牌桶拒绝时抛出 429，返回额度响应头并透传 Retry-After 秒数', async () => {
    const { guard } = createGuard(options, {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 42,
    })
    const { context, response } = createContext('10.0.0.1')

    await expectTooManyRequests(() => guard.canActivate(context))
    expect(response.setHeader).toHaveBeenCalledWith('RateLimit-Limit', '2')
    expect(response.setHeader).toHaveBeenCalledWith('RateLimit-Remaining', '0')
    expect(response.setHeader).toHaveBeenCalledWith('RateLimit-Reset', '60')
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '42')
  })
})
