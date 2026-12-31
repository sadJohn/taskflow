import { SetMetadata } from '@nestjs/common'

export const RATE_LIMIT_METADATA_KEY = 'taskflow:rate-limit'

export interface RateLimitOptions {
  name: string
  /** 令牌桶容量（允许的突发请求数），也是每个 windowMs 匀速补充的令牌总数 */
  limit: number
  /** 令牌从空桶补满至容量所需时间（毫秒） */
  windowMs: number
}

export const RateLimit = (options: RateLimitOptions) =>
  SetMetadata(RATE_LIMIT_METADATA_KEY, options)
