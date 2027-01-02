import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import { type ActivityData, type ActivityType } from '@repo/shared'
import { and, desc, eq, lt, or, type SQL } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export type ActivityRow = typeof schema.activity.$inferSelect
export type ActivityWithActorRow = ActivityRow & { actorName: string | null }

export interface ActivityCursor {
  createdAt: Date
  id: string
}

export interface ListActivitiesOptions {
  cursor: ActivityCursor | null
  limit: number
}

export interface CreateActivityRecord {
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
    options: ListActivitiesOptions,
  ): Promise<{ items: ActivityWithActorRow[]; hasMore: boolean }> {
    // keyset 分页：严格小于游标 (created_at, id)，避免新活动插入头部导致已加载页错位
    const cursorCondition = options.cursor
      ? or(
          lt(schema.activity.createdAt, options.cursor.createdAt),
          and(
            eq(schema.activity.createdAt, options.cursor.createdAt),
            lt(schema.activity.id, options.cursor.id),
          ),
        )
      : undefined
    const rows = await this.db
      .select(ACTIVITY_SELECTION)
      .from(schema.activity)
      .leftJoin(schema.user, eq(schema.user.id, schema.activity.actorId))
      .where(and(where, cursorCondition))
      .orderBy(desc(schema.activity.createdAt), desc(schema.activity.id))
      // 多取一条用于判断是否还有下一页，避免额外的 count 查询
      .limit(options.limit + 1)
    const hasMore = rows.length > options.limit
    return { items: hasMore ? rows.slice(0, options.limit) : rows, hasMore }
  }

  async listByTask(
    taskId: string,
    options: ListActivitiesOptions,
  ): Promise<{ items: ActivityWithActorRow[]; hasMore: boolean }> {
    return this.list(eq(schema.activity.taskId, taskId), options)
  }

  async listByProject(
    projectId: string,
    options: ListActivitiesOptions,
  ): Promise<{ items: ActivityWithActorRow[]; hasMore: boolean }> {
    return this.list(eq(schema.activity.projectId, projectId), options)
  }
}
