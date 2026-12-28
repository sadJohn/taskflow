import type { NotificationJobPayload } from '@repo/shared'
import { sql } from 'drizzle-orm'
import { index, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core'

export const notificationOutbox = pgTable(
  'notification_outbox',
  {
    id: text('id').primaryKey().default(sql`uuidv7()`),
    payload: jsonb('payload').$type<NotificationJobPayload>().notNull(),
    attempts: integer('attempts').default(0).notNull(),
    lastError: text('last_error'),
    // NULL 表示尚未成功发布到队列；发布成功后写入时间且不再重复发布
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('notification_outbox_pending_idx').on(table.publishedAt, table.createdAt)],
)
