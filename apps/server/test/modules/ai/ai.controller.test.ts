import { describe, expect, it, vi } from 'vitest'
import { AiController } from '../../../src/modules/ai/ai.controller.js'
import type { AiService } from '../../../src/modules/ai/ai.service.js'

const user = { id: 'u1', email: 'u1@example.com', isAdmin: false }

describe('AiController 会话接口', () => {
  it('将会话列表查询参数与当前用户传给服务', async () => {
    const service = {
      listConversations: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 }),
    }
    const controller = new AiController(service as unknown as AiService)
    await controller.listConversations(user, { page: 1, pageSize: 20 })
    expect(service.listConversations).toHaveBeenCalledWith('u1', { page: 1, pageSize: 20 })
  })

  it('消息列表与删除都将当前用户 id 传给服务', async () => {
    const service = {
      listMessages: vi.fn().mockResolvedValue({ items: [] }),
      deleteConversation: vi.fn().mockResolvedValue(null),
    }
    const controller = new AiController(service as unknown as AiService)
    await controller.listMessages(user, 'c1')
    expect(service.listMessages).toHaveBeenCalledWith('u1', 'c1')
    await controller.deleteConversation(user, 'c1')
    expect(service.deleteConversation).toHaveBeenCalledWith('u1', 'c1')
  })
})
