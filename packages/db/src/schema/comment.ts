import { sql } from 'drizzle-orm'
import { check, index, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { user } from './auth.js'
import { task } from './task.js'

export const comment = pgTable(
  'comment',
  {
    id: text('id').primaryKey().default(sql`uuidv7()`),
    // 任务删除时级联清理其评论
    taskId: text('task_id')
      .notNull()
      .references(() => task.id, { onDelete: 'cascade' }),
    // 用户删除时级联清理其评论
    authorId: text('author_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    content: text('content').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // 游标分页按 (created_at, id) 倒序 keyset 扫描，索引列顺序与排序方向保持一致
    index('comment_task_id_created_at_id_idx').on(
      table.taskId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    // 数据库层兜底空白评论，不能只依赖前端或服务端校验
    check('comment_content_non_empty', sql`char_length(btrim(${table.content})) > 0`),
  ],
)
