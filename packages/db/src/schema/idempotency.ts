import { sql } from 'drizzle-orm'
import { index, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'
import { user } from './auth.js'

export const idempotencyKey = pgTable(
  'idempotency_key',
  {
    id: text('id').primaryKey().default(sql`uuidv7()`),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    // 业务作用域（如 task.create / project.create），与 userId、key 共同定位幂等记录
    scope: text('scope').notNull(),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    responseData: jsonb('response_data'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // 同一用户同一作用域同一幂等键只允许一条记录，并发提交由唯一索引串行化
    uniqueIndex('idempotency_key_user_scope_key_uidx').on(table.userId, table.scope, table.key),
    index('idempotency_key_created_at_idx').on(table.createdAt),
  ],
)
