import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import {
  type ProjectListQuery,
  type ProjectRole,
  type ProjectStatus,
  toOffsetPagination,
} from '@repo/shared'
import { and, asc, eq, sql } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export type ProjectRow = typeof schema.project.$inferSelect
export type ProjectWithRoleRow = ProjectRow & { role: ProjectRole }

export interface CreateProjectRecord {
  id: string
  ownerId: string
  name: string
  description: string | null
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
  status: schema.project.status,
  createdAt: schema.project.createdAt,
  updatedAt: schema.project.updatedAt,
  role: schema.projectMember.role,
}

@Injectable()
export class ProjectRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async createWithOwner(input: CreateProjectRecord): Promise<ProjectRow> {
    return this.db.transaction(async (tx) => {
      const [projectRow] = await tx.insert(schema.project).values(input).returning()
      if (!projectRow) {
        throw new Error('项目创建未返回记录')
      }
      const [memberRow] = await tx
        .insert(schema.projectMember)
        .values({ projectId: projectRow.id, userId: input.ownerId, role: 'owner' })
        .returning()
      if (!memberRow) {
        throw new Error('项目所有者成员未返回记录')
      }
      return projectRow
    })
  }

  async listVisibleToUser(
    userId: string,
    query: ProjectListQuery,
  ): Promise<{ items: ProjectWithRoleRow[]; total: number }> {
    const membership = and(
      eq(schema.projectMember.projectId, schema.project.id),
      eq(schema.projectMember.userId, userId),
    )
    const where = query.status ? eq(schema.project.status, query.status) : undefined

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
      .where(eq(schema.project.id, id))
      .limit(1)
    return row ?? null
  }

  async findRole(
    projectId: string,
    userId: string,
    executor: DbExecutor = this.db,
  ): Promise<ProjectRole | null> {
    const [row] = await executor
      .select({ role: schema.projectMember.role })
      .from(schema.projectMember)
      .where(
        and(eq(schema.projectMember.projectId, projectId), eq(schema.projectMember.userId, userId)),
      )
      .limit(1)
    return row?.role ?? null
  }

  async updateById(id: string, patch: UpdateProjectRecord): Promise<ProjectRow | null> {
    const [row] = await this.db
      .update(schema.project)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(schema.project.id, id))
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
