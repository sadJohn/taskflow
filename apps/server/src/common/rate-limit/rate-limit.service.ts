import { Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import type { Redis } from 'ioredis'
import { RedisService } from '../../modules/redis/redis.service.js'
import type { RateLimitOptions } from '../decorators/rate-limit.decorator.js'

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterSeconds: number
}

export const RATE_LIMIT_KEY_PREFIX = 'rate-limit:'
export const RATE_LIMIT_COMMAND = 'tfRateLimitConsume'
export const MAX_LOCAL_RATE_LIMIT_BUCKETS = 10_000

// defineCommand 在 ioredis 实例上挂载的自定义命令：首次执行发送完整脚本（EVAL），
// 之后每个连接仅发送 40 字节的 SHA1（EVALSHA），遇到 NOSCRIPT 自动回退并重新缓存。
interface RateLimitRedis extends Redis {
  tfRateLimitConsume(key: string, limit: string, windowMs: string): Promise<unknown>
}

/**
 * 令牌桶脚本：单键内原子完成「读取 → 按时间补充 → 消费 / 拒绝 → 写回」。
 * 桶容量等于 limit，每 windowMs 匀速补满 limit 个令牌（即 limit/windowMs 的稳态速率）。
 * 时间基准取 Redis 服务器 TIME，避免多实例时钟漂移导致补充量不一致。
 * ARGV[1] = limit，ARGV[2] = windowMs；返回 { allowed, retryAfterSeconds, remaining }。
 */
export const TOKEN_BUCKET_SCRIPT = `
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])

local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)

local bucket = redis.call('HMGET', key, 'tokens', 'updated_at')
local tokens = tonumber(bucket[1])
local updated_at = tonumber(bucket[2])
if tokens == nil or updated_at == nil then
  tokens = capacity
  updated_at = now
end

local elapsed = now - updated_at
if elapsed < 0 then
  elapsed = 0
end
tokens = math.min(capacity, tokens + elapsed * capacity / window_ms)

local allowed = 0
local retry_after_seconds = 0
if tokens >= 1 then
  tokens = tokens - 1
  allowed = 1
else
  local retry_after_ms = math.ceil((1 - tokens) * window_ms / capacity)
  retry_after_seconds = math.max(1, math.ceil(retry_after_ms / 1000))
end

redis.call('HSET', key, 'tokens', tokens, 'updated_at', now)
redis.call('PEXPIRE', key, window_ms)

return { allowed, retry_after_seconds, math.floor(tokens) }
`

interface LocalBucket {
  tokens: number
  updatedAt: number
  expiresAt: number
}

function parseScriptResult(raw: unknown): RateLimitResult {
  if (!Array.isArray(raw) || raw.length < 3) {
    throw new Error('令牌桶脚本返回值格式非法')
  }
  const allowed = Number(raw[0])
  const retryAfterSeconds = Number(raw[1])
  const remaining = Number(raw[2])
  if (
    (allowed !== 0 && allowed !== 1) ||
    !Number.isFinite(retryAfterSeconds) ||
    retryAfterSeconds < 0 ||
    !Number.isFinite(remaining) ||
    remaining < 0
  ) {
    throw new Error('令牌桶脚本返回值格式非法')
  }
  return {
    allowed: allowed === 1,
    remaining: Math.floor(remaining),
    retryAfterSeconds,
  }
}

@Injectable()
export class RateLimitService implements OnModuleInit {
  private readonly logger = new Logger(RateLimitService.name)
  // Redis 不可用时的降级存储：保证单实例内限流仍然生效，代价是多实例间不共享配额
  private readonly localBuckets = new Map<string, LocalBucket>()

  constructor(private readonly redisService: RedisService) {}

  // RedisService 构造时同步创建唯一客户端实例（未配置 REDIS_URL 时为 null），
  // defineCommand 只给实例挂载命令、不发起网络 IO，连接是否 ready 不影响注册。
  onModuleInit(): void {
    const client = this.redisService.getClient()
    if (!client) return
    client.defineCommand(RATE_LIMIT_COMMAND, {
      numberOfKeys: 1,
      lua: TOKEN_BUCKET_SCRIPT,
    })
  }

  private get redisClient(): Redis | null {
    const client = this.redisService.getClient()
    return client?.status === 'ready' ? client : null
  }

  async consume(options: RateLimitOptions, subject: string): Promise<RateLimitResult> {
    const key = `${RATE_LIMIT_KEY_PREFIX}${options.name}:${subject}`
    const client = this.redisClient
    if (!client) return this.consumeLocal(key, options)

    try {
      const raw = await (client as RateLimitRedis).tfRateLimitConsume(
        key,
        String(options.limit),
        String(options.windowMs),
      )
      return parseScriptResult(raw)
    } catch (error) {
      this.logger.warn(
        { key, err: error instanceof Error ? error : new Error(String(error)) },
        'Redis 令牌桶执行失败，降级为本地令牌桶',
      )
      return this.consumeLocal(key, options)
    }
  }

  private consumeLocal(key: string, options: RateLimitOptions): RateLimitResult {
    const now = Date.now()
    if (this.localBuckets.size > MAX_LOCAL_RATE_LIMIT_BUCKETS) {
      this.pruneLocalBuckets(now)
    }

    const { limit, windowMs } = options
    const existing = this.localBuckets.get(key)
    const bucket =
      existing && now < existing.expiresAt
        ? existing
        : { tokens: limit, updatedAt: now, expiresAt: now + windowMs }

    const elapsed = Math.max(0, now - bucket.updatedAt)
    const tokens = Math.min(limit, bucket.tokens + (elapsed * limit) / windowMs)
    let allowed = false
    let retryAfterSeconds = 0
    if (tokens >= 1) {
      bucket.tokens = tokens - 1
      allowed = true
    } else {
      bucket.tokens = tokens
      retryAfterSeconds = Math.max(1, Math.ceil(((1 - tokens) * windowMs) / limit / 1000))
    }

    bucket.updatedAt = now
    bucket.expiresAt = now + windowMs
    this.localBuckets.set(key, bucket)
    return { allowed, remaining: Math.floor(bucket.tokens), retryAfterSeconds }
  }

  private pruneLocalBuckets(now: number): void {
    for (const [key, bucket] of this.localBuckets) {
      if (now >= bucket.expiresAt) {
        this.localBuckets.delete(key)
      }
    }
    // 仍有超出时按插入顺序淘汰最旧的桶，避免异常流量下本地内存无界增长
    let overflow = this.localBuckets.size - MAX_LOCAL_RATE_LIMIT_BUCKETS
    if (overflow <= 0) return
    for (const key of this.localBuckets.keys()) {
      this.localBuckets.delete(key)
      overflow -= 1
      if (overflow === 0) return
    }
  }
}
