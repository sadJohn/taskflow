import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common'
import type { Redis } from 'ioredis'
import { ConfigService } from '../../config/config.service.js'
import { closeRedisClient, createRedisClient } from './redis.client.js'

@Injectable()
export class RedisService implements OnApplicationShutdown {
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

  async ping(): Promise<boolean> {
    if (!this.client) return false
    try {
      return (await this.client.ping()) === 'PONG'
    } catch {
      return false
    }
  }

  // 连接必须晚于 HTTP 排空关闭：onModuleDestroy 早于 httpServer.close()，
  // 此时在途请求仍会访问 Redis，提前断开会让它们失败
  async onApplicationShutdown(): Promise<void> {
    if (!this.client) return
    await closeRedisClient(this.client)
    this.logger.log('Redis 连接已关闭')
  }
}
