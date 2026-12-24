import type { NotificationJobPayload } from '@repo/shared'
import type { Queue } from 'bullmq'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_JOB_OPTIONS } from '../../../src/modules/jobs/jobs.constants.js'
import { disabledNotificationEnqueuer } from '../../../src/modules/notifications/queue/notification-enqueuer.js'
import { NOTIFICATION_JOB_NAMES } from '../../../src/modules/notifications/queue/notification-queue.constants.js'
import { NotificationQueueService } from '../../../src/modules/notifications/queue/notification-queue.service.js'

const payload: NotificationJobPayload = {
  recipientId: 'u2',
  type: 'task_assigned',
  taskId: 't1',
  dedupeKey: 'task_assigned:t1:2026-12-19T10:00:00.000Z',
  data: { taskId: 't1', title: '任务', actorId: 'u1' },
}

describe('NotificationQueueService', () => {
  it('以默认重试/保留配置入队 send-notification，不设置自定义 jobId', async () => {
    const add = vi.fn().mockResolvedValue({ id: 'j1' })
    const service = new NotificationQueueService({ add } as unknown as Queue)

    await expect(service.enqueue(payload)).resolves.toBe(true)
    expect(add).toHaveBeenCalledWith(
      NOTIFICATION_JOB_NAMES.SendNotification,
      payload,
      DEFAULT_JOB_OPTIONS,
    )
    const options = add.mock.calls[0]?.[2] as Record<string, unknown>
    expect(options.jobId).toBeUndefined()
    expect(options.attempts).toBe(3)
  })

  it('队列异常时捕获并返回 false，不向业务抛错', async () => {
    const add = vi.fn().mockRejectedValue(new Error('redis down'))
    const service = new NotificationQueueService({ add } as unknown as Queue)

    await expect(service.enqueue(payload)).resolves.toBe(false)
  })

  it('未配置 Redis 时的空实现直接返回 false', async () => {
    await expect(disabledNotificationEnqueuer.enqueue(payload)).resolves.toBe(false)
  })

  it('在应用关闭阶段关闭生产者队列，而非模块销毁阶段', async () => {
    const close = vi.fn().mockResolvedValue(undefined)
    const service = new NotificationQueueService({ add: vi.fn(), close } as unknown as Queue)

    expect((service as unknown as { onModuleDestroy?: unknown }).onModuleDestroy).toBeUndefined()

    await service.onApplicationShutdown()
    expect(close).toHaveBeenCalledOnce()
  })
})
