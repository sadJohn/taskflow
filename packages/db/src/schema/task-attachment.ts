import { sql } from 'drizzle-orm'
import { check, index, integer, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'
import { user } from './auth.js'
import { task } from './task.js'

export const taskAttachment = pgTable(
  'task_attachment',
  {
    id: text('id').primaryKey().default(sql`uuidv7()`),
    // 任务删除时级联清理附件行；对象存储残留由每日清理任务兜底
    taskId: text('task_id')
      .notNull()
      .references(() => task.id, { onDelete: 'cascade' }),
    // 上传者账号删除时级联清理其上传的附件行
    uploaderId: text('uploader_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    // 仅存对象 key，不存完整 URL；私有桶访问一律由服务端鉴权后签发短时预签名 URL
    objectKey: text('object_key').notNull(),
    originalName: text('original_name').notNull(),
    contentType: text('content_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // 同一对象只能绑定一次，防止重复确认产生多条记录
    uniqueIndex('task_attachment_object_key_unique_idx').on(table.objectKey),
    index('task_attachment_task_id_created_at_idx').on(table.taskId, table.createdAt),
    check('task_attachment_size_positive', sql`${table.sizeBytes} > 0`),
  ],
)
