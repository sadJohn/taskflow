import { Inject, Injectable } from '@nestjs/common'
import { type Database, schema } from '@repo/db'
import type { TaskStatus } from '@repo/shared'
import { and, asc, eq, gte, isNotNull, lte, ne, sql } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export interface NotificationTaskState {
  id: string
  userId: string | null
  assigneeId: string | null
  status: TaskStatus
  dueAt: Date | null
}

export interface DueTaskCandidate {
  id: string
  userId: string | null
  assigneeId: string | null
  title: string
  dueAt: Date
}

export interface UserOpenTaskSummary {
  userId: string
  todo: number
  inProgress: number
  overdue: number
}

@Injectable()
export class NotificationJobRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async findTaskState(taskId: string): Promise<NotificationTaskState | null> {
    const [row] = await this.db
      .select({
        id: schema.task.id,
        userId: schema.task.userId,
        assigneeId: schema.task.assigneeId,
        status: schema.task.status,
        dueAt: schema.task.dueAt,
      })
      .from(schema.task)
      .where(eq(schema.task.id, taskId))
      .limit(1)
    return row ?? null
  }

  async findDueTaskCandidates(
    now: Date,
    options: { lookbackMs: number; aheadMs: number; limit: number },
  ): Promise<DueTaskCandidate[]> {
    const rows = await this.db
      .select({
        id: schema.task.id,
        userId: schema.task.userId,
        assigneeId: schema.task.assigneeId,
        title: schema.task.title,
        dueAt: schema.task.dueAt,
      })
      .from(schema.task)
      .where(
        and(
          ne(schema.task.status, 'completed'),
          isNotNull(schema.task.dueAt),
          gte(schema.task.dueAt, new Date(now.getTime() - options.lookbackMs)),
          lte(schema.task.dueAt, new Date(now.getTime() + options.aheadMs)),
        ),
      )
      .orderBy(asc(schema.task.dueAt), asc(schema.task.id))
      .limit(options.limit)

    return rows.flatMap((row) => (row.dueAt === null ? [] : [{ ...row, dueAt: row.dueAt }]))
  }

  async listUserOpenTaskSummaries(now: Date): Promise<UserOpenTaskSummary[]> {
    const openTask = ne(schema.task.status, 'completed')

    const ownerRows = await this.db
      .select({
        userId: schema.task.userId,
        todo: sql<number>`(count(*) filter (where ${schema.task.status} = 'todo'))::int`,
        inProgress: sql<number>`(count(*) filter (where ${schema.task.status} = 'in_progress'))::int`,
        overdue: sql<number>`(count(*) filter (where ${schema.task.dueAt} is not null and ${schema.task.dueAt} < ${now}))::int`,
      })
      .from(schema.task)
      .where(openTask)
      .groupBy(schema.task.userId)

    const assigneeRows = await this.db
      .select({
        userId: schema.task.assigneeId,
        todo: sql<number>`(count(*) filter (where ${schema.task.status} = 'todo'))::int`,
        inProgress: sql<number>`(count(*) filter (where ${schema.task.status} = 'in_progress'))::int`,
        overdue: sql<number>`(count(*) filter (where ${schema.task.dueAt} is not null and ${schema.task.dueAt} < ${now}))::int`,
      })
      .from(schema.task)
      .where(
        and(
          openTask,
          isNotNull(schema.task.assigneeId),
          // 创建者注销后 user_id 为 null，`<>` 会因三值逻辑把负责人行过滤掉；
          // IS DISTINCT FROM 将 null 视为与负责人不同，与 NOT NULL 时代语义一致
          sql`${schema.task.assigneeId} IS DISTINCT FROM ${schema.task.userId}`,
        ),
      )
      .groupBy(schema.task.assigneeId)

    const summaryByUserId = new Map<string, UserOpenTaskSummary>()
    const merge = (row: {
      userId: string | null
      todo: number
      inProgress: number
      overdue: number
    }) => {
      if (row.userId === null) return
      const current = summaryByUserId.get(row.userId) ?? {
        userId: row.userId,
        todo: 0,
        inProgress: 0,
        overdue: 0,
      }
      current.todo += Number(row.todo)
      current.inProgress += Number(row.inProgress)
      current.overdue += Number(row.overdue)
      summaryByUserId.set(row.userId, current)
    }
    for (const row of ownerRows) merge(row)
    for (const row of assigneeRows) merge(row)

    return [...summaryByUserId.values()].sort((a, b) => a.userId.localeCompare(b.userId))
  }
}
