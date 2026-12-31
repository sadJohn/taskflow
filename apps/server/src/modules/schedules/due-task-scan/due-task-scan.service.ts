import { Inject, Injectable } from '@nestjs/common'
import { NotificationService } from '../../notifications/notification.service.js'
import { NotificationJobRepository } from '../../notifications/notification-job.repository.js'
import {
  NOTIFICATION_ENQUEUER,
  type NotificationEnqueuer,
} from '../../notifications/queue/notification-enqueuer.js'
import {
  DUE_SCAN_BATCH_LIMIT,
  DUE_SOON_WINDOW_MS,
  OVERDUE_LOOKBACK_MS,
} from '../schedule.constants.js'

@Injectable()
export class DueTaskScanService {
  constructor(
    private readonly repository: NotificationJobRepository,
    private readonly notifications: NotificationService,
    @Inject(NOTIFICATION_ENQUEUER) private readonly enqueuer: NotificationEnqueuer,
  ) {}

  async run(now: Date): Promise<{ scanned: number; enqueued: number }> {
    const candidates = await this.repository.findDueTaskCandidates(now, {
      lookbackMs: OVERDUE_LOOKBACK_MS,
      aheadMs: DUE_SOON_WINDOW_MS,
      limit: DUE_SCAN_BATCH_LIMIT,
    })
    let enqueued = 0
    for (const candidate of candidates) {
      const dueAt = candidate.dueAt.toISOString()
      const overdue = candidate.dueAt.getTime() <= now.getTime()
      const type = overdue ? 'task_overdue' : 'task_due_soon'
      const dedupeKey = `${type}:${candidate.id}:${dueAt}`
      const recipients =
        candidate.assigneeId !== null && candidate.assigneeId !== candidate.userId
          ? [candidate.userId, candidate.assigneeId]
          : [candidate.userId]
      for (const recipientId of recipients) {
        if (await this.notifications.exists(recipientId, dedupeKey)) continue
        const ok = await this.enqueuer.enqueue({
          recipientId,
          type,
          taskId: candidate.id,
          dedupeKey,
          data: { taskId: candidate.id, title: candidate.title, dueAt },
        })
        if (ok) enqueued += 1
      }
    }
    return { scanned: candidates.length, enqueued }
  }
}
