import type { Queue } from 'bullmq'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_JOB_OPTIONS } from '../../../src/modules/jobs/jobs.constants.js'
import { JobSchedulerService } from '../../../src/modules/schedules/job-scheduler.service.js'
import {
  DAILY_SUMMARY_PATTERN,
  DAILY_SUMMARY_TZ,
  DUE_TASK_SCAN_INTERVAL_MS,
  IDEMPOTENCY_CLEANUP_PATTERN,
  OUTBOX_RELAY_INTERVAL_MS,
  SCHEDULE_JOB_NAMES,
  SCHEDULER_IDS,
} from '../../../src/modules/schedules/schedule.constants.js'

const { upsertJobSchedulerMock } = vi.hoisted(() => ({
  upsertJobSchedulerMock: vi.fn(),
}))

const queue = { upsertJobScheduler: upsertJobSchedulerMock } as unknown as Queue
const service = new JobSchedulerService(queue)

beforeEach(() => {
  upsertJobSchedulerMock.mockReset()
  upsertJobSchedulerMock.mockResolvedValue({})
})

describe('JobSchedulerService.onApplicationBootstrap', () => {
  it('重复启动时以固定 id 覆盖注册四个调度器', async () => {
    await service.onApplicationBootstrap()
    await service.onApplicationBootstrap()

    expect(upsertJobSchedulerMock).toHaveBeenCalledTimes(8)
    expect(upsertJobSchedulerMock).toHaveBeenNthCalledWith(
      1,
      SCHEDULER_IDS.DueTaskScan,
      { every: DUE_TASK_SCAN_INTERVAL_MS },
      { name: SCHEDULE_JOB_NAMES.DueTaskScan, opts: DEFAULT_JOB_OPTIONS },
    )
    expect(upsertJobSchedulerMock).toHaveBeenNthCalledWith(
      2,
      SCHEDULER_IDS.DailySummary,
      { pattern: DAILY_SUMMARY_PATTERN, tz: DAILY_SUMMARY_TZ },
      { name: SCHEDULE_JOB_NAMES.DailySummary, opts: DEFAULT_JOB_OPTIONS },
    )
    expect(upsertJobSchedulerMock).toHaveBeenNthCalledWith(
      3,
      SCHEDULER_IDS.IdempotencyCleanup,
      { pattern: IDEMPOTENCY_CLEANUP_PATTERN, tz: DAILY_SUMMARY_TZ },
      { name: SCHEDULE_JOB_NAMES.IdempotencyCleanup, opts: DEFAULT_JOB_OPTIONS },
    )
    expect(upsertJobSchedulerMock).toHaveBeenNthCalledWith(
      4,
      SCHEDULER_IDS.OutboxRelay,
      { every: OUTBOX_RELAY_INTERVAL_MS },
      { name: SCHEDULE_JOB_NAMES.OutboxRelay, opts: DEFAULT_JOB_OPTIONS },
    )
    expect(upsertJobSchedulerMock).toHaveBeenNthCalledWith(
      5,
      SCHEDULER_IDS.DueTaskScan,
      { every: DUE_TASK_SCAN_INTERVAL_MS },
      { name: SCHEDULE_JOB_NAMES.DueTaskScan, opts: DEFAULT_JOB_OPTIONS },
    )
    expect(upsertJobSchedulerMock).toHaveBeenNthCalledWith(
      6,
      SCHEDULER_IDS.DailySummary,
      { pattern: DAILY_SUMMARY_PATTERN, tz: DAILY_SUMMARY_TZ },
      { name: SCHEDULE_JOB_NAMES.DailySummary, opts: DEFAULT_JOB_OPTIONS },
    )
    expect(upsertJobSchedulerMock).toHaveBeenNthCalledWith(
      7,
      SCHEDULER_IDS.IdempotencyCleanup,
      { pattern: IDEMPOTENCY_CLEANUP_PATTERN, tz: DAILY_SUMMARY_TZ },
      { name: SCHEDULE_JOB_NAMES.IdempotencyCleanup, opts: DEFAULT_JOB_OPTIONS },
    )
    expect(upsertJobSchedulerMock).toHaveBeenNthCalledWith(
      8,
      SCHEDULER_IDS.OutboxRelay,
      { every: OUTBOX_RELAY_INTERVAL_MS },
      { name: SCHEDULE_JOB_NAMES.OutboxRelay, opts: DEFAULT_JOB_OPTIONS },
    )
  })

  it('调度器注册失败不阻断应用启动', async () => {
    upsertJobSchedulerMock.mockRejectedValue(new Error('redis down'))

    await expect(service.onApplicationBootstrap()).resolves.toBeUndefined()
  })
})

describe('JobSchedulerService 关闭', () => {
  it('在应用关闭阶段关闭生产者队列，而非模块销毁阶段', async () => {
    const close = vi.fn().mockResolvedValue(undefined)
    const closingService = new JobSchedulerService({ close } as unknown as Queue)

    expect(
      (closingService as unknown as { onModuleDestroy?: unknown }).onModuleDestroy,
    ).toBeUndefined()

    await closingService.onApplicationShutdown()
    expect(close).toHaveBeenCalledOnce()
  })
})
