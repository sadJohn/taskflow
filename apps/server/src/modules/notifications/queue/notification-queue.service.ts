import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common'
import type { Queue } from 'bullmq'
import { DEFAULT_JOB_OPTIONS } from '../../jobs/jobs.constants.js'
import type { NotificationEnqueuer } from './notification-enqueuer.js'
import type { NotificationJobPayload } from './notification-job.schema.js'
import {
  NOTIFICATION_JOB_NAMES,
  NOTIFICATION_PRODUCER_QUEUE,
} from './notification-queue.constants.js'

@Injectable()
export class NotificationQueueService implements NotificationEnqueuer, OnModuleDestroy {
  private readonly logger = new Logger(NotificationQueueService.name)

  constructor(@Inject(NOTIFICATION_PRODUCER_QUEUE) private readonly queue: Queue) {}

  async onModuleDestroy(): Promise<void> {
    await this.queue.close()
  }

  async enqueue(payload: NotificationJobPayload): Promise<boolean> {
    try {
      // 不设置自定义 jobId：失败作业会保留供排查，复用 jobId 会阻止后续扫描重新入队同一 dedupeKey
      await this.queue.add(NOTIFICATION_JOB_NAMES.SendNotification, payload, DEFAULT_JOB_OPTIONS)
      return true
    } catch (error) {
      // 入队失败不能阻断业务主流程；消息丢失风险由 P6.5 评估 Outbox 兜底
      this.logger.warn(
        `通知入队失败 (${payload.type}, recipient=${payload.recipientId}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      )
      return false
    }
  }
}
