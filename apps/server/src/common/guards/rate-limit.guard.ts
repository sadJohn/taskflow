import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node'
import { ErrorCode } from '@repo/shared'
import {
  RATE_LIMIT_METADATA_KEY,
  type RateLimitOptions,
} from '../decorators/rate-limit.decorator.js'
import { BusinessException } from '../exceptions/business.exception.js'
import { RateLimitService } from '../rate-limit/rate-limit.service.js'

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rateLimitService: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.reflector.getAllAndOverride<RateLimitOptions | undefined>(
      RATE_LIMIT_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    )
    if (!options) return true

    const request = context.switchToHttp().getRequest<NodeRequest>()
    // 按客户端 IP 限流：生产经 Caddy 反代时由 NodeAdapter 的 trustProxy 解析 X-Forwarded-For 得到真实客户端地址
    const subject = request.ip ?? 'unknown'
    const result = await this.rateLimitService.consume(options, subject)
    const response = context.switchToHttp().getResponse<NodeResponse>()

    // 令牌桶以 limit 为容量、windowMs 补满：按当前剩余令牌估算补满（配额重置）所需秒数
    const resetSeconds = Math.max(
      1,
      Math.ceil(
        (Math.max(0, options.limit - result.remaining) * options.windowMs) / options.limit / 1000,
      ),
    )
    response.setHeader('RateLimit-Limit', String(options.limit))
    response.setHeader('RateLimit-Remaining', String(result.remaining))
    response.setHeader('RateLimit-Reset', String(resetSeconds))

    if (!result.allowed) {
      response.setHeader('Retry-After', String(result.retryAfterSeconds))
      throw new BusinessException(ErrorCode.TooManyRequests)
    }

    return true
  }
}
