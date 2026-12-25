import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq'
import { Logger } from '@nestjs/common'
import { notificationJobPayloadSchema } from '@repo/shared'
import { type Job, UnrecoverableError } from 'bullmq'
import { PinoLogger } from 'nestjs-pino'
import { resolveJobRequestId, runWithLogContext } from '../../../common/logging/request-context.js'
import { withJobTimeout } from '../../jobs/job-timeout.js'
import { JOB_TIMEOUT_MS } from '../../jobs/jobs.constants.js'
import { NotificationRealtimeGateway } from '../../realtime/notification-realtime.gateway.js'
import { NotificationService } from '../notification.service.js'
import { NotificationJobRepository } from '../notification-job.repository.js'
import { isNotificationRelevant } from '../notification-relevance.js'
import {
  NOTIFICATION_JOB_NAMES,
  NOTIFICATION_QUEUE,
  NOTIFICATION_WORKER_OPTIONS,
} from './notification-queue.constants.js'

@Processor(NOTIFICATION_QUEUE, NOTIFICATION_WORKER_OPTIONS)
export class NotificationProcessor extends WorkerHost {
  private readonly logger = new Logger(NotificationProcessor.name)

  constructor(
    private readonly notifications: NotificationService,
    private readonly jobRepository: NotificationJobRepository,
    private readonly realtime: NotificationRealtimeGateway,
    private readonly pinoLogger: PinoLogger,
  ) {
    super()
  }

  async process(job: Job): Promise<void> {
    return runWithLogContext(this.pinoLogger, resolveJobRequestId(job), () => this.processJob(job))
  }

  private async processJob(job: Job): Promise<void> {
    if (job.name !== NOTIFICATION_JOB_NAMES.SendNotification) {
      throw new UnrecoverableError(`未知通知作业名称: ${job.name}`)
    }

    const parsed = notificationJobPayloadSchema.safeParse(job.data)
    if (!parsed.success) {
      throw new UnrecoverableError(`通知负载非法: ${parsed.error.message}`)
    }
    const payload = parsed.data

    const task =
      payload.taskId === null ? null : await this.jobRepository.findTaskState(payload.taskId)
    if (!isNotificationRelevant(payload, task)) {
      throw new UnrecoverableError(
        `通知已失效 (type=${payload.type}, taskId=${payload.taskId ?? 'null'})`,
      )
    }

    const created = await withJobTimeout(
      this.notifications.create(payload),
      JOB_TIMEOUT_MS,
      `notification job ${job.id ?? 'unknown'}`,
    )
    if (!created) {
      // 重复投递由 (user_id, dedupe_key) 唯一约束兜底，跳过而非报错
      this.logger.debug(
        `通知已存在，跳过写入 (type=${payload.type}, recipient=${payload.recipientId})`,
      )
      return
    }
    try {
      this.realtime.publishNotification(payload.recipientId, created)
    } catch (error) {
      // 实时推送是旁路能力：通知已落库，推送失败不得让作业失败重试并重复写库
      this.logger.warn(
        `通知实时推送失败 (type=${created.type}, recipient=${payload.recipientId}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      )
    }
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job, error: Error): void {
    runWithLogContext(this.pinoLogger, resolveJobRequestId(job), () => {
      this.logger.warn(
        `通知作业失败 (jobId=${job.id ?? 'unknown'}, attemptsMade=${job.attemptsMade}, attempts=${job.opts.attempts ?? 'unknown'}, error=${error.message})`,
      )
    })
  }
}
