import { Injectable, Logger } from '@nestjs/common'
import type { Redis } from 'ioredis'
import { uuidv7 } from 'uuidv7'
import { RedisService } from '../redis/redis.service.js'

export type CacheReadResult<T> = { found: true; value: T | null } | { found: false }

export const RELEASE_LOCK_SCRIPT = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
end
return 0
`

export const CACHE_LOCK_TTL_MS = 3000
export const CACHE_LOCK_WAIT_INTERVAL_MS = 50
export const CACHE_LOCK_WAIT_ATTEMPTS = 4

interface GetOrSetOptions {
  lockTtlMs?: number
  waitIntervalMs?: number
  waitAttempts?: number
}

@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name)

  constructor(private readonly redisService: RedisService) {}

  get enabled(): boolean {
    return this.redisService.enabled
  }

  private get client(): Redis | null {
    const client = this.redisService.getClient()
    return client?.status === 'ready' ? client : null
  }

  async getString(key: string): Promise<string | null> {
    const client = this.client
    if (!client) return null
    try {
      return await client.get(key)
    } catch (error) {
      this.warn('读取缓存失败', key, error)
      return null
    }
  }

  async getJson<T>(key: string): Promise<CacheReadResult<T>> {
    const raw = await this.getString(key)
    if (raw === null) return { found: false }
    try {
      return { found: true, value: JSON.parse(raw) as T | null }
    } catch (error) {
      this.warn('缓存值解析失败，删除损坏键', key, error)
      await this.del(key)
      return { found: false }
    }
  }

  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<boolean> {
    const client = this.client
    if (!client) return false
    try {
      const result = await client.set(key, JSON.stringify(value), 'EX', ttlSeconds)
      return result === 'OK'
    } catch (error) {
      this.warn('写入缓存失败', key, error)
      return false
    }
  }

  async del(key: string): Promise<boolean> {
    const client = this.client
    if (!client) return false
    try {
      const deleted = await client.del(key)
      return deleted > 0
    } catch (error) {
      this.warn('删除缓存失败', key, error)
      return false
    }
  }

  async increment(key: string): Promise<number | null> {
    const client = this.client
    if (!client) return null
    try {
      return await client.incr(key)
    } catch (error) {
      this.warn('递增缓存版本失败', key, error)
      return null
    }
  }

  async acquireLock(key: string, token: string, ttlMs: number): Promise<boolean> {
    const client = this.client
    if (!client) return false
    try {
      const result = await client.set(key, token, 'PX', ttlMs, 'NX')
      return result === 'OK'
    } catch (error) {
      this.warn('获取缓存锁失败', key, error)
      return false
    }
  }

  async releaseLock(key: string, token: string): Promise<boolean> {
    const client = this.client
    if (!client) return false
    try {
      // Lua 比较令牌后删除，避免误删其他请求已重新获取的锁
      const result = await client.eval(RELEASE_LOCK_SCRIPT, 1, key, token)
      return Number(result) === 1
    } catch (error) {
      this.warn('释放缓存锁失败', key, error)
      return false
    }
  }

  async getOrSetJson<T>(
    key: string,
    ttlSeconds: number | ((value: T) => number),
    loader: () => Promise<T>,
    options?: GetOrSetOptions,
  ): Promise<T> {
    if (!this.enabled) return loader()

    const cached = await this.getJson<T>(key)
    if (cached.found) return cached.value as T

    const lockKey = `lock:${key}`
    const token = uuidv7()
    const lockTtlMs = options?.lockTtlMs ?? CACHE_LOCK_TTL_MS
    const acquired = await this.acquireLock(lockKey, token, lockTtlMs)

    if (acquired) {
      try {
        const rechecked = await this.getJson<T>(key)
        if (rechecked.found) return rechecked.value as T

        const value = await loader()
        const ttl = typeof ttlSeconds === 'function' ? ttlSeconds(value) : ttlSeconds
        await this.setJson(key, value, ttl)
        return value
      } finally {
        await this.releaseLock(lockKey, token)
      }
    }

    if (this.client === null) return loader()

    const waitIntervalMs = options?.waitIntervalMs ?? CACHE_LOCK_WAIT_INTERVAL_MS
    const waitAttempts = options?.waitAttempts ?? CACHE_LOCK_WAIT_ATTEMPTS
    for (let attempt = 0; attempt < waitAttempts; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, waitIntervalMs))
      const waited = await this.getJson<T>(key)
      if (waited.found) return waited.value as T
    }

    // 未拿到锁且等待后仍无缓存，直接回源但不写缓存，避免锁外重复回填
    return loader()
  }

  private warn(action: string, key: string, error: unknown): void {
    this.logger.warn(
      { key, err: error instanceof Error ? error : new Error(String(error)) },
      action,
    )
  }
}
