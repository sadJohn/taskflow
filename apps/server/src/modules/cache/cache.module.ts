import { Module } from '@nestjs/common'
import { RedisModule } from '../redis/redis.module.js'
import { CacheService } from './cache.service.js'
import { SingleflightService } from './singleflight.service.js'
import { TaskCacheService } from './task-cache.service.js'

@Module({
  imports: [RedisModule],
  providers: [CacheService, TaskCacheService, SingleflightService],
  exports: [CacheService, TaskCacheService, SingleflightService],
})
export class CacheModule {}
