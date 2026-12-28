import { GUARDS_METADATA } from '@nestjs/common/constants'
import type { NodeResponse } from '@nestjs/platform-node'
import { describe, expect, it, vi } from 'vitest'
import { RATE_LIMIT_METADATA_KEY } from '../../../src/common/decorators/rate-limit.decorator.js'
import { RateLimitGuard } from '../../../src/common/guards/rate-limit.guard.js'
import type { AiService } from '../../../src/modules/ai/ai.service.js'
import { SupportController } from '../../../src/modules/ai/support.controller.js'

function createNodeResponse() {
  return {
    statusCode: 0,
    writableEnded: false,
    setHeader: vi.fn(),
    flushHeaders: vi.fn(),
    write: vi.fn(),
    end: vi.fn(),
    once: vi.fn(),
    on: vi.fn(),
    emit: vi.fn(),
    off: vi.fn(),
    removeListener: vi.fn(),
    writable: true,
  } as unknown as NodeResponse
}

describe('SupportController', () => {
  it('公开接口不挂 AuthGuard，仅方法级 RateLimitGuard 限流 10 次/分钟', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, SupportController)).toBeUndefined()
    expect(Reflect.getMetadata(GUARDS_METADATA, SupportController.prototype.chat)).toEqual([
      RateLimitGuard,
    ])
    expect(Reflect.getMetadata(RATE_LIMIT_METADATA_KEY, SupportController.prototype.chat)).toEqual({
      name: 'ai-support-chat',
      limit: 10,
      windowMs: 60_000,
    })
  })

  it('将请求体与取消信号传给 startSupportChat 并透传 SSE 响应', async () => {
    const streamResponse = new Response('data: ok\n\n', {
      headers: { 'content-type': 'text/event-stream; charset=utf-8' },
    })
    const service = { startSupportChat: vi.fn().mockResolvedValue({ response: streamResponse }) }
    const controller = new SupportController(service as unknown as AiService)
    const response = createNodeResponse()
    const body = {
      message: '如何创建项目？',
      history: [{ role: 'user' as const, content: 'TaskFlow 能做什么？' }],
    }
    await controller.chat(body, response)
    expect(service.startSupportChat).toHaveBeenCalledWith(body, { signal: expect.any(AbortSignal) })
    expect(response.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store, no-transform')
    expect(response.setHeader).toHaveBeenCalledWith('X-Accel-Buffering', 'no')
  })

  it('流开始前校验失败（AI 未配置）时异常向上抛出且不写出响应头', async () => {
    const service = {
      startSupportChat: vi.fn().mockRejectedValue(new Error('AI unavailable')),
    }
    const controller = new SupportController(service as unknown as AiService)
    const response = createNodeResponse()
    await expect(controller.chat({ message: 'hi', history: [] }, response)).rejects.toThrow(
      'AI unavailable',
    )
    expect(response.setHeader).not.toHaveBeenCalled()
    expect(response.flushHeaders).not.toHaveBeenCalled()
  })
})
