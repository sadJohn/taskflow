import type { DbExecutor } from '@repo/db'
import type { NotificationJobPayload } from '@repo/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runWithRequestId } from '../../../src/common/logging/request-context.js'
import type {
  NotificationOutboxRepository,
  NotificationOutboxRow,
} from '../../../src/modules/notifications/outbox/notification-outbox.repository.js'
import { NotificationOutboxService } from '../../../src/modules/notifications/outbox/notification-outbox.service.js'
import type { NotificationEnqueuer } from '../../../src/modules/notifications/queue/notification-enqueuer.js'

const {
  createMock,
  findByIdsMock,
  listPendingMock,
  markPublishedMock,
  markFailedMock,
  enqueueMock,
} = vi.hoisted(() => ({
  createMock: vi.fn(),
  findByIdsMock: vi.fn(),
  listPendingMock: vi.fn(),
  markPublishedMock: vi.fn(),
  markFailedMock: vi.fn(),
  enqueueMock: vi.fn(),
}))

const repository = {
  create: createMock,
  findByIds: findByIdsMock,
  listPending: listPendingMock,
  markPublished: markPublishedMock,
  markFailed: markFailedMock,
} as unknown as NotificationOutboxRepository
const enqueuer = { enqueue: enqueueMock } as unknown as NotificationEnqueuer
const service = new NotificationOutboxService(repository, enqueuer)
const tx = { id: 'tx' } as unknown as DbExecutor

const payload: NotificationJobPayload = {
  recipientId: 'u2',
  type: 'task_assigned',
  taskId: 't1',
  dedupeKey: 'task_assigned:t1:2026-12-19T10:00:00.000Z',
  data: { taskId: 't1', title: '任务', actorId: 'u1' },
}

const baseRow: NotificationOutboxRow = {
  id: 'o1',
  payload,
  attempts: 0,
  lastError: null,
  publishedAt: null,
  createdAt: new Date('2026-12-19T10:00:00.000Z'),
}

beforeEach(() => {
  createMock.mockReset()
  findByIdsMock.mockReset()
  listPendingMock.mockReset()
  markPublishedMock.mockReset()
  markFailedMock.mockReset()
  enqueueMock.mockReset()
  enqueueMock.mockResolvedValue(true)
})

describe('NotificationOutboxService.stage', () => {
  it('生成 uuidv7 id 并在传入的执行器上创建 Outbox 记录', async () => {
    createMock.mockImplementation(async (record: { id: string }) => record.id)

    const id = await service.stage(tx, payload)

    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    expect(createMock).toHaveBeenCalledWith({ id, payload }, tx)
  })

  it('在请求上下文中暂存时把 requestId 一并写入负载', async () => {
    createMock.mockImplementation(async (record: { id: string }) => record.id)

    const id = await runWithRequestId('req-1', () => service.stage(tx, payload))

    expect(createMock).toHaveBeenCalledWith({ id, payload: { ...payload, requestId: 'req-1' } }, tx)
  })
})

describe('NotificationOutboxService.publish', () => {
  it('ids 为空时直接返回且不查库', async () => {
    await service.publish([])
    expect(findByIdsMock).not.toHaveBeenCalled()
  })

  it('查询失败时捕获异常且不抛出', async () => {
    findByIdsMock.mockRejectedValue(new Error('db down'))

    await expect(service.publish(['o1'])).resolves.toBeUndefined()
    expect(enqueueMock).not.toHaveBeenCalled()
  })

  it('跳过已发布的行', async () => {
    findByIdsMock.mockResolvedValue([
      { ...baseRow, id: 'o-published', publishedAt: new Date('2026-12-19T11:00:00.000Z') },
    ])

    await service.publish(['o-published'])

    expect(enqueueMock).not.toHaveBeenCalled()
    expect(markPublishedMock).not.toHaveBeenCalled()
    expect(markFailedMock).not.toHaveBeenCalled()
  })
})

describe('NotificationOutboxService.flushPending', () => {
  it('入队成功时调用 markPublished 并返回统计', async () => {
    listPendingMock.mockResolvedValue([baseRow])

    await expect(service.flushPending()).resolves.toEqual({ published: 1, failed: 0 })
    expect(listPendingMock).toHaveBeenCalledWith(100)
    expect(enqueueMock).toHaveBeenCalledWith(payload)
    expect(markPublishedMock).toHaveBeenCalledWith('o1', expect.any(Date))
    expect(markFailedMock).not.toHaveBeenCalled()
  })

  it('入队返回 false 时调用 markFailed 并保留 pending', async () => {
    listPendingMock.mockResolvedValue([baseRow])
    enqueueMock.mockResolvedValue(false)

    await expect(service.flushPending(10)).resolves.toEqual({ published: 0, failed: 1 })
    expect(listPendingMock).toHaveBeenCalledWith(10)
    expect(markFailedMock).toHaveBeenCalledWith('o1', '通知入队返回 false')
    expect(markPublishedMock).not.toHaveBeenCalled()
  })

  it('单条入队抛错被捕获并继续处理同批其他行', async () => {
    listPendingMock.mockResolvedValue([baseRow, { ...baseRow, id: 'o2' }])
    enqueueMock.mockRejectedValueOnce(new Error('queue down')).mockResolvedValueOnce(true)

    await expect(service.flushPending()).resolves.toEqual({ published: 1, failed: 1 })
    expect(markFailedMock).toHaveBeenCalledWith('o1', 'queue down')
    expect(markPublishedMock).toHaveBeenCalledWith('o2', expect.any(Date))
  })
})
