import { type Database, schema } from '@repo/db'
import { and, eq, exists, isNull, or, type SQL, sql } from 'drizzle-orm'

/**
 * 组织门禁 SQL 条件：个人项目（org_id IS NULL）直接通过；
 * 组织项目要求当前用户是该项目的组织成员。
 * 项目列表、详情、任务可见性与仪表盘统计统一复用同一条件，避免权限口径漂移。
 */
export function projectOrganizationGate(db: Database, userId: string): SQL {
  const organizationMembership = exists(
    db
      .select({ one: sql`1` })
      .from(schema.organizationMember)
      .where(
        and(
          eq(schema.organizationMember.orgId, schema.project.orgId),
          eq(schema.organizationMember.userId, userId),
        ),
      ),
  )
  return or(isNull(schema.project.orgId), organizationMembership) ?? sql`false`
}
