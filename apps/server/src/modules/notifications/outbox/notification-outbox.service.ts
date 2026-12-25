import { Inject, Injectable, Logger } from '@nestjs/common'
import type { DbExecutor } from '@repo/db'
import type { NotificationJobPayload } from '@repo/shared'
import { uuidv7 } from 'uuidv7'
import { getRequestId } from '../../../common/logging/request-context.js'
import type { NotificationEnqueuer } from '../queue/notification-enqueuer.js'
import { NOTIFICATION_ENQUEUER } from '../queue/notification-enqueuer.js'
import {
  NotificationOutboxRepository,
  type NotificationOutboxRow,
} from './notification-outbox.repository.js'

export const OUTBOX_BATCH_LIMIT = 100

@Injectable()
export class NotificationOutboxService {
  private readonly logger = new Logger(NotificationOutboxService.name)

  constructor(
    private readonly repository: NotificationOutboxRepository,
    @Inject(NOTIFICATION_ENQUEUER) private readonly enqueuer: NotificationEnqueuer,
  ) {}

  async stage(executor: DbExecutor, payload: NotificationJobPayload): Promise<string> {
    // 请求上下文的 requestId 随负载持久化到 Outbox，事务提交后的即时发布与定时 relay 都能保留来源请求标识
    const requestId = payload.requestId ?? getRequestId()
    const stagedPayload = requestId === undefined ? payload : { ...payload, requestId }
    return this.repository.create({ id: uuidv7(), payload: stagedPayload }, executor)
  }

  /** 事务提交后的即时发布尝试；失败不抛错，由 flushPending 定时补偿 */
  async publish(ids: string[]): Promise<void> {
    if (ids.length === 0) return
    try {
      const rows = await this.repository.findByIds(ids)
      await this.deliver(rows)
    } catch (error) {
      this.logger.warn(
        { err: error instanceof Error ? error : new Error(String(error)) },
        '通知 Outbox 即时发布失败',
      )
    }
  }

  async flushPending(limit = OUTBOX_BATCH_LIMIT): Promise<{ published: number; failed: number }> {
    const rows = await this.repository.listPending(limit)
    return this.deliver(rows)
  }

  private async deliver(
    rows: NotificationOutboxRow[],
  ): Promise<{ published: number; failed: number }> {
    let published = 0
    let failed = 0
    for (const row of rows) {
      if (row.publishedAt !== null) continue
      try {
        const ok = await this.enqueuer.enqueue(row.payload)
        if (ok) {
          await this.repository.markPublished(row.id, new Date())
          published += 1
        } else {
          await this.repository.markFailed(row.id, '通知入队返回 false')
          failed += 1
        }
      } catch (error) {
        // 单条失败不影响同批其他事件；保留 pending 等待下次 relay
        await this.repository.markFailed(
          row.id,
          error instanceof Error ? error.message : String(error),
        )
        failed += 1
      }
    }
    return { published, failed }
  }
}
