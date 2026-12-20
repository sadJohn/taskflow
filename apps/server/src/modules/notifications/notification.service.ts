import { Injectable } from '@nestjs/common'
import { uuidv7 } from 'uuidv7'
import { NotificationRepository } from './notification.repository.js'
import type { NotificationJobPayload } from './queue/notification-job.schema.js'

@Injectable()
export class NotificationService {
  constructor(private readonly repository: NotificationRepository) {}

  async create(payload: NotificationJobPayload): Promise<boolean> {
    return this.repository.createIfNew({
      id: uuidv7(),
      userId: payload.recipientId,
      type: payload.type,
      taskId: payload.taskId,
      data: payload.data,
      dedupeKey: payload.dedupeKey,
    })
  }

  async exists(userId: string, dedupeKey: string): Promise<boolean> {
    return this.repository.exists(userId, dedupeKey)
  }
}
