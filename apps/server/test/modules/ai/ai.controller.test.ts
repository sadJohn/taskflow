import type { NodeResponse } from '@nestjs/platform-node'
import { AI_CONVERSATION_ID_HEADER, ErrorCode, MessageKey } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../../../src/common/exceptions/business.exception.js'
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

  it('chat 将 AbortSignal 传入服务并透传流响应', async () => {
    const streamResponse = new Response('data: x\n\n', {
      headers: { [AI_CONVERSATION_ID_HEADER]: 'c1' },
    })
    const service = { startChat: vi.fn().mockResolvedValue({ response: streamResponse }) }
    const controller = new AiController(service as unknown as AiService)
    const response = {
      writableEnded: false,
      on: vi.fn(),
      setHeader: vi.fn(),
      flushHeaders: vi.fn(),
      write: vi.fn(),
      end: vi.fn(),
      once: vi.fn(),
      emit: vi.fn(),
      off: vi.fn(),
      removeListener: vi.fn(),
      writable: true,
      statusCode: 0,
    } as unknown as NodeResponse
    await controller.chat(user, { message: 'hi' }, response)
    expect(service.startChat).toHaveBeenCalledWith(
      'u1',
      { message: 'hi' },
      { signal: expect.any(AbortSignal) },
    )
    expect(response.setHeader).toHaveBeenCalledWith('X-Conversation-Id', 'c1')
  })

  it('chat 在流开始前失败时向上抛出异常且不写出 SSE 响应头', async () => {
    const service = {
      startChat: vi
        .fn()
        .mockRejectedValue(
          new BusinessException(ErrorCode.AiUnavailable, MessageKey.AiUnavailable),
        ),
    }
    const controller = new AiController(service as unknown as AiService)
    const response = {
      writableEnded: false,
      on: vi.fn(),
      setHeader: vi.fn(),
      flushHeaders: vi.fn(),
      write: vi.fn(),
      end: vi.fn(),
      once: vi.fn(),
      emit: vi.fn(),
      off: vi.fn(),
      removeListener: vi.fn(),
      writable: true,
      statusCode: 0,
    } as unknown as NodeResponse
    await expect(controller.chat(user, { message: 'hi' }, response)).rejects.toMatchObject({
      code: 'AI_UNAVAILABLE',
    })
    expect(response.setHeader).not.toHaveBeenCalled()
    expect(response.flushHeaders).not.toHaveBeenCalled()
  })
})
