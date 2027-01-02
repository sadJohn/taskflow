import { Inject, Injectable } from '@nestjs/common'
import { type Database, schema } from '@repo/db'
import type { TaskPriority, TaskStatus } from '@repo/shared'
import { and, asc, eq, isNotNull, ne, sql } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'
import { dueSoonTaskCondition, overdueTaskCondition } from '../tasks/task-due-filter.js'
import { visibleTaskCondition } from '../tasks/task-visibility.js'

export interface DashboardSummaryRow {
  /** 数据库时钟下、用户时区的今天（YYYY-MM-DD），用于对齐趋势日期序列 */
  today: string
  totalTasks: number
  todo: number
  inProgress: number
  completed: number
  overdue: number
  dueToday: number
  dueNext7Days: number
  assignedToMe: number
}

export interface StatusPriorityCountRow {
  status: TaskStatus
  priority: TaskPriority
  count: number
}

export interface DailyCountRow {
  date: string
  count: number
}

export interface ProjectCountRow {
  total: number
  active: number
}

export interface ProjectOpenCountRow {
  projectId: string
  name: string
  openTaskCount: number
  totalTaskCount: number
}

export interface UpcomingTaskRow {
  id: string
  title: string
  status: TaskStatus
  priority: TaskPriority
  dueAt: Date | null
  projectId: string | null
  projectName: string | null
}

@Injectable()
export class DashboardRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** 统计口径与任务列表一致：个人任务 + 当前用户所在项目的全部任务 */
  private visibleCondition(userId: string) {
    return visibleTaskCondition(this.db, userId)
  }

  async getSummary(userId: string, timeZone: string): Promise<DashboardSummaryRow> {
    const tz = sql`${timeZone}::text`
    const localToday = sql`(now() AT TIME ZONE ${tz})::date`
    const dueLocalDate = sql`(${schema.task.dueAt} AT TIME ZONE ${tz})::date`
    const isOpen = sql`${schema.task.status} <> 'completed'`
    // 复用与任务列表 dueScope 完全相同的 SQL 条件，避免两处统计口径漂移
    const isOverdue = overdueTaskCondition()
    const isDueSoon = dueSoonTaskCondition(timeZone)

    const [row] = await this.db
      .select({
        today: sql<string>`to_char(${localToday}, 'YYYY-MM-DD')`,
        totalTasks: sql<number>`count(*)::int`,
        todo: sql<number>`(count(*) FILTER (WHERE ${schema.task.status} = 'todo'))::int`,
        inProgress: sql<number>`(count(*) FILTER (WHERE ${schema.task.status} = 'in_progress'))::int`,
        completed: sql<number>`(count(*) FILTER (WHERE ${schema.task.status} = 'completed'))::int`,
        overdue: sql<number>`(count(*) FILTER (WHERE ${isOverdue}))::int`,
        dueToday: sql<number>`(count(*) FILTER (WHERE ${isOpen} AND ${dueLocalDate} = ${localToday}))::int`,
        dueNext7Days: sql<number>`(count(*) FILTER (WHERE ${isDueSoon}))::int`,
        assignedToMe: sql<number>`(count(*) FILTER (WHERE ${schema.task.assigneeId} = ${userId} AND ${isOpen}))::int`,
      })
      .from(schema.task)
      .where(this.visibleCondition(userId))

    if (!row) {
      throw new Error('仪表盘汇总查询未返回结果')
    }
    return row
  }

  async getStatusPriorityMatrix(userId: string): Promise<StatusPriorityCountRow[]> {
    return this.db
      .select({
        status: schema.task.status,
        priority: schema.task.priority,
        count: sql<number>`count(*)::int`,
      })
      .from(schema.task)
      .where(this.visibleCondition(userId))
      .groupBy(schema.task.status, schema.task.priority)
  }

  async countCreatedByDay(
    userId: string,
    timeZone: string,
    days: number,
  ): Promise<DailyCountRow[]> {
    return this.countByLocalDay(userId, timeZone, days, schema.task.createdAt)
  }

  async countCompletedByDay(
    userId: string,
    timeZone: string,
    days: number,
  ): Promise<DailyCountRow[]> {
    return this.countByLocalDay(userId, timeZone, days, schema.task.completedAt)
  }

  private async countByLocalDay(
    userId: string,
    timeZone: string,
    days: number,
    column: typeof schema.task.createdAt | typeof schema.task.completedAt,
  ): Promise<DailyCountRow[]> {
    const tz = sql`${timeZone}::text`
    const localDate = sql`(${column} AT TIME ZONE ${tz})::date`
    const dateLabel = sql<string>`to_char(${localDate}, 'YYYY-MM-DD')`
    const localToday = sql`(now() AT TIME ZONE ${tz})::date`

    return (
      this.db
        .select({ date: dateLabel, count: sql<number>`count(*)::int` })
        .from(schema.task)
        .where(
          and(
            this.visibleCondition(userId),
            sql`${localDate} BETWEEN ${localToday} - ${days - 1}::int AND ${localToday}`,
          ),
        )
        // 按 SELECT 中的日期表达式分组（序号引用），避免同一表达式在不同位置重复绑定参数导致分组不一致
        .groupBy(sql`1`)
    )
  }

  async getProjectCounts(userId: string): Promise<ProjectCountRow> {
    const [row] = await this.db
      .select({
        total: sql<number>`count(*)::int`,
        active: sql<number>`(count(*) FILTER (WHERE ${schema.project.status} = 'active'))::int`,
      })
      .from(schema.project)
      .innerJoin(
        schema.projectMember,
        and(
          eq(schema.projectMember.projectId, schema.project.id),
          eq(schema.projectMember.userId, userId),
        ),
      )
    return row ?? { total: 0, active: 0 }
  }

  async getTopProjectsByOpenTasks(userId: string, limit: number): Promise<ProjectOpenCountRow[]> {
    const openCount = sql`count(${schema.task.id}) FILTER (WHERE ${schema.task.status} <> 'completed')`
    const totalCount = sql`count(${schema.task.id})`

    return this.db
      .select({
        projectId: schema.project.id,
        name: schema.project.name,
        openTaskCount: sql<number>`(${openCount})::int`,
        totalTaskCount: sql<number>`(${totalCount})::int`,
      })
      .from(schema.project)
      .innerJoin(
        schema.projectMember,
        and(
          eq(schema.projectMember.projectId, schema.project.id),
          eq(schema.projectMember.userId, userId),
        ),
      )
      .leftJoin(schema.task, eq(schema.task.projectId, schema.project.id))
      .groupBy(schema.project.id)
      .having(sql`${openCount} > 0`)
      .orderBy(sql`${openCount} DESC`, sql`${totalCount} DESC`, asc(schema.project.name))
      .limit(limit)
  }

  async getUpcomingTasks(userId: string, limit: number): Promise<UpcomingTaskRow[]> {
    return this.db
      .select({
        id: schema.task.id,
        title: schema.task.title,
        status: schema.task.status,
        priority: schema.task.priority,
        dueAt: schema.task.dueAt,
        projectId: schema.task.projectId,
        projectName: schema.project.name,
      })
      .from(schema.task)
      .leftJoin(schema.project, eq(schema.task.projectId, schema.project.id))
      .where(
        and(
          this.visibleCondition(userId),
          ne(schema.task.status, 'completed'),
          isNotNull(schema.task.dueAt),
        ),
      )
      .orderBy(asc(schema.task.dueAt), asc(schema.task.id))
      .limit(limit)
  }
}
