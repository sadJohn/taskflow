import { Inject, Injectable, Logger, type OnApplicationShutdown, Optional } from '@nestjs/common'
import type { Queue } from 'bullmq'
import type { Pool } from 'pg'
import { KNOWLEDGE_PRODUCER_QUEUE } from '../../modules/ai/knowledge/queue/knowledge-queue.constants.js'
import { DATABASE_POOL } from '../../modules/database/database.constants.js'
import { NOTIFICATION_PRODUCER_QUEUE } from '../../modules/notifications/queue/notification-queue.constants.js'
import { RedisService } from '../../modules/redis/redis.service.js'
import { SCHEDULE_PRODUCER_QUEUE } from '../../modules/schedules/schedule.constants.js'

/**
 * 统一编排应用关闭阶段的资源释放顺序，避免依赖 Nest 按模块注册逆序执行钩子的隐式行为。
 * 此时 Worker 已在 onModuleDestroy 中停止、HTTP 已在 dispose 中排空，
 * 剩余资源按「队列生产者 → Redis 缓存客户端 → 数据库连接池」先软依赖后硬依赖依次关闭。
 */
@Injectable()
export class ShutdownService implements OnApplicationShutdown {
  private readonly logger = new Logger(ShutdownService.name)

  constructor(
    @Optional()
    @Inject(NOTIFICATION_PRODUCER_QUEUE)
    private readonly notificationQueue: Queue | undefined,
    @Optional()
    @Inject(SCHEDULE_PRODUCER_QUEUE)
    private readonly scheduleQueue: Queue | undefined,
    @Optional()
    @Inject(KNOWLEDGE_PRODUCER_QUEUE)
    private readonly knowledgeQueue: Queue | undefined,
    private readonly redisService: RedisService,
    @Inject(DATABASE_POOL) private readonly pool: Pool,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    await this.notificationQueue?.close()
    await this.scheduleQueue?.close()
    await this.knowledgeQueue?.close()
    await this.redisService.close()
    await this.pool.end()
    this.logger.log('数据库连接已关闭')
  }
}
