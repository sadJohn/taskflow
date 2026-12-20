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
  it('create 生成 uuidv7 并调用幂等写入', async () => {
    const createIfNew = vi.fn().mockResolvedValue(true)
    const service = new NotificationService({
      createIfNew,
      exists: vi.fn(),
    } as unknown as NotificationRepository)

    await expect(service.create(payload)).resolves.toBe(true)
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
