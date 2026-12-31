import type { Redis } from 'ioredis'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RateLimitOptions } from '../../../src/common/decorators/rate-limit.decorator.js'
import {
  MAX_LOCAL_RATE_LIMIT_BUCKETS,
  RATE_LIMIT_COMMAND,
  RateLimitService,
  TOKEN_BUCKET_SCRIPT,
} from '../../../src/common/rate-limit/rate-limit.service.js'
import type { RedisService } from '../../../src/modules/redis/redis.service.js'

const options: RateLimitOptions = { name: 'member-add', limit: 2, windowMs: 60_000 }

interface LocalBucket {
  tokens: number
  updatedAt: number
  expiresAt: number
}

interface FakeRedis {
  client: Redis
  command: ReturnType<typeof vi.fn>
  defineCommand: ReturnType<typeof vi.fn>
}

function redisServiceWith(client: Redis | null): RedisService {
  return { getClient: () => client } as unknown as RedisService
}

// 模拟 ioredis 的 defineCommand：注册时把自定义命令挂到实例上，返回该命令的 spy
function buildClient(status: string, command: ReturnType<typeof vi.fn>): FakeRedis {
  const client: Record<string, unknown> = { status }
  const defineCommand = vi.fn(
    (name: string, _definition: { lua: string; numberOfKeys?: number }) => {
      client[name] = command
    },
  )
  client.defineCommand = defineCommand
  return { client: client as unknown as Redis, command, defineCommand }
}

function readyClientWith(result: unknown): FakeRedis {
  return buildClient('ready', vi.fn().mockResolvedValue(result))
}

function readyClientRejecting(error: Error): FakeRedis {
  return buildClient('ready', vi.fn().mockRejectedValue(error))
}

// 模拟 Nest 启动生命周期：构造后调用 onModuleInit 注册自定义命令
function createService(client: Redis | null): RateLimitService {
  const service = new RateLimitService(redisServiceWith(client))
  service.onModuleInit()
  return service
}

describe('RateLimitService', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-31T00:00:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('onModuleInit 只注册一次自定义命令，消费时以自定义命令原子扣减令牌', async () => {
    const { client, command, defineCommand } = readyClientWith([1, 0, 1])
    const service = createService(client)

    expect(defineCommand).toHaveBeenCalledOnce()
    expect(defineCommand).toHaveBeenCalledWith(RATE_LIMIT_COMMAND, {
      numberOfKeys: 1,
      lua: TOKEN_BUCKET_SCRIPT,
    })

    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: true,
      remaining: 1,
      retryAfterSeconds: 0,
    })
    expect(command).toHaveBeenCalledWith('rate-limit:member-add:10.0.0.1', '2', '60000')

    await service.consume(options, '10.0.0.1')
    expect(defineCommand).toHaveBeenCalledOnce()
    expect(command).toHaveBeenCalledTimes(2)
  })

  it('Redis 判定拒绝时透传剩余令牌数与 Retry-After 秒数', async () => {
    const { client, command } = readyClientWith([0, 30, 0])
    const service = createService(client)

    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 30,
    })
    expect(command).toHaveBeenCalledOnce()
  })

  it('Redis 返回非法结果时降级为本地令牌桶', async () => {
    const { client, command } = readyClientWith('unexpected')
    const service = createService(client)

    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: true,
      remaining: 1,
      retryAfterSeconds: 0,
    })
    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
    })
    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 30,
    })
    expect(command).toHaveBeenCalledTimes(3)
  })

  it('Redis 命令抛错时降级为本地令牌桶并继续限流', async () => {
    const { client } = readyClientRejecting(new Error('redis down'))
    const service = createService(client)

    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: true,
      remaining: 1,
      retryAfterSeconds: 0,
    })
    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
    })
    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 30,
    })
  })

  it('客户端未就绪时不调用 Redis 命令，直接走本地令牌桶', async () => {
    const { client, command, defineCommand } = buildClient(
      'connecting',
      vi.fn().mockResolvedValue([1, 0, 1]),
    )
    const service = createService(client)

    // 注册不依赖连接状态；但未 ready 时消费不会调用 Redis
    expect(defineCommand).toHaveBeenCalledOnce()

    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: true,
      remaining: 1,
      retryAfterSeconds: 0,
    })
    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
    })
    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 30,
    })
    expect(command).not.toHaveBeenCalled()
  })

  it('未配置 Redis 时 onModuleInit 跳过注册，本地令牌桶按 limit/windowMs 匀速补充', async () => {
    const service = createService(null)

    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: true,
      remaining: 1,
      retryAfterSeconds: 0,
    })
    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
    })
    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 30,
    })

    // 2 个令牌 / 60s：15s 补 0.5 个，仍不足 1 个
    vi.advanceTimersByTime(15_000)
    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 15,
    })

    // 再等 15s 累计补满 1 个令牌，恢复一次调用
    vi.advanceTimersByTime(15_000)
    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
    })
    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 30,
    })
  })

  it('本地令牌桶不同主体互相隔离', async () => {
    const service = createService(null)

    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: true,
      remaining: 1,
      retryAfterSeconds: 0,
    })
    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
    })
    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 30,
    })

    await expect(service.consume(options, '10.0.0.2')).resolves.toEqual({
      allowed: true,
      remaining: 1,
      retryAfterSeconds: 0,
    })
    await expect(service.consume(options, '10.0.0.2')).resolves.toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
    })
  })

  it('本地桶数量超过上限时清理已过期桶并保留未过期桶', async () => {
    const service = createService(null)
    const localBuckets = (service as unknown as { localBuckets: Map<string, LocalBucket> })
      .localBuckets
    const now = Date.now()

    localBuckets.set('rate-limit:member-add:active', {
      tokens: 1,
      updatedAt: now,
      expiresAt: now + 60_000,
    })
    for (let i = 0; i <= MAX_LOCAL_RATE_LIMIT_BUCKETS; i += 1) {
      localBuckets.set(`rate-limit:expired:${i}`, {
        tokens: 1,
        updatedAt: now - 60_000,
        expiresAt: now - 1,
      })
    }
    expect(localBuckets.size).toBe(MAX_LOCAL_RATE_LIMIT_BUCKETS + 2)

    await expect(service.consume(options, '10.0.0.1')).resolves.toEqual({
      allowed: true,
      remaining: 1,
      retryAfterSeconds: 0,
    })

    expect(localBuckets.has('rate-limit:member-add:active')).toBe(true)
    expect(localBuckets.has('rate-limit:expired:0')).toBe(false)
    expect(localBuckets.has('rate-limit:member-add:10.0.0.1')).toBe(true)
    expect(localBuckets.size).toBe(2)
  })
})
