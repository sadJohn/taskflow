import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NotificationService } from '../../../src/modules/notifications/notification.service.js'
import type { NotificationJobRepository } from '../../../src/modules/notifications/notification-job.repository.js'
import type { NotificationEnqueuer } from '../../../src/modules/notifications/queue/notification-enqueuer.js'
import { DueTaskScanService } from '../../../src/modules/schedules/due-task-scan/due-task-scan.service.js'
import {
  DUE_SCAN_BATCH_LIMIT,
  DUE_SOON_WINDOW_MS,
  OVERDUE_LOOKBACK_MS,
} from '../../../src/modules/schedules/schedule.constants.js'

const { findDueTaskCandidatesMock, existsMock, enqueueMock } = vi.hoisted(() => ({
  findDueTaskCandidatesMock: vi.fn(),
  existsMock: vi.fn(),
  enqueueMock: vi.fn(),
}))

const repository = {
  findDueTaskCandidates: findDueTaskCandidatesMock,
} as unknown as NotificationJobRepository
const notifications = { exists: existsMock } as unknown as NotificationService
const enqueuer = { enqueue: enqueueMock } as unknown as NotificationEnqueuer
const service = new DueTaskScanService(repository, notifications, enqueuer)
const now = new Date('2026-12-19T12:00:00.000Z')

beforeEach(() => {
  findDueTaskCandidatesMock.mockReset()
  existsMock.mockReset()
  enqueueMock.mockReset()
  existsMock.mockResolvedValue(false)
  enqueueMock.mockResolvedValue(true)
})

describe('DueTaskScanService.run', () => {
  it('按扫描窗口查询候选，并按截止时间生成到期 / 逾期通知', async () => {
    findDueTaskCandidatesMock.mockResolvedValue([
      {
        id: 't1',
        userId: 'u1',
        assigneeId: 'u2',
        title: '快到期',
        dueAt: new Date('2026-12-19T12:30:00.000Z'),
      },
      {
        id: 't2',
        userId: 'u3',
        assigneeId: null,
        title: '已逾期',
        dueAt: new Date('2026-12-19T10:00:00.000Z'),
      },
    ])

    const result = await service.run(now)

    expect(findDueTaskCandidatesMock).toHaveBeenCalledWith(now, {
      lookbackMs: OVERDUE_LOOKBACK_MS,
      aheadMs: DUE_SOON_WINDOW_MS,
      limit: DUE_SCAN_BATCH_LIMIT,
    })
    expect(enqueueMock).toHaveBeenCalledTimes(3)
    expect(enqueueMock).toHaveBeenCalledWith({
      recipientId: 'u1',
      type: 'task_due_soon',
      taskId: 't1',
      dedupeKey: 'task_due_soon:t1:2026-12-19T12:30:00.000Z',
      data: { taskId: 't1', title: '快到期', dueAt: '2026-12-19T12:30:00.000Z' },
    })
    expect(enqueueMock).toHaveBeenCalledWith({
      recipientId: 'u2',
      type: 'task_due_soon',
      taskId: 't1',
      dedupeKey: 'task_due_soon:t1:2026-12-19T12:30:00.000Z',
      data: { taskId: 't1', title: '快到期', dueAt: '2026-12-19T12:30:00.000Z' },
    })
    expect(enqueueMock).toHaveBeenCalledWith({
      recipientId: 'u3',
      type: 'task_overdue',
      taskId: 't2',
      dedupeKey: 'task_overdue:t2:2026-12-19T10:00:00.000Z',
      data: { taskId: 't2', title: '已逾期', dueAt: '2026-12-19T10:00:00.000Z' },
    })
    expect(result).toEqual({ scanned: 2, enqueued: 3 })
  })

  it('负责人与归属人相同仅入队一次', async () => {
    findDueTaskCandidatesMock.mockResolvedValue([
      {
        id: 't1',
        userId: 'u1',
        assigneeId: 'u1',
        title: '同人任务',
        dueAt: new Date('2026-12-19T12:30:00.000Z'),
      },
    ])

    const result = await service.run(now)

    expect(enqueueMock).toHaveBeenCalledTimes(1)
    expect(enqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({ recipientId: 'u1', type: 'task_due_soon' }),
    )
    expect(result).toEqual({ scanned: 1, enqueued: 1 })
  })

  it('已存在通知跳过不入队，并以接收者与 dedupeKey 校验', async () => {
    findDueTaskCandidatesMock.mockResolvedValue([
      {
        id: 't1',
        userId: 'u1',
        assigneeId: 'u2',
        title: '快到期',
        dueAt: new Date('2026-12-19T12:30:00.000Z'),
      },
    ])
    existsMock.mockImplementation(async (recipientId: string) => recipientId === 'u1')

    const result = await service.run(now)

    expect(existsMock).toHaveBeenCalledWith('u1', 'task_due_soon:t1:2026-12-19T12:30:00.000Z')
    expect(existsMock).toHaveBeenCalledWith('u2', 'task_due_soon:t1:2026-12-19T12:30:00.000Z')
    expect(enqueueMock).toHaveBeenCalledTimes(1)
    expect(enqueueMock).toHaveBeenCalledWith(expect.objectContaining({ recipientId: 'u2' }))
    expect(result).toEqual({ scanned: 1, enqueued: 1 })
  })

  it('入队返回 false 不计入 enqueued 且不抛错', async () => {
    findDueTaskCandidatesMock.mockResolvedValue([
      {
        id: 't1',
        userId: 'u1',
        assigneeId: 'u2',
        title: '快到期',
        dueAt: new Date('2026-12-19T12:30:00.000Z'),
      },
    ])
    enqueueMock.mockResolvedValue(false)

    await expect(service.run(now)).resolves.toEqual({ scanned: 1, enqueued: 0 })
  })

  it('dueAt 等于当前时间时判定为 task_overdue', async () => {
    findDueTaskCandidatesMock.mockResolvedValue([
      {
        id: 't1',
        userId: 'u1',
        assigneeId: null,
        title: '刚到期',
        dueAt: new Date('2026-12-19T12:00:00.000Z'),
      },
    ])

    await service.run(now)

    expect(enqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'task_overdue',
        dedupeKey: 'task_overdue:t1:2026-12-19T12:00:00.000Z',
      }),
    )
  })

  it('创建者已注销（userId 为 null）时只通知负责人，不向 null 入队', async () => {
    findDueTaskCandidatesMock.mockResolvedValue([
      {
        id: 't1',
        userId: null,
        assigneeId: 'u2',
        title: '无主任务',
        dueAt: new Date('2026-12-19T12:30:00.000Z'),
      },
    ])

    const result = await service.run(now)

    expect(enqueueMock).toHaveBeenCalledTimes(1)
    expect(enqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({ recipientId: 'u2', type: 'task_due_soon', taskId: 't1' }),
    )
    expect(result).toEqual({ scanned: 1, enqueued: 1 })
  })

  it('创建者与负责人都为空时跳过入队', async () => {
    findDueTaskCandidatesMock.mockResolvedValue([
      {
        id: 't1',
        userId: null,
        assigneeId: null,
        title: '无人任务',
        dueAt: new Date('2026-12-19T12:30:00.000Z'),
      },
    ])

    const result = await service.run(now)

    expect(enqueueMock).not.toHaveBeenCalled()
    expect(result).toEqual({ scanned: 1, enqueued: 0 })
  })
})
