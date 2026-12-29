import { Inject, Injectable } from '@nestjs/common'
import { type Database, schema } from '@repo/db'
import type { NotificationData, NotificationType } from '@repo/shared'
import { and, desc, eq, isNull, lt, or, sql } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export type NotificationRow = typeof schema.notification.$inferSelect

export interface CreateNotificationRecord {
  userId: string
  type: NotificationType
  taskId: string | null
  data: NotificationData
  dedupeKey: string
}

export interface NotificationCursor {
  createdAt: Date
  id: string
}

export interface ListNotificationsOptions {
  unreadOnly: boolean
  limit: number
  cursor: NotificationCursor | null
}

@Injectable()
export class NotificationRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async createIfNew(input: CreateNotificationRecord): Promise<NotificationRow | null> {
    const rows = await this.db
      .insert(schema.notification)
      .values(input)
      .onConflictDoNothing()
      .returning()
    return rows[0] ?? null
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

  async listByUser(
    userId: string,
    options: ListNotificationsOptions,
  ): Promise<{ items: NotificationRow[]; hasMore: boolean }> {
    // keyset 分页：严格小于游标 (created_at, id)，避免新通知插入头部导致已加载页错位
    const cursorCondition = options.cursor
      ? or(
          lt(schema.notification.createdAt, options.cursor.createdAt),
          and(
            eq(schema.notification.createdAt, options.cursor.createdAt),
            lt(schema.notification.id, options.cursor.id),
          ),
        )
      : undefined
    const rows = await this.db
      .select()
      .from(schema.notification)
      .where(
        and(
          eq(schema.notification.userId, userId),
          options.unreadOnly ? isNull(schema.notification.readAt) : undefined,
          cursorCondition,
        ),
      )
      .orderBy(desc(schema.notification.createdAt), desc(schema.notification.id))
      // 多取一条用于判断是否还有下一页，避免额外的 count 查询
      .limit(options.limit + 1)
    const hasMore = rows.length > options.limit
    return { items: hasMore ? rows.slice(0, options.limit) : rows, hasMore }
  }

  async countUnread(userId: string): Promise<number> {
    const [row] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.notification)
      .where(and(eq(schema.notification.userId, userId), isNull(schema.notification.readAt)))
    return row?.count ?? 0
  }

  async markRead(userId: string, id: string, readAt: Date): Promise<NotificationRow | null> {
    const [updated] = await this.db
      .update(schema.notification)
      .set({ readAt })
      .where(
        and(
          eq(schema.notification.id, id),
          eq(schema.notification.userId, userId),
          isNull(schema.notification.readAt),
        ),
      )
      .returning()
    if (updated) return updated

    // 已读通知重复标记时保留原 readAt，仅返回当前行保持幂等
    const [existing] = await this.db
      .select()
      .from(schema.notification)
      .where(and(eq(schema.notification.id, id), eq(schema.notification.userId, userId)))
      .limit(1)
    return existing ?? null
  }

  async markAllRead(userId: string, readAt: Date): Promise<number> {
    const rows = await this.db
      .update(schema.notification)
      .set({ readAt })
      .where(and(eq(schema.notification.userId, userId), isNull(schema.notification.readAt)))
      .returning({ id: schema.notification.id })
    return rows.length
  }
}
