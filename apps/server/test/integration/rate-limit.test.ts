import { createHash } from 'node:crypto'
import { Redis } from 'ioredis'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { RateLimitOptions } from '../../src/common/decorators/rate-limit.decorator.js'
import {
  RATE_LIMIT_COMMAND,
  RateLimitService,
  TOKEN_BUCKET_SCRIPT,
} from '../../src/common/rate-limit/rate-limit.service.js'
import { closeRedisClient } from '../../src/modules/redis/redis.client.js'
import type { RedisService } from '../../src/modules/redis/redis.service.js'
import { clearRedisPrefix, loadTestRedisUrl } from './helpers.js'

const redis = new Redis(loadTestRedisUrl(15))

const service = new RateLimitService({
  getClient: () => redis,
} as unknown as RedisService)
service.onModuleInit()

function consumeMany(options: RateLimitOptions, subject: string, times: number) {
  return Promise.all(Array.from({ length: times }, () => service.consume(options, subject)))
}

beforeAll(async () => {
  await redis.ping()
})

beforeEach(async () => {
  await clearRedisPrefix(redis, 'rate-limit:')
})

afterAll(async () => {
  await clearRedisPrefix(redis, 'rate-limit:')
  await closeRedisClient(redis)
})

describe('RateLimitService 真实 Redis 令牌桶', () => {
  it('突发容量为 limit，超过后拒绝并设置桶 TTL', async () => {
    const options: RateLimitOptions = { name: 'burst', limit: 3, windowMs: 3000 }
    const key = 'rate-limit:burst:10.0.0.1'

    const results = await consumeMany(options, '10.0.0.1', 3)
    expect(results.every((result) => result.allowed)).toBe(true)
    expect(results.every((result) => result.retryAfterSeconds === 0)).toBe(true)
    expect(results.map((result) => result.remaining).sort()).toEqual([0, 1, 2])

    const rejected = await service.consume(options, '10.0.0.1')
    expect(rejected).toMatchObject({ allowed: false, remaining: 0, retryAfterSeconds: 1 })

    const pttl = await redis.pttl(key)
    expect(pttl).toBeGreaterThan(0)
    expect(pttl).toBeLessThanOrEqual(3000)

    // defineCommand 自定义命令挂载在客户端上，脚本经 EVAL 加载后已缓存进 Redis 脚本库
    expect((redis as unknown as Record<string, unknown>)[RATE_LIMIT_COMMAND]).toBeTypeOf('function')
    const scriptSha = createHash('sha1').update(TOKEN_BUCKET_SCRIPT).digest('hex')
    await expect(redis.script('EXISTS', scriptSha)).resolves.toEqual([1])
  })

  it('令牌按 limit/windowMs 匀速补充，等待后可再次消费', async () => {
    const options: RateLimitOptions = { name: 'refill', limit: 2, windowMs: 2000 }

    const results = await consumeMany(options, '10.0.0.2', 2)
    expect(results.every((result) => result.allowed)).toBe(true)
    expect(results.map((result) => result.remaining).sort()).toEqual([0, 1])

    const rejected = await service.consume(options, '10.0.0.2')
    expect(rejected).toMatchObject({ allowed: false, remaining: 0, retryAfterSeconds: 1 })

    await new Promise((resolve) => setTimeout(resolve, 1100))
    const refilled = await service.consume(options, '10.0.0.2')
    expect(refilled).toMatchObject({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
    })

    const rejectedAgain = await service.consume(options, '10.0.0.2')
    expect(rejectedAgain).toMatchObject({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 1,
    })
  })

  it('不同主体拥有独立令牌桶', async () => {
    const options: RateLimitOptions = { name: 'isolation', limit: 1, windowMs: 60_000 }

    await expect(service.consume(options, '10.0.0.3')).resolves.toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
    })

    const rejected = await service.consume(options, '10.0.0.3')
    expect(rejected).toMatchObject({ allowed: false, remaining: 0, retryAfterSeconds: 60 })

    await expect(service.consume(options, '10.0.0.4')).resolves.toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
    })
  })

  it('并发请求由 Lua 脚本串行化，仅放行 limit 个', async () => {
    const options: RateLimitOptions = { name: 'concurrent', limit: 3, windowMs: 5000 }
    const results = await consumeMany(options, '10.0.0.5', 12)
    const allowed = results.filter((result) => result.allowed)
    const rejected = results.filter((result) => !result.allowed)

    expect(allowed).toHaveLength(3)
    expect(rejected).toHaveLength(9)
    expect(allowed.every((result) => result.retryAfterSeconds === 0)).toBe(true)
    expect(allowed.map((result) => result.remaining).sort()).toEqual([0, 1, 2])
    expect(
      rejected.every((result) => result.remaining === 0 && result.retryAfterSeconds >= 1),
    ).toBe(true)
  })

  it('未配置 Redis 时降级为本地令牌桶仍能限流', async () => {
    const fallback = new RateLimitService({
      getClient: () => null,
    } as unknown as RedisService)
    const options: RateLimitOptions = { name: 'fallback', limit: 1, windowMs: 60_000 }

    await expect(fallback.consume(options, '10.0.0.6')).resolves.toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
    })

    await expect(fallback.consume(options, '10.0.0.6')).resolves.toMatchObject({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 60,
    })
  })
})
