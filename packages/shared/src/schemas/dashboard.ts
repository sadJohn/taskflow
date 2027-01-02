import { z } from 'zod'
import { taskPrioritySchema, taskStatusSchema } from './task.js'

export const DASHBOARD_DEFAULT_TREND_DAYS = 7
export const DASHBOARD_TREND_DAYS_MIN = 7
export const DASHBOARD_TREND_DAYS_MAX = 30
export const DASHBOARD_TREND_DAY_OPTIONS = [7, 14, 30] as const

export const DASHBOARD_TOP_PROJECT_LIMIT = 5
export const DASHBOARD_UPCOMING_LIMIT = 6

/** 校验 IANA 时区名；不依赖 Intl.supportedValuesOf，以兼容 UTC 等常见别名 */
export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    return false
  }
}

export const dashboardQuerySchema = z.object({
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine(isValidTimeZone, { message: 'Invalid timezone' })
    .default('UTC'),
  // 仅影响趋势图的统计天数，汇总数字始终基于全部可见任务
  trendDays: z.coerce
    .number()
    .int()
    .min(DASHBOARD_TREND_DAYS_MIN)
    .max(DASHBOARD_TREND_DAYS_MAX)
    .default(DASHBOARD_DEFAULT_TREND_DAYS),
})

const countSchema = z.number().int().nonnegative()

export const dashboardSummarySchema = z.object({
  totalTasks: countSchema,
  todo: countSchema,
  inProgress: countSchema,
  completed: countSchema,
  /** 完成率百分比，0–100 的整数（无任务时为 0） */
  completionRate: z.number().min(0).max(100),
  /** 未完成且已超过截止时间的任务数 */
  overdue: countSchema,
  /** 未完成且截止时间落在本地「今天」的任务数 */
  dueToday: countSchema,
  /** 未完成且截止时间落在本地今天起 7 个自然日内的任务数（含今天） */
  dueNext7Days: countSchema,
  /** 负责人为当前用户且未完成的任务数（仅项目任务可分配负责人） */
  assignedToMe: countSchema,
})

export const dashboardStatusBreakdownItemSchema = z.object({
  status: taskStatusSchema,
  count: countSchema,
})

export const dashboardPriorityBreakdownItemSchema = z.object({
  priority: taskPrioritySchema,
  count: countSchema,
})

export const dashboardTrendPointSchema = z.object({
  /** 用户时区下的本地日期 YYYY-MM-DD */
  date: z.iso.date(),
  created: countSchema,
  completed: countSchema,
})

export const dashboardProjectStatSchema = z.object({
  projectId: z.string(),
  name: z.string(),
  openTaskCount: countSchema,
  totalTaskCount: countSchema,
})

export const dashboardUpcomingTaskSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: taskStatusSchema,
  priority: taskPrioritySchema,
  dueAt: z.iso.datetime(),
  projectId: z.string().nullable(),
  projectName: z.string().nullable(),
})

export const dashboardOverviewSchema = z.object({
  generatedAt: z.iso.datetime(),
  timezone: z.string(),
  trendDays: z.number().int().positive(),
  summary: dashboardSummarySchema,
  /** 始终包含全部状态，按 TASK_STATUSES 顺序 */
  statusBreakdown: z.array(dashboardStatusBreakdownItemSchema),
  /** 仅未完成任务（todo + in_progress），始终包含全部优先级，按 TASK_PRIORITIES 顺序 */
  priorityBreakdown: z.array(dashboardPriorityBreakdownItemSchema),
  /** 连续 trendDays 天，按日期升序，无数据的天补零 */
  trend: z.array(dashboardTrendPointSchema),
  projects: z.object({
    total: countSchema,
    active: countSchema,
    top: z.array(dashboardProjectStatSchema),
  }),
  /** 未完成且带截止时间的任务，按截止时间升序（逾期在前），最多 DASHBOARD_UPCOMING_LIMIT 条 */
  upcoming: z.array(dashboardUpcomingTaskSchema),
})

export type DashboardQuery = z.infer<typeof dashboardQuerySchema>
export type DashboardSummary = z.infer<typeof dashboardSummarySchema>
export type DashboardStatusBreakdownItem = z.infer<typeof dashboardStatusBreakdownItemSchema>
export type DashboardPriorityBreakdownItem = z.infer<typeof dashboardPriorityBreakdownItemSchema>
export type DashboardTrendPoint = z.infer<typeof dashboardTrendPointSchema>
export type DashboardProjectStat = z.infer<typeof dashboardProjectStatSchema>
export type DashboardUpcomingTask = z.infer<typeof dashboardUpcomingTaskSchema>
export type DashboardOverview = z.infer<typeof dashboardOverviewSchema>
