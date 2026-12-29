import { NOTIFICATION_TYPES, type NotificationData } from '@repo/shared'
import { sql } from 'drizzle-orm'
import { index, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'
import { user } from './auth.js'
import { task } from './task.js'

// 枚举值统一取自 @repo/shared，保证前后端校验与数据库约束一致
export const notificationTypeEnum = pgEnum('notification_type', NOTIFICATION_TYPES)

export const notification = pgTable(
  'notification',
  {
    id: text('id').primaryKey().default(sql`uuidv7()`),
    // 接收者用户删除时级联清理其通知
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    type: notificationTypeEnum('type').notNull(),
    // 任务删除后保留历史通知，仅置空关联；任务信息保存在 data 中
    taskId: text('task_id').references(() => task.id, { onDelete: 'set null' }),
    data: jsonb('data').$type<NotificationData>().notNull(),
    // 已读时间；NULL 表示未读，标记已读时写入且不再覆盖
    readAt: timestamp('read_at', { withTimezone: true }),
    // 业务幂等键：同一用户同一 dedupeKey 只允许一条通知，抵御队列重复投递
    dedupeKey: text('dedupe_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('notification_user_id_dedupe_key_uidx').on(table.userId, table.dedupeKey),
    // 游标分页按 (created_at, id) 倒序 keyset 扫描，索引列顺序与排序方向保持一致
    index('notification_user_id_created_at_id_idx').on(
      table.userId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
  ],
)
