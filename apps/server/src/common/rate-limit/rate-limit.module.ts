import { Global, Module } from '@nestjs/common'
import { RateLimitGuard } from '../guards/rate-limit.guard.js'
import { RateLimitService } from './rate-limit.service.js'

// 限流是跨业务模块的基础设施：业务模块通过 @UseGuards(RateLimitGuard) 挂载守卫，
// 统一由本模块提供共享的 RateLimitService（复用全局 RedisService），避免各业务模块重复 provide。
@Global()
@Module({
  providers: [RateLimitService, RateLimitGuard],
  exports: [RateLimitService, RateLimitGuard],
})
export class RateLimitModule {}
