import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import {
  type ActivityData,
  type ActivityType,
  type PaginationQuery,
  toOffsetPagination,
} from '@repo/shared'
import { desc, eq, type SQL, sql } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export type ActivityRow = typeof schema.activity.$inferSelect
export type ActivityWithActorRow = ActivityRow & { actorName: string }

export interface CreateActivityRecord {
  id: string
  projectId: string | null
  taskId: string | null
  actorId: string
  type: ActivityType
  data: ActivityData
}

const ACTIVITY_SELECTION = {
  id: schema.activity.id,
  projectId: schema.activity.projectId,
  taskId: schema.activity.taskId,
  actorId: schema.activity.actorId,
  type: schema.activity.type,
  data: schema.activity.data,
  createdAt: schema.activity.createdAt,
  actorName: schema.user.name,
}

@Injectable()
export class ActivityRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async create(input: CreateActivityRecord, executor: DbExecutor = this.db): Promise<void> {
    const [row] = await executor
      .insert(schema.activity)
      .values(input)
      .returning({ id: schema.activity.id })
    if (!row) {
      throw new Error('活动创建未返回记录')
    }
  }

  private async list(
    where: SQL,
    query: PaginationQuery,
  ): Promise<{ items: ActivityWithActorRow[]; total: number }> {
    const [totalRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.activity)
      .where(where)
    const total = Number(totalRow?.total ?? 0)

    const { limit, offset } = toOffsetPagination(query)
    const items = await this.db
      .select(ACTIVITY_SELECTION)
      .from(schema.activity)
      .innerJoin(schema.user, eq(schema.user.id, schema.activity.actorId))
      .where(where)
      .orderBy(desc(schema.activity.createdAt), desc(schema.activity.id))
      .limit(limit)
      .offset(offset)

    return { items, total }
  }

  async listByTask(
    taskId: string,
    query: PaginationQuery,
  ): Promise<{ items: ActivityWithActorRow[]; total: number }> {
    return this.list(eq(schema.activity.taskId, taskId), query)
  }

  async listByProject(
    projectId: string,
    query: PaginationQuery,
  ): Promise<{ items: ActivityWithActorRow[]; total: number }> {
    return this.list(eq(schema.activity.projectId, projectId), query)
  }
}
