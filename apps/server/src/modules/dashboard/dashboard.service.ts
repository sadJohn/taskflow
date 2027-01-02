import { Injectable } from '@nestjs/common'
import {
  DASHBOARD_TOP_PROJECT_LIMIT,
  DASHBOARD_UPCOMING_LIMIT,
  type DashboardOverview,
  type DashboardQuery,
  type DeepReadonly,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
} from '@repo/shared'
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
  constructor(private readonly repository: DashboardRepository) {}

  async getOverview(
    userId: string,
    query: DashboardQuery,
  ): Promise<DeepReadonly<DashboardOverview>> {
    const { timezone, trendDays } = query
    const [summaryRow, matrix, createdRows, completedRows, projectCounts, topProjects, upcoming] =
      await Promise.all([
        this.repository.getSummary(userId, timezone),
        this.repository.getStatusPriorityMatrix(userId),
        this.repository.countCreatedByDay(userId, timezone, trendDays),
        this.repository.countCompletedByDay(userId, timezone, trendDays),
        this.repository.getProjectCounts(userId),
        this.repository.getTopProjectsByOpenTasks(userId, DASHBOARD_TOP_PROJECT_LIMIT),
        this.repository.getUpcomingTasks(userId, DASHBOARD_UPCOMING_LIMIT),
      ])

    const statusTotals: Record<TaskStatus, number> = { todo: 0, in_progress: 0, completed: 0 }
    const openPriorityTotals: Record<TaskPriority, number> = {
      low: 0,
      medium: 0,
      high: 0,
      urgent: 0,
    }
    for (const row of matrix) {
      statusTotals[row.status] += row.count
      // 优先级分布只关心仍需推进的任务
      if (row.status !== 'completed') {
        openPriorityTotals[row.priority] += row.count
      }
    }

    const createdByDate = new Map(createdRows.map((row) => [row.date, row.count]))
    const completedByDate = new Map(completedRows.map((row) => [row.date, row.count]))
    const trend = buildLocalDateRange(summaryRow.today, trendDays).map((date) => ({
      date,
      created: createdByDate.get(date) ?? 0,
      completed: completedByDate.get(date) ?? 0,
    }))

    const completionRate =
      summaryRow.totalTasks > 0
        ? Math.round((summaryRow.completed * 100) / summaryRow.totalTasks)
        : 0

    return {
      generatedAt: new Date().toISOString(),
      timezone,
      trendDays,
      summary: {
        totalTasks: summaryRow.totalTasks,
        todo: summaryRow.todo,
        inProgress: summaryRow.inProgress,
        completed: summaryRow.completed,
        completionRate,
        overdue: summaryRow.overdue,
        dueToday: summaryRow.dueToday,
        dueNext7Days: summaryRow.dueNext7Days,
        assignedToMe: summaryRow.assignedToMe,
      },
      statusBreakdown: TASK_STATUSES.map((status) => ({
        status,
        count: statusTotals[status],
      })),
      priorityBreakdown: TASK_PRIORITIES.map((priority) => ({
        priority,
        count: openPriorityTotals[priority],
      })),
      trend,
      projects: {
        total: projectCounts.total,
        active: projectCounts.active,
        top: topProjects,
      },
      upcoming: upcoming.flatMap((row) =>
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
  }
}
