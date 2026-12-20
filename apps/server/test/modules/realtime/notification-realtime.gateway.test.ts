import { Logger } from '@nestjs/common'
import { NOTIFICATION_REALTIME_EVENT, type NotificationDto } from '@repo/shared'
import type { Server, Socket } from 'socket.io'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthService } from '../../../src/modules/auth/auth.service.js'
import {
  NotificationRealtimeGateway,
  userRoom,
} from '../../../src/modules/realtime/notification-realtime.gateway.js'

interface FakeSocket {
  handshake: { headers: Record<string, string> }
  data: Record<string, unknown>
  join: ReturnType<typeof vi.fn>
  disconnect: ReturnType<typeof vi.fn>
}

const createSocket = (): FakeSocket => ({
  handshake: { headers: {} },
  data: {},
  join: vi.fn(),
  disconnect: vi.fn(),
})

type HandshakeMiddleware = (socket: FakeSocket, next: (err?: Error) => void) => Promise<void>

const dto: NotificationDto = {
  id: 'n1',
  type: 'task_assigned',
  taskId: 't1',
  data: { taskId: 't1', title: '任务', actorId: 'u1' },
  readAt: null,
  createdAt: '2026-12-20T10:00:00.000Z',
}

const withServer = (gateway: NotificationRealtimeGateway) => {
  const useMock = vi.fn()
  const emitMock = vi.fn()
  const toMock = vi.fn(() => ({ emit: emitMock }))
  const fakeServer = { use: useMock, to: toMock } as unknown as Server
  gateway.afterInit(fakeServer)
  const middleware = useMock.mock.calls[0]?.[0] as HandshakeMiddleware
  return { middleware, toMock, emitMock }
}

const gatewayOf = (getSession: ReturnType<typeof vi.fn>) =>
  new NotificationRealtimeGateway({ getSession } as unknown as AuthService)

beforeEach(() => {
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {})
})

describe('NotificationRealtimeGateway 握手认证', () => {
  it('未登录拒绝建立连接且不写入用户身份', async () => {
    const getSession = vi.fn().mockResolvedValue(null)
    const { middleware } = withServer(gatewayOf(getSession))
    const socket = createSocket()
    const next = vi.fn()

    await middleware(socket, next)

    expect(next).toHaveBeenCalledTimes(1)
    expect(next.mock.calls[0]?.[0]).toEqual(new Error('unauthorized'))
    expect(socket.data.userId).toBeUndefined()
  })

  it('已登录放行并写入用户身份', async () => {
    const getSession = vi.fn().mockResolvedValue({ id: 'u1', email: 'u1@example.com' })
    const { middleware } = withServer(gatewayOf(getSession))
    const socket = createSocket()
    const next = vi.fn()

    await middleware(socket, next)

    expect(next).toHaveBeenCalledTimes(1)
    expect(next.mock.calls[0]).toEqual([])
    expect(socket.data.userId).toBe('u1')
  })

  it('会话查询异常时拒绝且不抛错', async () => {
    const getSession = vi.fn().mockRejectedValue(new Error('auth down'))
    const { middleware } = withServer(gatewayOf(getSession))
    const socket = createSocket()
    const next = vi.fn()

    await expect(middleware(socket, next)).resolves.toBeUndefined()

    expect(next).toHaveBeenCalledTimes(1)
    expect(next.mock.calls[0]?.[0]).toEqual(new Error('unauthorized'))
    expect(socket.data.userId).toBeUndefined()
  })
})

describe('NotificationRealtimeGateway.handleConnection', () => {
  it('已认证连接加入用户房间', async () => {
    const gateway = gatewayOf(vi.fn())
    const client = createSocket()
    client.data.userId = 'u1'

    await gateway.handleConnection(client as unknown as Socket)

    expect(userRoom('u1')).toBe('user:u1')
    expect(client.join).toHaveBeenCalledWith('user:u1')
    expect(client.disconnect).not.toHaveBeenCalled()
  })

  it('缺失认证身份时断开连接且不加入房间', async () => {
    const gateway = gatewayOf(vi.fn())
    const client = createSocket()

    await gateway.handleConnection(client as unknown as Socket)

    expect(client.join).not.toHaveBeenCalled()
    expect(client.disconnect).toHaveBeenCalledWith(true)
  })
})

describe('NotificationRealtimeGateway.publishNotification', () => {
  it('向接收者房间发送 notification:new 事件', () => {
    const gateway = gatewayOf(vi.fn())
    const { toMock, emitMock } = withServer(gateway)

    gateway.publishNotification('u1', dto)

    expect(toMock).toHaveBeenCalledWith('user:u1')
    expect(emitMock).toHaveBeenCalledWith(NOTIFICATION_REALTIME_EVENT, dto)
  })

  it('afterInit 之前调用不抛错', () => {
    const gateway = gatewayOf(vi.fn())

    expect(() => gateway.publishNotification('u1', dto)).not.toThrow()
  })
})
