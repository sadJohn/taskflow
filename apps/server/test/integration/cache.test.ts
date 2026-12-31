import { Redis } from 'ioredis'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CacheService } from '../../src/modules/cache/cache.service.js'
import { SingleflightService } from '../../src/modules/cache/singleflight.service.js'
import { closeRedisClient } from '../../src/modules/redis/redis.client.js'
import type { RedisService } from '../../src/modules/redis/redis.service.js'
import { clearRedisPrefix, loadTestRedisUrl } from './helpers.js'

const redis = new Redis(loadTestRedisUrl(14))
const cache = new CacheService(
  {
    enabled: true,
    getClient: () => redis,
  } as unknown as RedisService,
  new SingleflightService(),
)

afterAll(async () => {
  await clearRedisPrefix(redis, 'cache-test:')
  await closeRedisClient(redis)
})

beforeAll(async () => {
  await redis.ping()
})

beforeEach(async () => {
  await clearRedisPrefix(redis, 'cache-test:')
})

describe('CacheService 真实 Redis 基础操作', () => {
  it('字符串 / JSON 读写、null 值、TTL 与删除', async () => {
    await expect(cache.setJson('cache-test:json', { a: 1 }, 30)).resolves.toBe(true)
    await expect(cache.getJson('cache-test:json')).resolves.toEqual({
      found: true,
      value: { a: 1 },
    })
    await expect(cache.getString('cache-test:json')).resolves.toBe('{"a":1}')
    const ttl = await redis.ttl('cache-test:json')
    expect(ttl).toBeGreaterThanOrEqual(1)
    expect(ttl).toBeLessThanOrEqual(30)

    await expect(cache.setJson('cache-test:null', null, 5)).resolves.toBe(true)
    await expect(cache.getJson('cache-test:null')).resolves.toEqual({ found: true, value: null })

    await expect(cache.del('cache-test:json')).resolves.toBe(true)
    await expect(cache.getJson('cache-test:json')).resolves.toEqual({ found: false })
  })

  it('过期时间到期后自动失效', async () => {
    await expect(cache.setJson('cache-test:expire', 'v', 1)).resolves.toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 1100))
    await expect(cache.getJson('cache-test:expire')).resolves.toEqual({ found: false })
  })

  it('increment 原子递增并返回新值', async () => {
    await expect(cache.increment('cache-test:ver')).resolves.toBe(1)
    await expect(cache.increment('cache-test:ver')).resolves.toBe(2)
    await expect(cache.getString('cache-test:ver')).resolves.toBe('2')
  })

  it('SET NX 锁独占与 Lua 仅释放持有者令牌', async () => {
    await expect(cache.acquireLock('cache-test:lock', 'token-a', 5000)).resolves.toBe('acquired')
    await expect(cache.acquireLock('cache-test:lock', 'token-b', 5000)).resolves.toBe('contended')
    await expect(cache.releaseLock('cache-test:lock', 'token-b')).resolves.toBe(false)
    await expect(cache.getString('cache-test:lock')).resolves.toBe('token-a')
    await expect(cache.releaseLock('cache-test:lock', 'token-a')).resolves.toBe(true)
    await expect(cache.acquireLock('cache-test:lock', 'token-b', 5000)).resolves.toBe('acquired')
  })

  it('getOrSetJson 并发回源只执行一次 loader（击穿保护）', async () => {
    let releaseLoader!: (value: { v: string }) => void
    let signalStarted!: () => void
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve
    })
    const loader1 = vi.fn(
      () =>
        new Promise<{ v: string }>((resolve) => {
          releaseLoader = resolve
          signalStarted()
        }),
    )
    const loader2 = vi.fn().mockResolvedValue({ v: 'should-not-run' })

    const first = cache.getOrSetJson('cache-test:hot', 30, loader1)
    await started
    const second = cache.getOrSetJson('cache-test:hot', 30, loader2, {
      waitIntervalMs: 10,
      waitAttempts: 50,
    })
    releaseLoader({ v: 'loaded' })

    await expect(Promise.all([first, second])).resolves.toEqual([{ v: 'loaded' }, { v: 'loaded' }])
    expect(loader2).not.toHaveBeenCalled()
  })

  it('closeRedisClient 可关闭真实就绪连接', async () => {
    const temp = new Redis(loadTestRedisUrl(14))
    await temp.ping()
    await closeRedisClient(temp)
    await vi.waitFor(() => expect(temp.status).toBe('end'))
  })
})
