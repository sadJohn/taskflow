import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import type { NotificationJobPayload } from '@repo/shared'
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { DATABASE } from '../../database/database.constants.js'

export type NotificationOutboxRow = typeof schema.notificationOutbox.$inferSelect

export interface CreateNotificationOutboxRecord {
  id: string
  payload: NotificationJobPayload
}

@Injectable()
export class NotificationOutboxRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async create(
    input: CreateNotificationOutboxRecord,
    executor: DbExecutor = this.db,
  ): Promise<string> {
    const [row] = await executor
      .insert(schema.notificationOutbox)
      .values(input)
      .returning({ id: schema.notificationOutbox.id })
    if (!row) {
      throw new Error('通知 Outbox 创建未返回记录')
    }
    return row.id
  }

  async findByIds(ids: string[], executor: DbExecutor = this.db): Promise<NotificationOutboxRow[]> {
    if (ids.length === 0) return []
    return executor
      .select()
      .from(schema.notificationOutbox)
      .where(inArray(schema.notificationOutbox.id, ids))
  }

  async listPending(
    limit: number,
    executor: DbExecutor = this.db,
  ): Promise<NotificationOutboxRow[]> {
    return executor
      .select()
      .from(schema.notificationOutbox)
      .where(isNull(schema.notificationOutbox.publishedAt))
      .orderBy(asc(schema.notificationOutbox.createdAt), asc(schema.notificationOutbox.id))
      .limit(limit)
  }

  async markPublished(
    id: string,
    publishedAt: Date,
    executor: DbExecutor = this.db,
  ): Promise<boolean> {
    const rows = await executor
      .update(schema.notificationOutbox)
      .set({ publishedAt, lastError: null })
      .where(
        and(eq(schema.notificationOutbox.id, id), isNull(schema.notificationOutbox.publishedAt)),
      )
      .returning({ id: schema.notificationOutbox.id })
    return rows.length > 0
  }

  async markFailed(id: string, error: string, executor: DbExecutor = this.db): Promise<void> {
    await executor
      .update(schema.notificationOutbox)
      .set({
        attempts: sql`${schema.notificationOutbox.attempts} + 1`,
        lastError: error.slice(0, 500),
      })
      .where(eq(schema.notificationOutbox.id, id))
  }
}
