import type { Redis } from 'ioredis'
import { describe, expect, it, vi } from 'vitest'
import {
  CACHE_LOCK_TTL_MS,
  CACHE_LOCK_WAIT_ATTEMPTS,
  CACHE_LOCK_WAIT_INTERVAL_MS,
  CacheService,
  RELEASE_LOCK_SCRIPT,
} from '../../../src/modules/cache/cache.service.js'
import type { RedisService } from '../../../src/modules/redis/redis.service.js'

function redisServiceWith(client: Redis | null): RedisService {
  return {
    enabled: client !== null,
    getClient: () => client,
  } as unknown as RedisService
}

describe('CacheService', () => {
  it('未配置 Redis 时所有操作降级且 getOrSetJson 直接回源', async () => {
    const service = new CacheService(redisServiceWith(null))
    const loader = vi.fn().mockResolvedValue({ v: 1 })

    expect(service.enabled).toBe(false)
    await expect(service.getString('k')).resolves.toBeNull()
    await expect(service.getJson('k')).resolves.toEqual({ found: false })
    await expect(service.setJson('k', { a: 1 }, 30)).resolves.toBe(false)
    await expect(service.del('k')).resolves.toBe(false)
    await expect(service.increment('k')).resolves.toBeNull()
    await expect(service.acquireLock('lock:k', 'token', 1000)).resolves.toBe(false)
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
    const service = new CacheService(redisServiceWith(client))
    const loader = vi.fn().mockResolvedValue('db-value')

    await expect(service.getJson('k')).resolves.toEqual({ found: false })
    await expect(service.setJson('k', { a: 1 }, 30)).resolves.toBe(false)
    await expect(service.increment('k')).resolves.toBeNull()
    await expect(service.acquireLock('lock:k', 'token', 1000)).resolves.toBe(false)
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
    const service = new CacheService(redisServiceWith(client))
    const loader = vi.fn().mockResolvedValue({ ok: true })

    await expect(service.getString('k')).resolves.toBeNull()
    await expect(service.getJson('k')).resolves.toEqual({ found: false })
    await expect(service.setJson('k', { a: 1 }, 30)).resolves.toBe(false)
    await expect(service.del('k')).resolves.toBe(false)
    await expect(service.increment('k')).resolves.toBeNull()
    await expect(service.acquireLock('lock:k', 'token', 1000)).resolves.toBe(false)
    await expect(service.releaseLock('lock:k', 'token')).resolves.toBe(false)
    await expect(
      service.getOrSetJson('k2', 30, loader, { waitIntervalMs: 1, waitAttempts: 1 }),
    ).resolves.toEqual({ ok: true })
    expect(loader).toHaveBeenCalledOnce()

    set.mockResolvedValueOnce(null)
    await expect(service.acquireLock('lock:k', 'token', 1000)).resolves.toBe(false)
    set.mockResolvedValueOnce('OK')
    await expect(service.acquireLock('lock:k', 'token', 1000)).resolves.toBe(true)
  })

  it('缓存值损坏时按未命中处理并删除损坏键', async () => {
    const get = vi.fn().mockResolvedValue('not-json')
    const del = vi.fn().mockResolvedValue(1)
    const client = { status: 'ready', get, del } as unknown as Redis
    const service = new CacheService(redisServiceWith(client))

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
    )
    const loader = vi.fn()
    await expect(service.getOrSetJson('k', 30, loader)).resolves.toEqual({ a: 2 })
    expect(loader).not.toHaveBeenCalled()
    expect(evalFn).toHaveBeenCalledOnce()
  })

  it('getOrSetJson 未拿到锁时轮询缓存；拿到后不调用 loader', async () => {
    const get = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce('{"v":"shared"}')
    const set = vi.fn().mockResolvedValue(null)
    const client = { status: 'ready', get, set, eval: vi.fn() } as unknown as Redis
    const service = new CacheService(redisServiceWith(client))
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
    const service = new CacheService(redisServiceWith(client))
    const loader = vi.fn().mockRejectedValue(new Error('db down'))

    await expect(service.getOrSetJson('k', 30, loader)).rejects.toThrow('db down')
    expect(set).toHaveBeenCalledOnce()
    expect(set).toHaveBeenCalledWith('lock:k', expect.any(String), 'PX', CACHE_LOCK_TTL_MS, 'NX')
    expect(evalFn).toHaveBeenCalledOnce()
    expect(evalFn).toHaveBeenCalledWith(RELEASE_LOCK_SCRIPT, 1, 'lock:k', expect.any(String))
  })
})
