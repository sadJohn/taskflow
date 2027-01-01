import type { NestWorkerOptions } from '@nestjs/bullmq'

export const SCHEDULE_QUEUE = 'taskflow-schedules'

export const SCHEDULE_PRODUCER_QUEUE = Symbol('SCHEDULE_PRODUCER_QUEUE')

export const SCHEDULE_JOB_NAMES = {
  DueTaskScan: 'due-task-scan',
  DailySummary: 'daily-summary',
  IdempotencyCleanup: 'idempotency-cleanup',
  OutboxRelay: 'outbox-relay',
  TaskImageCleanup: 'task-image-cleanup',
  TaskAttachmentCleanup: 'task-attachment-cleanup',
} as const

export const SCHEDULER_IDS = {
  DueTaskScan: 'due-task-scan-scheduler',
  DailySummary: 'daily-summary-scheduler',
  IdempotencyCleanup: 'idempotency-cleanup-scheduler',
  OutboxRelay: 'outbox-relay-scheduler',
  TaskImageCleanup: 'task-image-cleanup-scheduler',
  TaskAttachmentCleanup: 'task-attachment-cleanup-scheduler',
} as const

// Worker 并发为 1，单个作业卡住会阻塞同队列后续调度，因此按作业频率与批量分别设置超时上限
export const SCHEDULE_WORKER_OPTIONS = {
  concurrency: 1,
  // 锁时长需明显大于最长作业超时（60s），避免执行期间锁过期被判定为 stalled 后重投
  lockDuration: 90_000,
  stalledInterval: 30_000,
  maxStalledCount: 1,
} satisfies NestWorkerOptions

const DAY_MS = 86_400_000
export const OUTBOX_RELAY_INTERVAL_MS = 10_000
// 必须小于调度间隔，避免一次挂起的补发阻塞后续 10s 周期的 relay 作业
export const OUTBOX_RELAY_TIMEOUT_MS = 8_000
export const DUE_TASK_SCAN_INTERVAL_MS = 300_000
export const DUE_TASK_SCAN_TIMEOUT_MS = 30_000
export const DUE_SOON_WINDOW_MS = 3_600_000
export const OVERDUE_LOOKBACK_MS = DAY_MS
export const DUE_SCAN_BATCH_LIMIT = 500
export const DAILY_SUMMARY_PATTERN = '0 2 * * *'
export const DAILY_SUMMARY_TIMEOUT_MS = 60_000
export const DAILY_SUMMARY_TZ = 'UTC'
export const IDEMPOTENCY_CLEANUP_PATTERN = '0 3 * * *'
export const IDEMPOTENCY_CLEANUP_TIMEOUT_MS = 30_000
export const IDEMPOTENCY_RECORD_RETENTION_MS = 7 * DAY_MS
export const TASK_IMAGE_CLEANUP_PATTERN = '0 4 * * *'
export const TASK_IMAGE_CLEANUP_TIMEOUT_MS = 60_000
export const TASK_IMAGE_ORPHAN_RETENTION_MS = 7 * DAY_MS
export const TASK_ATTACHMENT_CLEANUP_PATTERN = '30 4 * * *'
export const TASK_ATTACHMENT_CLEANUP_TIMEOUT_MS = 60_000
export const TASK_ATTACHMENT_ORPHAN_RETENTION_MS = DAY_MS
