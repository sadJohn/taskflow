import { Injectable, Logger } from '@nestjs/common'
import type { Redis } from 'ioredis'
import { ConfigService } from '../../config/config.service.js'
import { closeRedisClient, createRedisClient } from './redis.client.js'

@Injectable()
export class RedisService {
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

  // 由 ShutdownService 在 HTTP 排空与队列生产者关闭后显式调用
  async close(): Promise<void> {
    if (!this.client) return
    await closeRedisClient(this.client)
    this.logger.log('Redis 连接已关闭')
  }
}
