import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common'
import type { Redis } from 'ioredis'
import { ConfigService } from '../../config/config.service.js'
import { closeRedisClient, createRedisClient } from './redis.client.js'

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name)
  private readonly client: Redis | null

  constructor(config: ConfigService) {
    const url = config.get('REDIS_URL')
    this.client = url ? createRedisClient(url) : null
  }

  get enabled(): boolean {
    return this.client !== null
  }

  get isReady(): boolean {
    return this.client?.status === 'ready'
  }

  getClient(): Redis | null {
    return this.client
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.client) return
    await closeRedisClient(this.client)
    this.logger.log('Redis 连接已关闭')
  }
}
