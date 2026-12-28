import { GUARDS_METADATA } from '@nestjs/common/constants'
import type { NodeResponse } from '@nestjs/platform-node'
import { describe, expect, it, vi } from 'vitest'
import { AuthGuard } from '../../../src/common/guards/auth.guard.js'
import type { SessionUser } from '../../../src/modules/auth/auth.service.js'
import { NotificationRealtimeController } from '../../../src/modules/realtime/notification-realtime.controller.js'
import type { NotificationRealtimeService } from '../../../src/modules/realtime/notification-realtime.service.js'

const user: SessionUser = { id: 'u1', email: 'u1@example.com', isAdmin: false }

function createResponse() {
  const closeListeners = new Set<() => void>()
  return {
    setHeader: vi.fn(),
    flushHeaders: vi.fn(),
    write: vi.fn(() => true),
    on: vi.fn((event: string, listener: () => void) => {
      if (event === 'close') closeListeners.add(listener)
    }),
    emitClose: () => {
      for (const listener of closeListeners) listener()
    },
  }
}

describe('NotificationRealtimeController', () => {
  it('stream 设置 SSE 响应头、写入连接帧并注册连接，连接关闭时取消订阅', () => {
    const unsubscribe = vi.fn()
    const register = vi.fn(() => unsubscribe)
    const controller = new NotificationRealtimeController({
      register,
      publishNotification: vi.fn(),
    } as unknown as NotificationRealtimeService)
    const response = createResponse()

    controller.stream(user, response as unknown as NodeResponse)

    expect(response.setHeader).toHaveBeenCalledWith(
      'Content-Type',
      'text/event-stream; charset=utf-8',
    )
    expect(response.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-cache, no-transform')
    expect(response.setHeader).toHaveBeenCalledWith('Connection', 'keep-alive')
    expect(response.setHeader).toHaveBeenCalledWith('X-Accel-Buffering', 'no')
    expect(response.flushHeaders).toHaveBeenCalledTimes(1)
    expect(response.write).toHaveBeenCalledWith(': connected\n\n')
    expect(register).toHaveBeenCalledWith('u1', response)

    response.emitClose()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })

  it('stream 方法声明 AuthGuard 鉴权', () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      NotificationRealtimeController.prototype.stream,
    )
    expect(guards).toContain(AuthGuard)
  })
})
