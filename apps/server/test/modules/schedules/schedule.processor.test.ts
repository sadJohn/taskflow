import type { Job } from 'bullmq'
import { UnrecoverableError } from 'bullmq'
import type { PinoLogger } from 'nestjs-pino'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getRequestId } from '../../../src/common/logging/request-context.js'
import type { NotificationOutboxService } from '../../../src/modules/notifications/outbox/notification-outbox.service.js'
import type { DailySummaryService } from '../../../src/modules/schedules/daily-summary/daily-summary.service.js'
import type { DueTaskScanService } from '../../../src/modules/schedules/due-task-scan/due-task-scan.service.js'
import type { IdempotencyCleanupService } from '../../../src/modules/schedules/idempotency-cleanup/idempotency-cleanup.service.js'
import { SCHEDULE_JOB_NAMES } from '../../../src/modules/schedules/schedule.constants.js'
import { ScheduleProcessor } from '../../../src/modules/schedules/schedule.processor.js'
import type { TaskAttachmentCleanupService } from '../../../src/modules/schedules/task-attachment-cleanup/task-attachment-cleanup.service.js'
import type { TaskImageCleanupService } from '../../../src/modules/schedules/task-image-cleanup/task-image-cleanup.service.js'

const {
  dueTaskScanRunMock,
  dailySummaryRunMock,
  idempotencyCleanupRunMock,
  taskImageCleanupRunMock,
  taskAttachmentCleanupRunMock,
  flushPendingMock,
} = vi.hoisted(() => ({
  dueTaskScanRunMock: vi.fn(),
  dailySummaryRunMock: vi.fn(),
  idempotencyCleanupRunMock: vi.fn(),
  taskImageCleanupRunMock: vi.fn(),
  taskAttachmentCleanupRunMock: vi.fn(),
  flushPendingMock: vi.fn(),
}))

const pinoLoggerStub = {
  runInContext: (fn: () => unknown) => fn(),
} as unknown as PinoLogger
const processor = new ScheduleProcessor(
  { run: dueTaskScanRunMock } as unknown as DueTaskScanService,
  { run: dailySummaryRunMock } as unknown as DailySummaryService,
  { run: idempotencyCleanupRunMock } as unknown as IdempotencyCleanupService,
  { run: taskImageCleanupRunMock } as unknown as TaskImageCleanupService,
  { run: taskAttachmentCleanupRunMock } as unknown as TaskAttachmentCleanupService,
  { flushPending: flushPendingMock } as unknown as NotificationOutboxService,
  pinoLoggerStub,
)
const jobOf = (name: string): Job =>
  ({
    id: 'j1',
    name,
    timestamp: Date.parse('2026-12-19T02:00:00.000Z'),
    data: {},
    opts: { attempts: 3 },
  }) as unknown as Job

beforeEach(() => {
  dueTaskScanRunMock.mockReset()
  dailySummaryRunMock.mockReset()
  idempotencyCleanupRunMock.mockReset()
  taskImageCleanupRunMock.mockReset()
  taskAttachmentCleanupRunMock.mockReset()
  flushPendingMock.mockReset()
  dueTaskScanRunMock.mockResolvedValue({ scanned: 0, enqueued: 0 })
  dailySummaryRunMock.mockResolvedValue({ users: 0, enqueued: 0 })
  idempotencyCleanupRunMock.mockResolvedValue({ deleted: 0 })
  taskImageCleanupRunMock.mockResolvedValue({ scanned: 0, deleted: 0 })
  taskAttachmentCleanupRunMock.mockResolvedValue({ scanned: 0, deleted: 0 })
  flushPendingMock.mockResolvedValue({ published: 0, failed: 0 })
})

