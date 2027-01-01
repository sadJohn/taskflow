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
  TASK_ATTACHMENT_CLEANUP_PATTERN,
  TASK_IMAGE_CLEANUP_PATTERN,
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
  it('重复启动时以固定 id 覆盖注册六个调度器', async () => {
    await service.onApplicationBootstrap()
    await service.onApplicationBootstrap()

    expect(upsertJobSchedulerMock).toHaveBeenCalledTimes(12)
    const expected = [
      [
        SCHEDULER_IDS.DueTaskScan,
        { every: DUE_TASK_SCAN_INTERVAL_MS },
        { name: SCHEDULE_JOB_NAMES.DueTaskScan, opts: DEFAULT_JOB_OPTIONS },
      ],
      [
        SCHEDULER_IDS.DailySummary,
        { pattern: DAILY_SUMMARY_PATTERN, tz: DAILY_SUMMARY_TZ },
        { name: SCHEDULE_JOB_NAMES.DailySummary, opts: DEFAULT_JOB_OPTIONS },
      ],
      [
        SCHEDULER_IDS.IdempotencyCleanup,
        { pattern: IDEMPOTENCY_CLEANUP_PATTERN, tz: DAILY_SUMMARY_TZ },
        { name: SCHEDULE_JOB_NAMES.IdempotencyCleanup, opts: DEFAULT_JOB_OPTIONS },
      ],
      [
        SCHEDULER_IDS.OutboxRelay,
        { every: OUTBOX_RELAY_INTERVAL_MS },
        { name: SCHEDULE_JOB_NAMES.OutboxRelay, opts: DEFAULT_JOB_OPTIONS },
      ],
      [
        SCHEDULER_IDS.TaskImageCleanup,
        { pattern: TASK_IMAGE_CLEANUP_PATTERN, tz: DAILY_SUMMARY_TZ },
        { name: SCHEDULE_JOB_NAMES.TaskImageCleanup, opts: DEFAULT_JOB_OPTIONS },
      ],
      [
        SCHEDULER_IDS.TaskAttachmentCleanup,
        { pattern: TASK_ATTACHMENT_CLEANUP_PATTERN, tz: DAILY_SUMMARY_TZ },
        { name: SCHEDULE_JOB_NAMES.TaskAttachmentCleanup, opts: DEFAULT_JOB_OPTIONS },
      ],
    ] as const
    for (const [index, args] of expected.entries()) {
      expect(upsertJobSchedulerMock).toHaveBeenNthCalledWith(index + 1, ...args)
      expect(upsertJobSchedulerMock).toHaveBeenNthCalledWith(index + 7, ...args)
    }
  })

  it('调度器注册失败不阻断应用启动', async () => {
    upsertJobSchedulerMock.mockRejectedValue(new Error('redis down'))

    await expect(service.onApplicationBootstrap()).resolves.toBeUndefined()
  })
})
