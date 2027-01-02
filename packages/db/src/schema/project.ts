import { PROJECT_ROLES, PROJECT_STATUSES } from '@repo/shared'
import { sql } from 'drizzle-orm'
import {
  check,
  index,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { user } from './auth.js'
import { organization } from './organization.js'

// 枚举值统一取自 @repo/shared，保证前后端校验与数据库约束一致
export const projectStatusEnum = pgEnum('project_status', PROJECT_STATUSES)
export const projectRoleEnum = pgEnum('project_role', PROJECT_ROLES)

export const project = pgTable(
  'project',
  {
    id: text('id').primaryKey().default(sql`uuidv7()`),
    // 用户删除时级联清理其创建的项目
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    // 为空即个人项目；归属组织时随组织迁移，组织下仍有项目时禁止删除组织
    orgId: text('org_id').references(() => organization.id, { onDelete: 'restrict' }),
    description: text('description'),
    status: projectStatusEnum('status').default('active').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('project_owner_id_idx').on(table.ownerId),
    index('project_org_id_created_at_idx').on(table.orgId, table.createdAt),
    // 数据库层兜底空白项目名称，不能只依赖前端或服务端校验
    check('project_name_non_empty', sql`char_length(btrim(${table.name})) > 0`),
  ],
)

export const projectMember = pgTable(
  'project_member',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => project.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: projectRoleEnum('role').default('member').notNull(),
    joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // 复合主键天然阻止同一用户重复加入同一项目（含并发场景）
    primaryKey({ columns: [table.projectId, table.userId] }),
    index('project_member_user_id_idx').on(table.userId),
    // 每个项目只允许一个 owner，由部分唯一索引在数据库层兜底（含并发转让）
    uniqueIndex('project_member_one_owner_uidx').on(table.projectId).where(sql`role = 'owner'`),
  ],
)
