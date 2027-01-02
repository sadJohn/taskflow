import { Module } from '@nestjs/common'
import { RedisModule } from '../redis/redis.module.js'
import { CacheService } from './cache.service.js'
import { CacheHelperService } from './cache-helper.service.js'
import { DashboardCacheService } from './dashboard-cache.service.js'
import { SingleflightService } from './singleflight.service.js'
import { TaskCacheService } from './task-cache.service.js'

@Module({
  imports: [RedisModule],
  providers: [
    CacheHelperService,
    CacheService,
    TaskCacheService,
    DashboardCacheService,
    SingleflightService,
  ],
  exports: [
    CacheHelperService,
    CacheService,
    TaskCacheService,
    DashboardCacheService,
    SingleflightService,
  ],
})
export class CacheModule {}