describe('ScheduleProcessor.process', () => {
  it('due-task-scan 调用到期扫描服务一次', async () => {
    await expect(processor.process(jobOf(SCHEDULE_JOB_NAMES.DueTaskScan))).resolves.toBeUndefined()
    expect(dueTaskScanRunMock).toHaveBeenCalledTimes(1)
    expect(dueTaskScanRunMock.mock.calls[0]?.[0]).toBeInstanceOf(Date)
    expect(dailySummaryRunMock).not.toHaveBeenCalled()
  })

  it('daily-summary 按作业时间戳的 UTC 日期调用摘要服务', async () => {
    await expect(processor.process(jobOf(SCHEDULE_JOB_NAMES.DailySummary))).resolves.toBeUndefined()
    expect(dailySummaryRunMock).toHaveBeenCalledWith(
      new Date('2026-12-19T02:00:00.000Z'),
      '2026-12-19',
    )
    expect(dueTaskScanRunMock).not.toHaveBeenCalled()
  })

  it('idempotency-cleanup 调用幂等记录清理服务一次', async () => {
    await expect(
      processor.process(jobOf(SCHEDULE_JOB_NAMES.IdempotencyCleanup)),
    ).resolves.toBeUndefined()
    expect(idempotencyCleanupRunMock).toHaveBeenCalledTimes(1)
    expect(idempotencyCleanupRunMock.mock.calls[0]?.[0]).toBeInstanceOf(Date)
    expect(dueTaskScanRunMock).not.toHaveBeenCalled()
    expect(dailySummaryRunMock).not.toHaveBeenCalled()
  })

  it('task-image-cleanup 调用孤儿图片清理服务一次', async () => {
    await expect(
      processor.process(jobOf(SCHEDULE_JOB_NAMES.TaskImageCleanup)),
    ).resolves.toBeUndefined()
    expect(taskImageCleanupRunMock).toHaveBeenCalledTimes(1)
    expect(taskImageCleanupRunMock.mock.calls[0]?.[0]).toBeInstanceOf(Date)
    expect(idempotencyCleanupRunMock).not.toHaveBeenCalled()
  })

  it('task-attachment-cleanup 调用孤儿附件清理服务一次', async () => {
    await expect(
      processor.process(jobOf(SCHEDULE_JOB_NAMES.TaskAttachmentCleanup)),
    ).resolves.toBeUndefined()
    expect(taskAttachmentCleanupRunMock).toHaveBeenCalledTimes(1)
    expect(taskAttachmentCleanupRunMock.mock.calls[0]?.[0]).toBeInstanceOf(Date)
    expect(taskImageCleanupRunMock).not.toHaveBeenCalled()
    expect(idempotencyCleanupRunMock).not.toHaveBeenCalled()
  })

  it('outbox-relay 调用 flushPending 补发待发布事件一次', async () => {
    await expect(processor.process(jobOf(SCHEDULE_JOB_NAMES.OutboxRelay))).resolves.toBeUndefined()
    expect(flushPendingMock).toHaveBeenCalledTimes(1)
    expect(dueTaskScanRunMock).not.toHaveBeenCalled()
    expect(dailySummaryRunMock).not.toHaveBeenCalled()
    expect(idempotencyCleanupRunMock).not.toHaveBeenCalled()
    expect(taskImageCleanupRunMock).not.toHaveBeenCalled()
    expect(taskAttachmentCleanupRunMock).not.toHaveBeenCalled()
  })

  it('未知作业名称抛 UnrecoverableError', async () => {
    await expect(processor.process(jobOf('unknown'))).rejects.toBeInstanceOf(UnrecoverableError)
  })

  it('作业处理与失败事件均绑定作业 requestId 日志上下文', async () => {
    const observed: Array<string | undefined> = []
    dueTaskScanRunMock.mockImplementationOnce(async () => {
      observed.push(getRequestId())
      return { scanned: 0, enqueued: 0 }
    })
    const runInContext = vi.fn((fn: () => unknown) => fn())
    const processorWithSpy = new ScheduleProcessor(
      { run: dueTaskScanRunMock } as unknown as DueTaskScanService,
      { run: dailySummaryRunMock } as unknown as DailySummaryService,
      { run: idempotencyCleanupRunMock } as unknown as IdempotencyCleanupService,
      { run: taskImageCleanupRunMock } as unknown as TaskImageCleanupService,
      { run: taskAttachmentCleanupRunMock } as unknown as TaskAttachmentCleanupService,
      { flushPending: flushPendingMock } as unknown as NotificationOutboxService,
      { runInContext } as unknown as PinoLogger,
    )

    await processorWithSpy.process(jobOf(SCHEDULE_JOB_NAMES.DueTaskScan))
    processorWithSpy.onFailed(jobOf(SCHEDULE_JOB_NAMES.DueTaskScan), new Error('boom'))

    expect(observed).toEqual(['j1'])
    expect(runInContext).toHaveBeenCalledWith(expect.any(Function), {
      bindings: { requestId: 'j1' },
    })
    expect(runInContext).toHaveBeenCalledTimes(2)
  })
})
