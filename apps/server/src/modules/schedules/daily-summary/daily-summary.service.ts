import { Inject, Injectable } from '@nestjs/common'
import { NotificationService } from '../../notifications/notification.service.js'
import { NotificationJobRepository } from '../../notifications/notification-job.repository.js'
import {
  NOTIFICATION_ENQUEUER,
  type NotificationEnqueuer,
} from '../../notifications/queue/notification-enqueuer.js'

@Injectable()
export class DailySummaryService {
  constructor(
    private readonly repository: NotificationJobRepository,
    private readonly notifications: NotificationService,
    @Inject(NOTIFICATION_ENQUEUER) private readonly enqueuer: NotificationEnqueuer,
  ) {}

  async run(now: Date, date: string): Promise<{ users: number; enqueued: number }> {
    const summaries = await this.repository.listUserOpenTaskSummaries(now)
    let enqueued = 0
    for (const item of summaries) {
      const dedupeKey = `daily_summary:${item.userId}:${date}`
      if (await this.notifications.exists(item.userId, dedupeKey)) continue
      const ok = await this.enqueuer.enqueue({
        recipientId: item.userId,
        type: 'daily_summary',
        taskId: null,
        dedupeKey,
        data: {
          date,
          summary: { todo: item.todo, inProgress: item.inProgress, overdue: item.overdue },
        },
      })
      if (ok) enqueued += 1
    }
    return { users: summaries.length, enqueued }
  }
}
