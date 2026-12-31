import type { Redis } from 'ioredis'
import { describe, expect, it, vi } from 'vitest'
import {
  CACHE_LOCK_TTL_MS,
  CACHE_LOCK_WAIT_ATTEMPTS,
  CACHE_LOCK_WAIT_INTERVAL_MS,
  CacheService,
  RELEASE_LOCK_SCRIPT,
} from '../../../src/modules/cache/cache.service.js'
import { SingleflightService } from '../../../src/modules/cache/singleflight.service.js'
import type { RedisService } from '../../../src/modules/redis/redis.service.js'

function redisServiceWith(client: Redis | null): RedisService {
  return {
    enabled: client !== null,
    getClient: () => client,
  } as unknown as RedisService
}

function createCacheService(client: Redis | null): CacheService {
  return new CacheService(redisServiceWith(client), new SingleflightService())
}

describe('CacheService', () => {
  it('未配置 Redis 时所有操作降级且 getOrSetJson 直接回源', async () => {
    const service = createCacheService(null)
    const loader = vi.fn().mockResolvedValue({ v: 1 })

    expect(service.enabled).toBe(false)
    await expect(service.getString('k')).resolves.toBeNull()
    await expect(service.getJson('k')).resolves.toEqual({ found: false })
    await expect(service.setJson('k', { a: 1 }, 30)).resolves.toBe(false)
    await expect(service.del('k')).resolves.toBe(false)
    await expect(service.setJsonIfAbsent('k', { a: 1 }, 30)).resolves.toBe(false)
    await expect(service.increment('k')).resolves.toBeNull()
    await expect(service.acquireLock('lock:k', 'token', 1000)).resolves.toBe('unavailable')
    await expect(service.releaseLock('lock:k', 'token')).resolves.toBe(false)
    await expect(service.getOrSetJson('k', 30, loader)).resolves.toEqual({ v: 1 })
    expect(loader).toHaveBeenCalledOnce()
  })

  it('客户端未就绪时不执行 Redis 命令并直接回源', async () => {
    const get = vi.fn()
    const set = vi.fn()
    const evalFn = vi.fn()
    const client = {
      status: 'connecting',
      get,
      set,
      del: vi.fn(),
      incr: vi.fn(),
      eval: evalFn,
    } as unknown as Redis
    const service = createCacheService(client)
    const loader = vi.fn().mockResolvedValue('db-value')

    await expect(service.getJson('k')).resolves.toEqual({ found: false })
    await expect(service.setJson('k', { a: 1 }, 30)).resolves.toBe(false)
    await expect(service.setJsonIfAbsent('k', { a: 1 }, 30)).resolves.toBe(false)
    await expect(service.increment('k')).resolves.toBeNull()
    await expect(service.acquireLock('lock:k', 'token', 1000)).resolves.toBe('unavailable')
    await expect(
      service.getOrSetJson('k', 30, loader, {
        waitIntervalMs: CACHE_LOCK_WAIT_INTERVAL_MS,
        waitAttempts: CACHE_LOCK_WAIT_ATTEMPTS,
      }),
    ).resolves.toBe('db-value')
    expect(loader).toHaveBeenCalledOnce()
    expect(get).not.toHaveBeenCalled()
    expect(set).not.toHaveBeenCalled()
    expect(evalFn).not.toHaveBeenCalled()
  })

  it('Redis 命令抛错时降级不抛出', async () => {
    const error = new Error('redis down')
    const get = vi.fn().mockRejectedValue(error)
    const set = vi.fn().mockRejectedValue(error)
    const del = vi.fn().mockRejectedValue(error)
    const incr = vi.fn().mockRejectedValue(error)
    const evalFn = vi.fn().mockRejectedValue(error)
    const client = {
      status: 'ready',
      get,
      set,
      del,
      incr,
      eval: evalFn,
    } as unknown as Redis
    const service = createCacheService(client)
    const loader = vi.fn().mockResolvedValue({ ok: true })

    await expect(service.getString('k')).resolves.toBeNull()
    await expect(service.getJson('k')).resolves.toEqual({ found: false })
    await expect(service.setJson('k', { a: 1 }, 30)).resolves.toBe(false)
    await expect(service.setJsonIfAbsent('k', { a: 1 }, 30)).resolves.toBe(false)
    await expect(service.del('k')).resolves.toBe(false)
    await expect(service.increment('k')).resolves.toBeNull()
    await expect(service.acquireLock('lock:k', 'token', 1000)).resolves.toBe('unavailable')
    await expect(service.releaseLock('lock:k', 'token')).resolves.toBe(false)
    await expect(
      service.getOrSetJson('k2', 30, loader, { waitIntervalMs: 1, waitAttempts: 1 }),
    ).resolves.toEqual({ ok: true })
    expect(loader).toHaveBeenCalledOnce()

    set.mockResolvedValueOnce(null)
    await expect(service.acquireLock('lock:k', 'token', 1000)).resolves.toBe('contended')
    set.mockResolvedValueOnce('OK')
    await expect(service.acquireLock('lock:k', 'token', 1000)).resolves.toBe('acquired')
  })

  it('getOrSetJson 锁服务不可用时直接回源，不进入轮询等待', async () => {
    const get = vi.fn().mockResolvedValue(null)
    const set = vi.fn().mockRejectedValue(new Error('redis down'))
    const client = { status: 'ready', get, set, eval: vi.fn() } as unknown as Redis
    const service = createCacheService(client)
    const loader = vi.fn().mockResolvedValue({ ok: true })

    await expect(
      service.getOrSetJson('k', 30, loader, { waitIntervalMs: 5000, waitAttempts: 4 }),
    ).resolves.toEqual({ ok: true })
    expect(loader).toHaveBeenCalledOnce()
  })

  it('缓存值损坏时按未命中处理并删除损坏键', async () => {
    const get = vi.fn().mockResolvedValue('not-json')
    const del = vi.fn().mockResolvedValue(1)
    const client = { status: 'ready', get, del } as unknown as Redis
    const service = createCacheService(client)

    await expect(service.getJson('bad')).resolves.toEqual({ found: false })
    expect(del).toHaveBeenCalledWith('bad')
  })

  it('getOrSetJson 命中缓存与双重检查均不调用 loader', async () => {
    const hitGet = vi.fn().mockResolvedValue('{"a":1}')
    const hitSet = vi.fn()
    const hitEval = vi.fn()
    const hitService = new CacheService(
      redisServiceWith({
        status: 'ready',
        get: hitGet,
        set: hitSet,
        eval: hitEval,
      } as unknown as Redis),
      new SingleflightService(),
    )
    const hitLoader = vi.fn()
    await expect(hitService.getOrSetJson('k', 30, hitLoader)).resolves.toEqual({ a: 1 })
    expect(hitLoader).not.toHaveBeenCalled()
    expect(hitSet).not.toHaveBeenCalled()
    expect(hitEval).not.toHaveBeenCalled()

    const get = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce('{"a":2}')
    const set = vi.fn().mockResolvedValue('OK')
    const evalFn = vi.fn().mockResolvedValue(1)
    const service = new CacheService(
      redisServiceWith({ status: 'ready', get, set, eval: evalFn } as unknown as Redis),
      new SingleflightService(),
    )
    const loader = vi.fn()
    await expect(service.getOrSetJson('k', 30, loader)).resolves.toEqual({ a: 2 })
    expect(loader).not.toHaveBeenCalled()
    expect(evalFn).toHaveBeenCalledOnce()
  })

  it('getOrSetJson 缓存命中时不进入 singleflight 且不调用 loader', async () => {
    const get = vi.fn().mockResolvedValue('{"a":1}')
    const client = { status: 'ready', get, set: vi.fn(), eval: vi.fn() } as unknown as Redis
    const singleflight = new SingleflightService()
    const doSpy = vi.spyOn(singleflight, 'do')
    const service = new CacheService(redisServiceWith(client), singleflight)
    const loader = vi.fn()

    await expect(service.getOrSetJson('k', 30, loader)).resolves.toEqual({ a: 1 })
    expect(doSpy).not.toHaveBeenCalled()
    expect(singleflight.inflightCount).toBe(0)
    expect(loader).not.toHaveBeenCalled()
  })

  it('getOrSetJson 缓存命中不等待其他 key 的回源', async () => {
    const get = vi.fn().mockImplementation(async (key: string) => {
      return key === 'hit' ? '{"a":1}' : null
    })
    const client = {
      status: 'ready',
      get,
      set: vi.fn().mockResolvedValue('OK'),
      eval: vi.fn(),
    } as unknown as Redis
    const service = createCacheService(client)
    let releaseSlow!: (value: { done: boolean }) => void
    const slowLoader = vi.fn(
      () =>
        new Promise<{ done: boolean }>((resolve) => {
          releaseSlow = resolve
        }),
    )

    const slow = service.getOrSetJson('slow', 30, slowLoader)
    await vi.waitFor(() => expect(slowLoader).toHaveBeenCalled())

    await expect(service.getOrSetJson('hit', 30, vi.fn())).resolves.toEqual({ a: 1 })
    releaseSlow({ done: true })
    await expect(slow).resolves.toEqual({ done: true })
  })

  it('getOrSetJson 未拿到锁时轮询缓存；拿到后不调用 loader', async () => {
    const get = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce('{"v":"shared"}')
    const set = vi.fn().mockResolvedValue(null)
    const client = { status: 'ready', get, set, eval: vi.fn() } as unknown as Redis
    const service = createCacheService(client)
    const loader = vi.fn()

    await expect(
      service.getOrSetJson('k', 30, loader, { waitIntervalMs: 1, waitAttempts: 3 }),
    ).resolves.toEqual({ v: 'shared' })
    expect(loader).not.toHaveBeenCalled()
  })

  it('getOrSetJson loader 抛错时不写缓存并释放锁', async () => {
    const get = vi.fn().mockResolvedValue(null)
    const set = vi.fn().mockResolvedValue('OK')
    const evalFn = vi.fn().mockResolvedValue(1)
    const client = { status: 'ready', get, set, eval: evalFn } as unknown as Redis
    const service = createCacheService(client)
    const loader = vi.fn().mockRejectedValue(new Error('db down'))

    await expect(service.getOrSetJson('k', 30, loader)).rejects.toThrow('db down')
    expect(set).toHaveBeenCalledOnce()
    expect(set).toHaveBeenCalledWith('lock:k', expect.any(String), 'PX', CACHE_LOCK_TTL_MS, 'NX')
    expect(evalFn).toHaveBeenCalledOnce()
    expect(evalFn).toHaveBeenCalledWith(RELEASE_LOCK_SCRIPT, 1, 'lock:k', expect.any(String))
  })

  it('getOrSetJson 回填缓存时使用 NX 避免覆盖已有缓存', async () => {
    const get = vi.fn().mockResolvedValue(null)
    const set = vi.fn().mockResolvedValue('OK')
    const evalFn = vi.fn().mockResolvedValue(1)
    const client = { status: 'ready', get, set, eval: evalFn } as unknown as Redis
    const service = createCacheService(client)
    const loader = vi.fn().mockResolvedValue({ v: 1 })

    await expect(service.getOrSetJson('k', 30, loader)).resolves.toEqual({ v: 1 })
    expect(set).toHaveBeenNthCalledWith(
      1,
      'lock:k',
      expect.any(String),
      'PX',
      CACHE_LOCK_TTL_MS,
      'NX',
    )
    expect(set).toHaveBeenNthCalledWith(2, 'k', '{"v":1}', 'EX', 30, 'NX')
  })

  it('getOrSetJson 锁过期后被其他实例先回填时不覆盖缓存且仍返回本次结果', async () => {
    const get = vi.fn().mockResolvedValue(null)
    const set = vi.fn().mockResolvedValueOnce('OK').mockResolvedValueOnce(null)
    const evalFn = vi.fn().mockResolvedValue(1)
    const client = { status: 'ready', get, set, eval: evalFn } as unknown as Redis
    const service = createCacheService(client)
    const loader = vi.fn().mockResolvedValue({ v: 'stale' })

    await expect(service.getOrSetJson('k', 30, loader)).resolves.toEqual({ v: 'stale' })
    expect(set).toHaveBeenNthCalledWith(2, 'k', '{"v":"stale"}', 'EX', 30, 'NX')
    expect(evalFn).toHaveBeenCalledOnce()
  })

  it('getOrSetJson 并发同 key 时只执行一次 loader，且不会重复访问 Redis 抢锁', async () => {
    const get = vi.fn().mockResolvedValue(null)
    const set = vi.fn().mockResolvedValue('OK')
    const client = {
      status: 'ready',
      get,
      set,
      eval: vi.fn().mockResolvedValue(1),
    } as unknown as Redis
    const service = createCacheService(client)
    let release!: (value: { v: string }) => void
    let signalStarted!: () => void
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve
    })
    const loader = vi.fn(
      () =>
        new Promise<{ v: string }>((resolve) => {
          release = resolve
          signalStarted()
        }),
    )

    const first = service.getOrSetJson('k', 30, loader, { waitIntervalMs: 1, waitAttempts: 1 })
    const second = service.getOrSetJson('k', 30, loader, { waitIntervalMs: 1, waitAttempts: 1 })
    await started
    release({ v: 'ok' })

    await expect(Promise.all([first, second])).resolves.toEqual([{ v: 'ok' }, { v: 'ok' }])
    expect(loader).toHaveBeenCalledOnce()
    expect(set.mock.calls.filter(([key]) => key === 'lock:k')).toHaveLength(1)
  })

  it('getOrSetJson 并发 loader 失败时所有调用方一起失败，之后可重新回源', async () => {
    const get = vi.fn().mockResolvedValue(null)
    const set = vi.fn().mockResolvedValue('OK')
    const client = {
      status: 'ready',
      get,
      set,
      eval: vi.fn().mockResolvedValue(1),
    } as unknown as Redis
    const service = createCacheService(client)
    let reject!: (error: Error) => void
    let signalStarted!: () => void
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve
    })
    const failingLoader = vi.fn(
      () =>
        new Promise<never>((_, rejectPromise) => {
          reject = rejectPromise
          signalStarted()
        }),
    )

    const first = service.getOrSetJson('k', 30, failingLoader)
    const second = service.getOrSetJson('k', 30, failingLoader)
    const error = new Error('db down')
    await started
    reject(error)

    await expect(first).rejects.toBe(error)
    await expect(second).rejects.toBe(error)
    expect(failingLoader).toHaveBeenCalledOnce()

    const retryLoader = vi.fn().mockResolvedValue({ ok: true })
    await expect(service.getOrSetJson('k', 30, retryLoader)).resolves.toEqual({ ok: true })
    expect(retryLoader).toHaveBeenCalledOnce()
  })

  it('未配置 Redis 时并发同 key 仍合并回源', async () => {
    const service = createCacheService(null)
    let release!: (value: string) => void
    const loader = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          release = resolve
        }),
    )

    const first = service.getOrSetJson('k', 30, loader)
    const second = service.getOrSetJson('k', 30, loader)
    await vi.waitFor(() => expect(loader).toHaveBeenCalled())
    release('db-value')

    await expect(Promise.all([first, second])).resolves.toEqual(['db-value', 'db-value'])
    expect(loader).toHaveBeenCalledOnce()
  })
})
