import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { NodeResponse } from '@nestjs/platform-node'
import { ErrorCode, MessageKey } from '@repo/shared'
import type { AuthenticatedRequest } from '../decorators/current-user.decorators.js'
import {
  RATE_LIMIT_METADATA_KEY,
  type RateLimitOptions,
} from '../decorators/rate-limit.decorator.js'
import { BusinessException } from '../exceptions/business.exception.js'

interface RateLimitBucket {
  count: number
  resetAt: number
}

export const MAX_RATE_LIMIT_BUCKETS = 10_000

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, RateLimitBucket>()

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const options = this.reflector.getAllAndOverride<RateLimitOptions | undefined>(
      RATE_LIMIT_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    )
    if (!options) return true

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>()
    const subject = request.user?.id ?? 'anonymous'
    const now = Date.now()
    if (this.buckets.size > MAX_RATE_LIMIT_BUCKETS) {
      this.pruneExpired(now)
    }

    const bucketKey = `${options.name}:${subject}`
    const existing = this.buckets.get(bucketKey)
    const bucket =
      existing && now < existing.resetAt ? existing : { count: 0, resetAt: now + options.windowMs }

    if (bucket.count >= options.limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
      context
        .switchToHttp()
        .getResponse<NodeResponse>()
        .setHeader('Retry-After', String(retryAfterSeconds))
      this.buckets.set(bucketKey, bucket)
      throw new BusinessException(
        ErrorCode.TooManyRequests,
        MessageKey.TooManyRequests,
        undefined,
        HttpStatus.TOO_MANY_REQUESTS,
      )
    }

    bucket.count += 1
    this.buckets.set(bucketKey, bucket)
    return true
  }

  private pruneExpired(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (now >= bucket.resetAt) {
        this.buckets.delete(key)
      }
    }
  }
}
