import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common'
import type { Queue } from 'bullmq'
import { DEFAULT_JOB_OPTIONS } from '../jobs/jobs.constants.js'
import {
  DAILY_SUMMARY_PATTERN,
  DAILY_SUMMARY_TZ,
  DUE_TASK_SCAN_INTERVAL_MS,
  IDEMPOTENCY_CLEANUP_PATTERN,
  OUTBOX_RELAY_INTERVAL_MS,
  SCHEDULE_JOB_NAMES,
  SCHEDULE_PRODUCER_QUEUE,
  SCHEDULER_IDS,
  TASK_ATTACHMENT_CLEANUP_PATTERN,
  TASK_IMAGE_CLEANUP_PATTERN,
} from './schedule.constants.js'

@Injectable()
export class JobSchedulerService implements OnApplicationBootstrap {
  private readonly logger = new Logger(JobSchedulerService.name)

  constructor(@Inject(SCHEDULE_PRODUCER_QUEUE) private readonly queue: Queue) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      // upsert 同一固定 id：服务重启或多实例启动重复注册只保留一个调度器
      await this.queue.upsertJobScheduler(
        SCHEDULER_IDS.DueTaskScan,
        { every: DUE_TASK_SCAN_INTERVAL_MS },
        { name: SCHEDULE_JOB_NAMES.DueTaskScan, opts: DEFAULT_JOB_OPTIONS },
      )
      await this.queue.upsertJobScheduler(
        SCHEDULER_IDS.DailySummary,
        { pattern: DAILY_SUMMARY_PATTERN, tz: DAILY_SUMMARY_TZ },
        { name: SCHEDULE_JOB_NAMES.DailySummary, opts: DEFAULT_JOB_OPTIONS },
      )
      await this.queue.upsertJobScheduler(
        SCHEDULER_IDS.IdempotencyCleanup,
        { pattern: IDEMPOTENCY_CLEANUP_PATTERN, tz: DAILY_SUMMARY_TZ },
        { name: SCHEDULE_JOB_NAMES.IdempotencyCleanup, opts: DEFAULT_JOB_OPTIONS },
      )
      await this.queue.upsertJobScheduler(
        SCHEDULER_IDS.OutboxRelay,
        { every: OUTBOX_RELAY_INTERVAL_MS },
        { name: SCHEDULE_JOB_NAMES.OutboxRelay, opts: DEFAULT_JOB_OPTIONS },
      )
      await this.queue.upsertJobScheduler(
        SCHEDULER_IDS.TaskImageCleanup,
        { pattern: TASK_IMAGE_CLEANUP_PATTERN, tz: DAILY_SUMMARY_TZ },
        { name: SCHEDULE_JOB_NAMES.TaskImageCleanup, opts: DEFAULT_JOB_OPTIONS },
      )
      await this.queue.upsertJobScheduler(
        SCHEDULER_IDS.TaskAttachmentCleanup,
        { pattern: TASK_ATTACHMENT_CLEANUP_PATTERN, tz: DAILY_SUMMARY_TZ },
        { name: SCHEDULE_JOB_NAMES.TaskAttachmentCleanup, opts: DEFAULT_JOB_OPTIONS },
      )
      this.logger.log('定时任务调度器已注册')
    } catch (error) {
      // 调度器注册失败不阻断应用启动；扫描窗口（逾期回看 24h）可在恢复后补偿漏扫
      this.logger.warn(
        { err: error instanceof Error ? error : new Error(String(error)) },
        '定时任务调度器注册失败',
      )
    }
  }
}
