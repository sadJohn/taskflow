import { TASK_PRIORITIES, TASK_STATUSES } from '@repo/shared'
import { sql } from 'drizzle-orm'
import { check, index, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { user } from './auth.js'
import { project } from './project.js'

// 枚举值统一取自 @repo/shared，保证前后端校验与数据库约束一致
export const taskStatusEnum = pgEnum('task_status', TASK_STATUSES)
export const taskPriorityEnum = pgEnum('task_priority', TASK_PRIORITIES)

export const task = pgTable(
  'task',
  {
    id: text('id').primaryKey().default(sql`uuidv7()`),
    // 创建者注销时置空（项目任务保留，组织内容不随成员注销丢失）；
    // 个人任务由 CHECK 约束兜底：必须有 projectId 或 userId 之一
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    // 为空即个人任务，仅创建者可见；非空为项目任务，随项目删除级联清理
    projectId: text('project_id').references(() => project.id, { onDelete: 'cascade' }),
    // 仅项目任务可设置负责人；用户删除时置空避免阻塞账号删除
    assigneeId: text('assignee_id').references(() => user.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    description: text('description'),
    status: taskStatusEnum('status').default('todo').notNull(),
    priority: taskPriorityEnum('priority').default('medium').notNull(),
    // 业务表时间统一 timestamptz，避免跨时区存储歧义；API 层统一输出 UTC ISO 字符串
    dueAt: timestamp('due_at', { withTimezone: true }),
    // 最近一次进入已完成状态的时间，未完成时为 null；仪表盘完成趋势与完成耗时统计依赖该字段
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // 索引按真实查询路径设计：均以 user_id 前缀支撑用户隔离与筛选
    index('task_user_id_created_at_idx').on(table.userId, table.createdAt),
    index('task_user_id_status_idx').on(table.userId, table.status),
    index('task_user_id_priority_idx').on(table.userId, table.priority),
    index('task_project_id_created_at_idx').on(table.projectId, table.createdAt),
    // 完成趋势按完成时间区间聚合，范围索引避免全表扫描
    index('task_completed_at_idx').on(table.completedAt),
    // 关键词模糊搜索 ILIKE '%q%' 无法走 B-tree，改用 pg_trgm GIN 索引加速子串匹配
    index('task_title_trgm_idx').using('gin', table.title.op('gin_trgm_ops')),
    index('task_description_trgm_idx').using('gin', table.description.op('gin_trgm_ops')),
    // 数据库层兜底空白标题，不能只依赖前端或服务端校验
    check('task_title_non_empty', sql`char_length(btrim(${table.title})) > 0`),
    // 个人任务（无 projectId）必须保留创建者；项目任务允许创建者注销后为空
    check(
      'task_personal_requires_creator',
      sql`${table.projectId} IS NOT NULL OR ${table.userId} IS NOT NULL`,
    ),
  ],
)
