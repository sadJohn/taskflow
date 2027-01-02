import { schema } from '@repo/db'
import { sql } from 'drizzle-orm'

/** 「7 天内到期」自然日窗口长度（含今天） */
export const DUE_SOON_DAY_COUNT = 7

/**
 * 已逾期：未完成且截止时间早于数据库当前时间。
 * 仪表盘汇总与任务列表的 dueScope 共用，保证统计口径完全一致。
 */
export function overdueTaskCondition() {
  return sql`${schema.task.status} <> 'completed' AND ${schema.task.dueAt} < now()`
}

/**
 * 7 天内到期：未完成且截止时间落在指定时区「今天起 7 个自然日」内（含今天）。
 * 与仪表盘 summary.dueNext7Days 共用同一条件，保证跳转列表数量一致。
 */
export function dueSoonTaskCondition(timeZone: string) {
  const tz = sql`${timeZone}::text`
  const localToday = sql`(now() AT TIME ZONE ${tz})::date`
  const dueLocalDate = sql`(${schema.task.dueAt} AT TIME ZONE ${tz})::date`
  return sql`${schema.task.status} <> 'completed' AND ${dueLocalDate} BETWEEN ${localToday} AND ${localToday} + ${DUE_SOON_DAY_COUNT - 1}::int`
}
