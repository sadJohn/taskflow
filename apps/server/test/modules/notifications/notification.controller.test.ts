import { describe, expect, it, vi } from 'vitest'
import type { SessionUser } from '../../../src/modules/auth/auth.service.js'
import { NotificationController } from '../../../src/modules/notifications/notification.controller.js'
import type { NotificationService } from '../../../src/modules/notifications/notification.service.js'

const user: SessionUser = { id: 'u1', email: 'u1@example.com', isAdmin: false }

function setup() {
  const service = {
    list: vi.fn(),
    unreadCount: vi.fn(),
    markRead: vi.fn(),
    markAllRead: vi.fn(),
  }
  const controller = new NotificationController(service as unknown as NotificationService)
  return { controller, service }
}

describe('NotificationController', () => {
  it('list 把当前用户与查询参数传给服务并返回结果', async () => {
    const { controller, service } = setup()
    const query = { page: 1, pageSize: 20, unreadOnly: false }
    const result = { items: [], total: 0, page: 1, pageSize: 20 }
    service.list.mockResolvedValue(result)

    await expect(controller.list(user, query)).resolves.toBe(result)
    expect(service.list).toHaveBeenCalledWith('u1', query)
  })

  it('unreadCount 把当前用户传给服务并返回结果', async () => {
    const { controller, service } = setup()
    service.unreadCount.mockResolvedValue({ count: 2 })

    await expect(controller.unreadCount(user)).resolves.toEqual({ count: 2 })
    expect(service.unreadCount).toHaveBeenCalledWith('u1')
  })

  it('markRead 把当前用户与通知 id 传给服务并返回结果', async () => {
    const { controller, service } = setup()
    const result = { id: 'n1', readAt: '2026-12-20T10:00:00.000Z' }
    service.markRead.mockResolvedValue(result)

    await expect(controller.markRead(user, 'n1')).resolves.toBe(result)
    expect(service.markRead).toHaveBeenCalledWith('u1', 'n1')
  })

  it('markAllRead 把当前用户传给服务并返回结果', async () => {
    const { controller, service } = setup()
    service.markAllRead.mockResolvedValue({ updated: 3 })

    await expect(controller.markAllRead(user)).resolves.toEqual({ updated: 3 })
    expect(service.markAllRead).toHaveBeenCalledWith('u1')
  })
})
