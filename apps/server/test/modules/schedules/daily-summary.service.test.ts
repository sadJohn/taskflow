import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NotificationService } from '../../../src/modules/notifications/notification.service.js'
import type { NotificationJobRepository } from '../../../src/modules/notifications/notification-job.repository.js'
import type { NotificationEnqueuer } from '../../../src/modules/notifications/queue/notification-enqueuer.js'
import { DailySummaryService } from '../../../src/modules/schedules/daily-summary/daily-summary.service.js'

const { listUserOpenTaskSummariesMock, existsMock, enqueueMock } = vi.hoisted(() => ({
  listUserOpenTaskSummariesMock: vi.fn(),
  existsMock: vi.fn(),
  enqueueMock: vi.fn(),
}))

const repository = {
  listUserOpenTaskSummaries: listUserOpenTaskSummariesMock,
} as unknown as NotificationJobRepository
const notifications = { exists: existsMock } as unknown as NotificationService
const enqueuer = { enqueue: enqueueMock } as unknown as NotificationEnqueuer
const service = new DailySummaryService(repository, notifications, enqueuer)
const now = new Date('2026-12-19T02:00:00.000Z')

beforeEach(() => {
  listUserOpenTaskSummariesMock.mockReset()
  existsMock.mockReset()
  enqueueMock.mockReset()
  existsMock.mockResolvedValue(false)
  enqueueMock.mockResolvedValue(true)
})

describe('DailySummaryService.run', () => {
  it('为每个有待办任务的用户生成每日摘要并入队', async () => {
    listUserOpenTaskSummariesMock.mockResolvedValue([
      { userId: 'u1', todo: 2, inProgress: 1, overdue: 1 },
      { userId: 'u3', todo: 1, inProgress: 0, overdue: 0 },
    ])

    const result = await service.run(now, '2026-12-19')

    expect(listUserOpenTaskSummariesMock).toHaveBeenCalledWith(now)
    expect(existsMock).toHaveBeenNthCalledWith(1, 'u1', 'daily_summary:u1:2026-12-19')
    expect(existsMock).toHaveBeenNthCalledWith(2, 'u3', 'daily_summary:u3:2026-12-19')
    expect(enqueueMock).toHaveBeenCalledWith({
      recipientId: 'u1',
      type: 'daily_summary',
      taskId: null,
      dedupeKey: 'daily_summary:u1:2026-12-19',
      data: { date: '2026-12-19', summary: { todo: 2, inProgress: 1, overdue: 1 } },
    })
    expect(enqueueMock).toHaveBeenCalledWith({
      recipientId: 'u3',
      type: 'daily_summary',
      taskId: null,
      dedupeKey: 'daily_summary:u3:2026-12-19',
      data: { date: '2026-12-19', summary: { todo: 1, inProgress: 0, overdue: 0 } },
    })
    expect(result).toEqual({ users: 2, enqueued: 2 })
  })

  it('exists 在入队前调用，已存在跳过且入队失败不计入 enqueued', async () => {
    listUserOpenTaskSummariesMock.mockResolvedValue([
      { userId: 'u1', todo: 2, inProgress: 1, overdue: 1 },
      { userId: 'u3', todo: 1, inProgress: 0, overdue: 0 },
    ])
    existsMock.mockImplementation(async (userId: string) => userId === 'u1')
    enqueueMock.mockResolvedValue(false)

    const result = await service.run(now, '2026-12-19')

    expect(existsMock).toHaveBeenCalledTimes(2)
    expect(existsMock.mock.invocationCallOrder[0]).toBeLessThan(
      enqueueMock.mock.invocationCallOrder[0] ?? 0,
    )
    expect(enqueueMock).toHaveBeenCalledTimes(1)
    expect(enqueueMock).toHaveBeenCalledWith(expect.objectContaining({ recipientId: 'u3' }))
    expect(result).toEqual({ users: 2, enqueued: 0 })
  })
})
