import { Inject, Injectable } from '@nestjs/common'
import { type Database, schema } from '@repo/db'
import type { NotificationData, NotificationType } from '@repo/shared'
import { and, eq } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export interface CreateNotificationRecord {
  id: string
  userId: string
  type: NotificationType
  taskId: string | null
  data: NotificationData
  dedupeKey: string
}

@Injectable()
export class NotificationRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async createIfNew(input: CreateNotificationRecord): Promise<boolean> {
    const rows = await this.db
      .insert(schema.notification)
      .values(input)
      .onConflictDoNothing()
      .returning({ id: schema.notification.id })
    return rows.length > 0
  }

  async exists(userId: string, dedupeKey: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: schema.notification.id })
      .from(schema.notification)
      .where(
        and(eq(schema.notification.userId, userId), eq(schema.notification.dedupeKey, dedupeKey)),
      )
      .limit(1)
    return row !== undefined
  }
}
