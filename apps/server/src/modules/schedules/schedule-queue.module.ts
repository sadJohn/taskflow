import { BullModule } from '@nestjs/bullmq'
import { type DynamicModule, Module } from '@nestjs/common'
import { Queue } from 'bullmq'
import { env } from '../../config/env.js'
import { DatabaseModule } from '../database/database.module.js'
import { IdempotencyModule } from '../idempotency/idempotency.module.js'
import { parseBullProducerConnection } from '../jobs/bull-connection.js'
import { NotificationsModule } from '../notifications/notifications.module.js'
import { DailySummaryService } from './daily-summary/daily-summary.service.js'
import { DueTaskScanService } from './due-task-scan/due-task-scan.service.js'
import { IdempotencyCleanupService } from './idempotency-cleanup/idempotency-cleanup.service.js'
import { JobSchedulerService } from './job-scheduler.service.js'
import { SCHEDULE_PRODUCER_QUEUE, SCHEDULE_QUEUE } from './schedule.constants.js'
import { ScheduleProcessor } from './schedule.processor.js'
import { TaskAttachmentCleanupRepository } from './task-attachment-cleanup/task-attachment-cleanup.repository.js'
import { TaskAttachmentCleanupService } from './task-attachment-cleanup/task-attachment-cleanup.service.js'
import { TaskImageCleanupRepository } from './task-image-cleanup/task-image-cleanup.repository.js'
import { TaskImageCleanupService } from './task-image-cleanup/task-image-cleanup.service.js'

@Module({})
// biome-ignore lint/complexity/noStaticOnlyClass: NestJS 动态模块需通过类上的静态 register() 条件注册
export class ScheduleQueueModule {
  static register(): DynamicModule {
    const redisUrl = env.REDIS_URL
    if (!redisUrl) {
      return { global: true, module: ScheduleQueueModule }
    }

    return {
      global: true,
      module: ScheduleQueueModule,
      imports: [
        BullModule.registerQueue({ name: SCHEDULE_QUEUE }),
        NotificationsModule,
        IdempotencyModule,
        DatabaseModule,
      ],
      providers: [
        {
          provide: SCHEDULE_PRODUCER_QUEUE,
          useFactory: () =>
            new Queue(SCHEDULE_QUEUE, {
              connection: parseBullProducerConnection(redisUrl),
            }),
        },
        DueTaskScanService,
        DailySummaryService,
        IdempotencyCleanupService,
        TaskImageCleanupRepository,
        TaskImageCleanupService,
        TaskAttachmentCleanupRepository,
        TaskAttachmentCleanupService,
        ScheduleProcessor,
        JobSchedulerService,
      ],
    }
  }
}
