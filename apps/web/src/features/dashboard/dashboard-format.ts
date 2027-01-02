import type { TaskPriority, TaskStatus } from '@repo/shared'
import type { Language, TranslationKey } from '@/i18n'

export const STATUS_LABEL_KEYS: Record<TaskStatus, TranslationKey> = {
  todo: 'tasks.status.todo',
  in_progress: 'tasks.status.in_progress',
  completed: 'tasks.status.completed',
}

export const PRIORITY_LABEL_KEYS: Record<TaskPriority, TranslationKey> = {
  low: 'tasks.priority.low',
  medium: 'tasks.priority.medium',
  high: 'tasks.priority.high',
  urgent: 'tasks.priority.urgent',
}

/** 仪表盘优先级图表展示顺序：紧急在前，其余按紧急程度递减 */
export const PRIORITY_DISPLAY_ORDER: readonly TaskPriority[] = ['urgent', 'high', 'medium', 'low']

/** 图表系列颜色统一取自 CSS 变量，随浅色 / 深色主题自动切换 */
export const STATUS_CHART_COLORS: Record<TaskStatus, string> = {
  todo: 'var(--chart-1)',
  in_progress: 'var(--chart-3)',
  completed: 'var(--chart-2)',
}

export const PRIORITY_CHART_COLORS: Record<TaskPriority, string> = {
  low: 'var(--chart-1)',
  medium: 'var(--chart-3)',
  high: 'var(--chart-4)',
  urgent: 'var(--chart-5)',
}

export const TREND_SERIES_COLORS = {
  created: 'var(--chart-1)',
  completed: 'var(--chart-2)',
} as const

/** 浏览器当前 IANA 时区；获取失败时回退 UTC，与后端默认值保持一致 */
export function resolveBrowserTimezone(): string {
  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    return timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

const MS_PER_DAY = 86_400_000

/** 后端返回的 YYYY-MM-DD 是纯日历日期，按 UTC 解析避免浏览器时区造成日期偏移 */
function parseCalendarDate(date: string): Date {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(year, month - 1, day))
}

/** 趋势图 X 轴短标签（如 1月2日 / Jan 2），仅展示月日 */
export function formatTrendDateShort(date: string, language: Language): string {
  return new Intl.DateTimeFormat(language, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(parseCalendarDate(date))
}

/** 趋势图 Tooltip 标题（含年份，避免跨年区间歧义） */
export function formatTrendDateFull(date: string, language: Language): string {
  return new Intl.DateTimeFormat(language, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(parseCalendarDate(date))
}

export type DueUrgencyKind = 'overdue' | 'today' | 'upcoming'

export interface DueUrgency {
  kind: DueUrgencyKind
  /** 距离截止日的自然日差：逾期时为已逾期天数（当日逾期为 0），未到期时为剩余天数 */
  days: number
}

function startOfLocalDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

function calendarDayDiff(later: Date, earlier: Date): number {
  // 以本地零点计算自然日差，再四舍五入抵消夏令时造成的 23/25 小时偏差
  return Math.round((startOfLocalDay(later) - startOfLocalDay(earlier)) / MS_PER_DAY)
}

/** 计算截止时间相对当前时间所处的紧急程度，用于列表徽标文案与配色 */
export function getDueUrgency(dueAtIso: string, now: Date = new Date()): DueUrgency {
  const due = new Date(dueAtIso)
  if (due.getTime() < now.getTime()) {
    return { kind: 'overdue', days: Math.max(0, calendarDayDiff(now, due)) }
  }
  const days = calendarDayDiff(due, now)
  return days <= 0 ? { kind: 'today', days: 0 } : { kind: 'upcoming', days }
}
