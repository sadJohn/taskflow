import { Injectable } from '@nestjs/common'
import {
  DASHBOARD_TOP_PROJECT_LIMIT,
  DASHBOARD_UPCOMING_LIMIT,
  type DashboardProjects,
  type DashboardSummary,
  type DashboardSummaryQuery,
  type DashboardSummaryResponse,
  type DashboardTrendQuery,
  type DashboardTrendResponse,
  type DashboardUpcomingResponse,
  type DeepReadonly,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
} from '@repo/shared'
import { DashboardCacheService } from '../cache/dashboard-cache.service.js'
import { DashboardRepository } from './dashboard.repository.js'

const MS_PER_DAY = 86_400_000

/** 基于数据库给出的本地「今天」生成连续日期序列，纯 UTC 计算避免夏令时影响 */
export function buildLocalDateRange(today: string, days: number): string[] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today)
  if (!match) {
    throw new Error(`非法的本地日期: ${today}`)
  }
  const base = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  const dates: string[] = []
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    dates.push(new Date(base - offset * MS_PER_DAY).toISOString().slice(0, 10))
  }
  return dates
}

@Injectable()
export class DashboardService {
  constructor(
    private readonly repository: DashboardRepository,
    private readonly cache: DashboardCacheService,
  ) {}

  async getSummary(
    userId: string,
    query: DashboardSummaryQuery,
  ): Promise<DeepReadonly<DashboardSummaryResponse>> {
    const { timezone } = query
    return this.cache.getOrSet(userId, 'summary', timezone, async () => {
      const { summary: row, matrix } = await this.repository.getSummaryAndMatrix(userId, timezone)

      const statusTotals: Record<TaskStatus, number> = { todo: 0, in_progress: 0, completed: 0 }
      const openPriorityTotals: Record<TaskPriority, number> = {
        low: 0,
        medium: 0,
        high: 0,
        urgent: 0,
      }
      for (const item of matrix) {
        statusTotals[item.status] += item.count
        // 优先级分布只关心仍需推进的任务
        if (item.status !== 'completed') {
          openPriorityTotals[item.priority] += item.count
        }
      }

      const completionRate =
        row.totalTasks > 0 ? Math.round((row.completed * 100) / row.totalTasks) : 0
      const summary: DashboardSummary = {
        totalTasks: row.totalTasks,
        todo: row.todo,
        inProgress: row.inProgress,
        completed: row.completed,
        completionRate,
        overdue: row.overdue,
        dueToday: row.dueToday,
        dueNext7Days: row.dueNext7Days,
        assignedToMe: row.assignedToMe,
      }

      return {
        timezone,
        summary,
        statusBreakdown: TASK_STATUSES.map((status) => ({
          status,
          count: statusTotals[status],
        })),
        priorityBreakdown: TASK_PRIORITIES.map((priority) => ({
          priority,
          count: openPriorityTotals[priority],
        })),
      }
    })
  }

  async getTrends(
    userId: string,
    query: DashboardTrendQuery,
  ): Promise<DeepReadonly<DashboardTrendResponse>> {
    const { timezone, trendDays } = query
    return this.cache.getOrSet(userId, 'trends', `${timezone}:${trendDays}`, async () => {
      const [today, createdRows, completedRows] = await Promise.all([
        this.repository.getLocalToday(timezone),
        this.repository.countCreatedByDay(userId, timezone, trendDays),
        this.repository.countCompletedByDay(userId, timezone, trendDays),
      ])
      const createdByDate = new Map(createdRows.map((row) => [row.date, row.count]))
      const completedByDate = new Map(completedRows.map((row) => [row.date, row.count]))
      return {
        timezone,
        trendDays,
        trend: buildLocalDateRange(today, trendDays).map((date) => ({
          date,
          created: createdByDate.get(date) ?? 0,
          completed: completedByDate.get(date) ?? 0,
        })),
      }
    })
  }

  async getProjects(userId: string): Promise<DeepReadonly<DashboardProjects>> {
    return this.cache.getOrSet(userId, 'projects', '', async () => {
      const [projectCounts, top] = await Promise.all([
        this.repository.getProjectCounts(userId),
        this.repository.getTopProjectsByOpenTasks(userId, DASHBOARD_TOP_PROJECT_LIMIT),
      ])
      return {
        total: projectCounts.total,
        active: projectCounts.active,
        top,
      }
    })
  }

  async getUpcoming(userId: string): Promise<DeepReadonly<DashboardUpcomingResponse>> {
    return this.cache.getOrSet(userId, 'upcoming', '', async () => {
      const rows = await this.repository.getUpcomingTasks(userId, DASHBOARD_UPCOMING_LIMIT)
      return {
        upcoming: rows.flatMap((row) =>
          row.dueAt === null
            ? []
            : [
                {
                  id: row.id,
                  title: row.title,
                  status: row.status,
                  priority: row.priority,
                  dueAt: row.dueAt.toISOString(),
                  projectId: row.projectId,
                  projectName: row.projectName,
                },
              ],
        ),
      }
    })
  }
}
