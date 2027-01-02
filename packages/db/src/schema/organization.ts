import { ORGANIZATION_ROLES } from '@repo/shared'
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

// 枚举值统一取自 @repo/shared，保证前后端校验与数据库约束一致
export const organizationRoleEnum = pgEnum('organization_role', ORGANIZATION_ROLES)

export const organization = pgTable(
  'organization',
  {
    id: text('id').primaryKey().default(sql`uuidv7()`),
    name: text('name').notNull(),
    description: text('description'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // 数据库层兜底空白组织名称，不能只依赖前端或服务端校验
    check('organization_name_non_empty', sql`char_length(btrim(${table.name})) > 0`),
  ],
)

export const organizationMember = pgTable(
  'organization_member',
  {
    orgId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: organizationRoleEnum('role').default('member').notNull(),
    joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // 复合主键天然阻止同一用户重复加入同一组织（含并发场景）
    primaryKey({ columns: [table.orgId, table.userId] }),
    index('organization_member_user_id_idx').on(table.userId),
    // 每个组织只允许一个 owner，由部分唯一索引在数据库层兜底（含并发转让）
    uniqueIndex('organization_member_one_owner_uidx').on(table.orgId).where(sql`role = 'owner'`),
  ],
)

export const organizationInvitation = pgTable(
  'organization_invitation',
  {
    id: text('id').primaryKey().default(sql`uuidv7()`),
    orgId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    // 邀请人删除时级联清理其发出的邀请
    inviterId: text('inviter_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    // 邀请令牌全局唯一，防止重复令牌命中错误邀请
    token: text('token').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    // 接受者删除时仅置空，保留邀请历史
    acceptedByUserId: text('accepted_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // 按组织列出邀请并按创建时间排序/游标分页
    index('organization_invitation_org_id_created_at_idx').on(table.orgId, table.createdAt),
  ],
)
