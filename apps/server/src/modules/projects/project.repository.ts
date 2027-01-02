import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import {
  PERSONAL_ORGANIZATION_FILTER,
  type ProjectListQuery,
  type ProjectRole,
  type ProjectStatus,
  toOffsetPagination,
} from '@repo/shared'
import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'
import { projectOrganizationGate } from './project-visibility.js'

export type ProjectRow = typeof schema.project.$inferSelect
export type ProjectWithRoleRow = ProjectRow & { role: ProjectRole }

export interface CreateProjectRecord {
  ownerId: string
  name: string
  description: string | null
  orgId: string | null
  status: ProjectStatus
}

export interface UpdateProjectRecord {
  name?: string
  description?: string | null
  status?: ProjectStatus
}

const SORT_COLUMNS = {
  createdAt: schema.project.createdAt,
  updatedAt: schema.project.updatedAt,
}

const PROJECT_SELECTION = {
  id: schema.project.id,
  ownerId: schema.project.ownerId,
  name: schema.project.name,
  description: schema.project.description,
  orgId: schema.project.orgId,
  status: schema.project.status,
  createdAt: schema.project.createdAt,
  updatedAt: schema.project.updatedAt,
  role: schema.projectMember.role,
}

@Injectable()
export class ProjectRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async createWithOwner(
    input: CreateProjectRecord,
    executor: DbExecutor = this.db,
  ): Promise<ProjectRow> {
    const [projectRow] = await executor.insert(schema.project).values(input).returning()
    if (!projectRow) {
      throw new Error('项目创建未返回记录')
    }
    const [memberRow] = await executor
      .insert(schema.projectMember)
      .values({ projectId: projectRow.id, userId: input.ownerId, role: 'owner' })
      .returning()
    if (!memberRow) {
      throw new Error('项目所有者成员未返回记录')
    }
    return projectRow
  }

  async listVisibleToUser(
    userId: string,
    query: ProjectListQuery,
  ): Promise<{ items: ProjectWithRoleRow[]; total: number }> {
    const membership = and(
      eq(schema.projectMember.projectId, schema.project.id),
      eq(schema.projectMember.userId, userId),
    )
    const conditions = [
      projectOrganizationGate(this.db, userId),
      query.status ? eq(schema.project.status, query.status) : undefined,
      this.organizationFilterCondition(query.orgId),
    ]
    const where = and(...conditions)

    const [totalRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.project)
      .innerJoin(schema.projectMember, membership)
      .where(where)
    const total = Number(totalRow?.total ?? 0)

    const sortColumn = SORT_COLUMNS[query.sortBy]
    const { limit, offset } = toOffsetPagination(query)
    const items = await this.db
      .select(PROJECT_SELECTION)
      .from(schema.project)
      .innerJoin(schema.projectMember, membership)
      .where(where)
      // 排序方向经 schema 白名单校验，id 作为次级排序保证分页稳定
      .orderBy(sql`${sortColumn} ${sql.raw(query.sortOrder)}`, asc(schema.project.id))
      .limit(limit)
      .offset(offset)

    return { items, total }
  }

  private organizationFilterCondition(orgId: ProjectListQuery['orgId']) {
    if (orgId === undefined) return undefined
    if (orgId === PERSONAL_ORGANIZATION_FILTER) return isNull(schema.project.orgId)
    return eq(schema.project.orgId, orgId)
  }

  async findVisibleById(id: string, userId: string): Promise<ProjectWithRoleRow | null> {
    const [row] = await this.db
      .select(PROJECT_SELECTION)
      .from(schema.project)
      .innerJoin(
        schema.projectMember,
        and(
          eq(schema.projectMember.projectId, schema.project.id),
          eq(schema.projectMember.userId, userId),
        ),
      )
      .where(and(eq(schema.project.id, id), projectOrganizationGate(this.db, userId)))
      .limit(1)
    return row ?? null
  }

  /** 单条 SQL 同时校验项目成员关系与组织门禁，返回当前用户的角色与项目归属组织 */
  async findAccessibleRole(
    projectId: string,
    userId: string,
    executor: DbExecutor = this.db,
  ): Promise<{ role: ProjectRole; orgId: string | null } | null> {
    const [row] = await executor
      .select({ role: schema.projectMember.role, orgId: schema.project.orgId })
      .from(schema.projectMember)
      .innerJoin(schema.project, eq(schema.project.id, schema.projectMember.projectId))
      .where(
        and(
          eq(schema.projectMember.projectId, projectId),
          eq(schema.projectMember.userId, userId),
          projectOrganizationGate(this.db, userId),
        ),
      )
      .limit(1)
    return row ?? null
  }

  async updateById(id: string, patch: UpdateProjectRecord): Promise<ProjectRow | null> {
    const [row] = await this.db
      .update(schema.project)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(schema.project.id, id))
      .returning()
    return row ?? null
  }

  /**
   * 锁定项目行，用于所有权转让/成员移除事务内串行化，避免并发写入破坏归属与成员一致性。
   * 使用 FOR NO KEY UPDATE：与同类的项目写锁互斥，但不阻塞并发任务写入 activity 时对 project 的 FK KEY SHARE 锁，
   * 避免「project → task」与「task → activity FK(project)」交叉造成死锁（见全局锁序说明）。
   */
  async findByIdForUpdate(projectId: string, executor: DbExecutor): Promise<ProjectRow | null> {
    const [row] = await executor
      .select()
      .from(schema.project)
      .where(eq(schema.project.id, projectId))
      .for('no key update')
    return row ?? null
  }

  /** 防御性兜底：行锁保证 owner 读改期间不可变，此条件当前恒命中；防止未来锁策略回退时静默覆盖并发转让 */
  async updateOwnerId(
    projectId: string,
    ownerId: string,
    expectedOwnerId: string,
    executor: DbExecutor = this.db,
  ): Promise<ProjectRow | null> {
    const [row] = await executor
      .update(schema.project)
      .set({ ownerId, updatedAt: new Date() })
      .where(and(eq(schema.project.id, projectId), eq(schema.project.ownerId, expectedOwnerId)))
      .returning()
    return row ?? null
  }

  async deleteById(id: string): Promise<boolean> {
    const rows = await this.db
      .delete(schema.project)
      .where(eq(schema.project.id, id))
      .returning({ id: schema.project.id })
    return rows.length > 0
  }
}
