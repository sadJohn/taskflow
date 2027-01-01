import { ACTIVITY_TYPES, type ActivityData } from '@repo/shared'
import { sql } from 'drizzle-orm'
import { index, jsonb, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { user } from './auth.js'
import { project } from './project.js'
import { task } from './task.js'

// 枚举值统一取自 @repo/shared，保证前后端校验与数据库约束一致
export const activityTypeEnum = pgEnum('activity_type', ACTIVITY_TYPES)

export const activity = pgTable(
  'activity',
  {
    id: text('id').primaryKey().default(sql`uuidv7()`),
    // 项目删除时级联清理项目活动记录
    projectId: text('project_id').references(() => project.id, { onDelete: 'cascade' }),
    // 任务删除后保留活动记录，仅置空关联，原任务信息保存在 data 中
    taskId: text('task_id').references(() => task.id, { onDelete: 'set null' }),
    // 操作者用户删除时级联清理其活动记录
    actorId: text('actor_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    type: activityTypeEnum('type').notNull(),
    data: jsonb('data').$type<ActivityData>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // 游标分页按 (created_at, id) 倒序 keyset 扫描，索引列顺序与排序方向保持一致
    index('activity_project_id_created_at_id_idx').on(
      table.projectId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    index('activity_task_id_created_at_id_idx').on(
      table.taskId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
  ],
)
