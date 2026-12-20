import { describe, expect, it, vi } from 'vitest'
import type { NotificationRepository } from '../../../src/modules/notifications/notification.repository.js'
import { NotificationService } from '../../../src/modules/notifications/notification.service.js'

const payload = {
  recipientId: 'u2',
  type: 'task_assigned' as const,
  taskId: 't1',
  dedupeKey: 'task_assigned:t1:2026-12-19T10:00:00.000Z',
  data: { taskId: 't1', title: '任务', actorId: 'u1' },
}

describe('NotificationService', () => {
  it('create 生成 uuidv7 并返回首次写入的通知 DTO', async () => {
    const createIfNew = vi.fn().mockResolvedValue({
      id: 'n1',
      userId: 'u2',
      type: 'task_assigned',
      taskId: 't1',
      data: payload.data,
      dedupeKey: payload.dedupeKey,
      readAt: null,
      createdAt: new Date('2026-12-20T10:00:00.000Z'),
    })
    const service = new NotificationService({
      createIfNew,
      exists: vi.fn(),
    } as unknown as NotificationRepository)

    await expect(service.create(payload)).resolves.toEqual({
      id: 'n1',
      type: 'task_assigned',
      taskId: 't1',
      data: payload.data,
      readAt: null,
      createdAt: '2026-12-20T10:00:00.000Z',
    })
    const record = createIfNew.mock.calls[0]?.[0] as { id: string; userId: string }
    expect(record.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(record).toMatchObject({
      userId: 'u2',
      type: 'task_assigned',
      taskId: 't1',
      data: payload.data,
      dedupeKey: payload.dedupeKey,
    })
  })

  it('重复通知命中唯一约束时 create 返回 null', async () => {
    const createIfNew = vi.fn().mockResolvedValue(null)
    const service = new NotificationService({
      createIfNew,
      exists: vi.fn(),
    } as unknown as NotificationRepository)

    await expect(service.create(payload)).resolves.toBeNull()
  })

  it('exists 透传接收者与 dedupeKey', async () => {
    const exists = vi.fn().mockResolvedValue(true)
    const service = new NotificationService({
      createIfNew: vi.fn(),
      exists,
    } as unknown as NotificationRepository)

    await expect(service.exists('u2', 'k1')).resolves.toBe(true)
    expect(exists).toHaveBeenCalledWith('u2', 'k1')
  })
})
