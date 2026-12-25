import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq'
import { Logger } from '@nestjs/common'
import { type Job, UnrecoverableError } from 'bullmq'
import { PinoLogger } from 'nestjs-pino'
import { resolveJobRequestId, runWithLogContext } from '../../common/logging/request-context.js'
import { withJobTimeout } from '../jobs/job-timeout.js'
import { NotificationOutboxService } from '../notifications/outbox/notification-outbox.service.js'
import { DailySummaryService } from './daily-summary.service.js'
import { DueTaskScanService } from './due-task-scan.service.js'
import { IdempotencyCleanupService } from './idempotency-cleanup.service.js'
import {
  SCHEDULE_JOB_NAMES,
  SCHEDULE_QUEUE,
  SCHEDULED_JOB_TIMEOUT_MS,
} from './schedule.constants.js'

@Processor(SCHEDULE_QUEUE, { concurrency: 1 })
export class ScheduleProcessor extends WorkerHost {
  private readonly logger = new Logger(ScheduleProcessor.name)

  constructor(
    private readonly dueTaskScan: DueTaskScanService,
    private readonly dailySummary: DailySummaryService,
    private readonly idempotencyCleanup: IdempotencyCleanupService,
    private readonly outbox: NotificationOutboxService,
    private readonly pinoLogger: PinoLogger,
  ) {
    super()
  }

  async process(job: Job): Promise<void> {
    return runWithLogContext(this.pinoLogger, resolveJobRequestId(job), () => this.processJob(job))
  }

  private async processJob(job: Job): Promise<void> {
    const label = `schedule job ${job.id ?? 'unknown'} (${job.name})`
    switch (job.name) {
      case SCHEDULE_JOB_NAMES.DueTaskScan:
        await withJobTimeout(this.dueTaskScan.run(new Date()), SCHEDULED_JOB_TIMEOUT_MS, label)
        return
      case SCHEDULE_JOB_NAMES.DailySummary: {
        const jobTime = new Date(job.timestamp)
        const date = jobTime.toISOString().slice(0, 10)
        await withJobTimeout(this.dailySummary.run(jobTime, date), SCHEDULED_JOB_TIMEOUT_MS, label)
        return
      }
      case SCHEDULE_JOB_NAMES.IdempotencyCleanup:
        await withJobTimeout(
          this.idempotencyCleanup.run(new Date()),
          SCHEDULED_JOB_TIMEOUT_MS,
          label,
        )
        return
      case SCHEDULE_JOB_NAMES.OutboxRelay:
        await withJobTimeout(this.outbox.flushPending(), SCHEDULED_JOB_TIMEOUT_MS, label)
        return
      default:
        throw new UnrecoverableError(`未知定时作业名称: ${job.name}`)
    }
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job, error: Error): void {
    runWithLogContext(this.pinoLogger, resolveJobRequestId(job), () => {
      this.logger.warn(
        {
          jobId: job.id ?? 'unknown',
          name: job.name,
          attemptsMade: job.attemptsMade,
          attempts: job.opts.attempts ?? 'unknown',
          err: error,
        },
        '定时作业失败',
      )
    })
  }
}
