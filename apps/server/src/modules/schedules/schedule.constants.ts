export const SCHEDULE_QUEUE = 'taskflow-schedules'

export const SCHEDULE_PRODUCER_QUEUE = Symbol('SCHEDULE_PRODUCER_QUEUE')

export const SCHEDULE_JOB_NAMES = {
  DueTaskScan: 'due-task-scan',
  DailySummary: 'daily-summary',
} as const

export const SCHEDULER_IDS = {
  DueTaskScan: 'due-task-scan-scheduler',
  DailySummary: 'daily-summary-scheduler',
} as const

export const SCHEDULED_JOB_TIMEOUT_MS = 60_000
export const DUE_TASK_SCAN_INTERVAL_MS = 300_000
export const DUE_SOON_WINDOW_MS = 3_600_000
export const OVERDUE_LOOKBACK_MS = 86_400_000
export const DUE_SCAN_BATCH_LIMIT = 500
export const DAILY_SUMMARY_PATTERN = '0 2 * * *'
export const DAILY_SUMMARY_TZ = 'UTC'
