import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import {
  escapeLikePattern,
  type TaskListQuery,
  type TaskPriority,
  type TaskStatus,
  toOffsetPagination,
} from '@repo/shared'
import { and, asc, eq, gte, ilike, inArray, isNull, lte, or, sql } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export type TaskRow = typeof schema.task.$inferSelect

export interface CreateTaskRecord {
  userId: string
  projectId: string | null
  assigneeId: string | null
  title: string
  description: string | null
  status: TaskStatus
  priority: TaskPriority
  dueAt: Date | null
}

export interface UpdateTaskRecord {
  title?: string
  description?: string | null
  status?: TaskStatus
  priority?: TaskPriority
  dueAt?: Date | null
  projectId?: string | null
  assigneeId?: string | null
}

const SORT_COLUMNS = {
  createdAt: schema.task.createdAt,
  updatedAt: schema.task.updatedAt,
  dueAt: schema.task.dueAt,
}

@Injectable()
export class TaskRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async create(input: CreateTaskRecord, executor: DbExecutor = this.db): Promise<TaskRow> {
    const [row] = await executor.insert(schema.task).values(input).returning()
    if (!row) {
      throw new Error('任务创建未返回记录')
    }
    return row
  }

  // 个人任务仅创建者可见；项目任务对项目成员可见（列表、详情、更新、删除统一复用）
  private visibleToUserCondition(userId: string) {
    return or(
      and(isNull(schema.task.projectId), eq(schema.task.userId, userId)),
      inArray(
        schema.task.projectId,
        this.db
          .select({ projectId: schema.projectMember.projectId })
          .from(schema.projectMember)
          .where(eq(schema.projectMember.userId, userId)),
      ),
    )
  }

  async listVisibleToUser(
    userId: string,
    query: TaskListQuery,
  ): Promise<{ items: TaskRow[]; total: number }> {
    const conditions = [this.visibleToUserCondition(userId)]
    if (query.status) {
      conditions.push(eq(schema.task.status, query.status))
    }
    if (query.priority) {
      conditions.push(eq(schema.task.priority, query.priority))
    }
    if (query.projectId) {
      conditions.push(eq(schema.task.projectId, query.projectId))
    }
    if (query.dueFrom) {
      conditions.push(gte(schema.task.dueAt, new Date(query.dueFrom)))
    }
    if (query.dueTo) {
      conditions.push(lte(schema.task.dueAt, new Date(query.dueTo)))
    }
    if (query.q) {
      const pattern = `%${escapeLikePattern(query.q)}%`
      conditions.push(
        or(ilike(schema.task.title, pattern), ilike(schema.task.description, pattern)) ??
          sql`false`,
      )
    }
    const where = and(...conditions)

    const [totalRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.task)
      .where(where)
    const total = Number(totalRow?.total ?? 0)

    const sortColumn = SORT_COLUMNS[query.sortBy]
    // NULLS LAST 保证 dueAt 为空的任务始终排在最后；id 作为次级排序保证分页稳定
    const order = [sql`${sortColumn} ${sql.raw(query.sortOrder)} NULLS LAST`, asc(schema.task.id)]
    const { limit, offset } = toOffsetPagination(query)
    const items = await this.db
      .select()
      .from(schema.task)
      .where(where)
      .orderBy(...order)
      .limit(limit)
      .offset(offset)

    return { items, total }
  }

  async findAccessibleById(
    id: string,
    userId: string,
    executor: DbExecutor = this.db,
  ): Promise<TaskRow | null> {
    const [row] = await executor
      .select()
      .from(schema.task)
      .where(and(eq(schema.task.id, id), this.visibleToUserCondition(userId)))
      .limit(1)
    return row ?? null
  }

  async findAccessibleByIdForUpdate(
    id: string,
    userId: string,
    executor: DbExecutor,
  ): Promise<TaskRow | null> {
    const [row] = await executor
      .select()
      .from(schema.task)
      .where(and(eq(schema.task.id, id), this.visibleToUserCondition(userId)))
      .limit(1)
      .for('update')
    return row ?? null
  }

  async updateAccessible(
    id: string,
    userId: string,
    patch: UpdateTaskRecord,
    executor: DbExecutor = this.db,
  ): Promise<TaskRow | null> {
    const [row] = await executor
      .update(schema.task)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(schema.task.id, id), this.visibleToUserCondition(userId)))
      .returning()
    return row ?? null
  }

  async deleteAccessible(
    id: string,
    userId: string,
    executor: DbExecutor = this.db,
  ): Promise<boolean> {
    const rows = await executor
      .delete(schema.task)
      .where(and(eq(schema.task.id, id), this.visibleToUserCondition(userId)))
      .returning({ id: schema.task.id })
    return rows.length > 0
  }
}
