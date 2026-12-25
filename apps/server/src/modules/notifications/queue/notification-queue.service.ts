import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common'
import type { NotificationJobPayload } from '@repo/shared'
import type { Queue } from 'bullmq'
import { getRequestId } from '../../../common/logging/request-context.js'
import { DEFAULT_JOB_OPTIONS } from '../../jobs/jobs.constants.js'
import type { NotificationEnqueuer } from './notification-enqueuer.js'
import {
  NOTIFICATION_JOB_NAMES,
  NOTIFICATION_PRODUCER_QUEUE,
} from './notification-queue.constants.js'

@Injectable()
export class NotificationQueueService implements NotificationEnqueuer, OnApplicationShutdown {
  private readonly logger = new Logger(NotificationQueueService.name)

  constructor(@Inject(NOTIFICATION_PRODUCER_QUEUE) private readonly queue: Queue) {}

  // 生产者队列必须晚于 HTTP 排空关闭：事务提交后的即时发布依赖它，
  // 在途请求还没结束时关掉会让入队失败并留下 failed 的 outbox 记录
  async onApplicationShutdown(): Promise<void> {
    await this.queue.close()
  }

  async enqueue(payload: NotificationJobPayload): Promise<boolean> {
    try {
      // 定时扫描等无 HTTP 请求的调用方从当前上下文继承 requestId；已有来源 requestId 的负载保持不变
      const requestId = payload.requestId ?? getRequestId()
      const jobPayload = requestId === undefined ? payload : { ...payload, requestId }
      // 不设置自定义 jobId：失败作业会保留供排查，复用 jobId 会阻止后续扫描重新入队同一 dedupeKey
      await this.queue.add(NOTIFICATION_JOB_NAMES.SendNotification, jobPayload, DEFAULT_JOB_OPTIONS)
      return true
    } catch (error) {
      // 入队失败不能阻断业务主流程；事务型事件的可靠投递由 Outbox 即时发布与定时 relay 重试保障
      this.logger.warn(
        {
          type: payload.type,
          recipientId: payload.recipientId,
          err: error instanceof Error ? error : new Error(String(error)),
        },
        '通知入队失败',
      )
      return false
    }
  }
}
