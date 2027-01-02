import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import type { OrganizationRole } from '@repo/shared'
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export type OrganizationRow = typeof schema.organization.$inferSelect
export type OrganizationWithRoleRow = OrganizationRow & { role: OrganizationRole }

export interface CreateOrganizationRecord {
  name: string
  description: string | null
}

export interface UpdateOrganizationRecord {
  name?: string
  description?: string | null
}

const ORGANIZATION_SELECTION = {
  id: schema.organization.id,
  name: schema.organization.name,
  description: schema.organization.description,
  createdAt: schema.organization.createdAt,
  updatedAt: schema.organization.updatedAt,
  role: schema.organizationMember.role,
}

@Injectable()
export class OrganizationRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async createWithOwner(
    input: CreateOrganizationRecord,
    ownerId: string,
    executor: DbExecutor = this.db,
  ): Promise<OrganizationRow> {
    const [orgRow] = await executor.insert(schema.organization).values(input).returning()
    if (!orgRow) {
      throw new Error('组织创建未返回记录')
    }
    const [memberRow] = await executor
      .insert(schema.organizationMember)
      .values({ orgId: orgRow.id, userId: ownerId, role: 'owner' })
      .returning()
    if (!memberRow) {
      throw new Error('组织所有者成员未返回记录')
    }
    return orgRow
  }

  async listByUser(userId: string): Promise<OrganizationWithRoleRow[]> {
    return this.db
      .select(ORGANIZATION_SELECTION)
      .from(schema.organization)
      .innerJoin(
        schema.organizationMember,
        and(
          eq(schema.organizationMember.orgId, schema.organization.id),
          eq(schema.organizationMember.userId, userId),
        ),
      )
      .orderBy(desc(schema.organization.createdAt), asc(schema.organization.id))
  }

  async findForUser(
    orgId: string,
    userId: string,
    executor: DbExecutor = this.db,
  ): Promise<OrganizationWithRoleRow | null> {
    const [row] = await executor
      .select(ORGANIZATION_SELECTION)
      .from(schema.organization)
      .innerJoin(
        schema.organizationMember,
        and(
          eq(schema.organizationMember.orgId, schema.organization.id),
          eq(schema.organizationMember.userId, userId),
        ),
      )
      .where(eq(schema.organization.id, orgId))
      .limit(1)
    return row ?? null
  }

  async countOwnedByUser(userId: string, executor: DbExecutor = this.db): Promise<number> {
    const [row] = await executor
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.organizationMember)
      .where(
        and(
          eq(schema.organizationMember.userId, userId),
          eq(schema.organizationMember.role, 'owner'),
        ),
      )
    return Number(row?.total ?? 0)
  }

  /**
   * 锁定组织行，用于串行化组织成员与所有权变更。
   * 全局锁序：organization → project → task → project_member → organization_member；
   * 项目侧事务（所有权转让/移除成员/任务分配）只从 project 开始加锁且不获取 organization 锁，因此无环。
   */
  async findByIdForUpdate(orgId: string, executor: DbExecutor): Promise<OrganizationRow | null> {
    const [row] = await executor
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, orgId))
      .for('update')
    return row ?? null
  }

  async countProjects(orgId: string): Promise<number> {
    const [row] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.project)
      .where(eq(schema.project.orgId, orgId))
    return Number(row?.total ?? 0)
  }

  async updateById(
    orgId: string,
    patch: UpdateOrganizationRecord,
  ): Promise<OrganizationRow | null> {
    const [row] = await this.db
      .update(schema.organization)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(schema.organization.id, orgId))
      .returning()
    return row ?? null
  }

  async deleteById(orgId: string): Promise<boolean> {
    const rows = await this.db
      .delete(schema.organization)
      .where(eq(schema.organization.id, orgId))
      .returning({ id: schema.organization.id })
    return rows.length > 0
  }
}
