import type { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  attachNotificationRealtimeHandlers,
  connectNotificationRealtime,
  getNotificationArrivalSnapshot,
  getNotificationRealtimeSnapshot,
  resolveNotificationRefetchInterval,
  subscribeNotificationArrival,
} from '@/features/notifications/notification-realtime'
import { env } from '@/lib/env'

const { ioMock, sockets } = vi.hoisted(() => {
  class FakeSocket {
    handlers = new Map<string, Set<(...args: unknown[]) => void>>()
    disconnect = vi.fn()
    on = vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      const set = this.handlers.get(event) ?? new Set()
      set.add(handler)
      this.handlers.set(event, set)
      return this
    })
    off = vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      this.handlers.get(event)?.delete(handler)
      return this
    })
    emitLocal(event: string, payload?: unknown) {
      for (const handler of this.handlers.get(event) ?? []) handler(payload)
    }
  }
  const sockets: FakeSocket[] = []
  const ioMock = vi.fn(() => {
    const socket = new FakeSocket()
    sockets.push(socket)
    return socket
  })
  return { ioMock, sockets }
})

vi.mock('socket.io-client', () => ({ io: ioMock }))

const validPayload = {
  id: 'n1',
  type: 'task_assigned',
  taskId: 't1',
  data: { taskId: 't1', title: '任务' },
  readAt: null,
  createdAt: '2026-12-20T10:00:00.000Z',
}

const createQueryClient = () =>
  ({
    invalidateQueries: vi.fn().mockResolvedValue(undefined),
  }) as unknown as QueryClient & { invalidateQueries: ReturnType<typeof vi.fn> }

beforeEach(() => {
  ioMock.mockClear()
  sockets.length = 0
})

describe('resolveNotificationRefetchInterval', () => {
  it('已连接时停止轮询，否则保留 30s 轮询', () => {
    expect(resolveNotificationRefetchInterval(true)).toBe(false)
    expect(resolveNotificationRefetchInterval(false)).toBe(30_000)
  })
})

describe('attachNotificationRealtimeHandlers', () => {
  it('合法通知事件触发列表与未读数查询失效', async () => {
    const socket = sockets[0] ?? (ioMock() as (typeof sockets)[number])
    const queryClient = createQueryClient()
    const onConnectedChange = vi.fn()
    attachNotificationRealtimeHandlers(
      socket as unknown as Parameters<typeof attachNotificationRealtimeHandlers>[0],
      queryClient,
      onConnectedChange,
    )

    socket.emitLocal('notification:new', validPayload)

    await vi.waitFor(() => {
      expect(queryClient.invalidateQueries).toHaveBeenCalledTimes(2)
    })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['notifications', 'list'],
    })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['notifications', 'unreadCount'],
    })
  })

  it('非法负载的通知事件被忽略', async () => {
    const socket = sockets[0] ?? (ioMock() as (typeof sockets)[number])
    const queryClient = createQueryClient()
    const onConnectedChange = vi.fn()
    attachNotificationRealtimeHandlers(
      socket as unknown as Parameters<typeof attachNotificationRealtimeHandlers>[0],
      queryClient,
      onConnectedChange,
    )

    socket.emitLocal('notification:new', { id: 1 })
    await Promise.resolve()

    expect(queryClient.invalidateQueries).not.toHaveBeenCalled()
  })

  it('连接成功上报并补齐查询，断线或连接失败上报未连接', async () => {
    const socket = sockets[0] ?? (ioMock() as (typeof sockets)[number])
    const queryClient = createQueryClient()
    const onConnectedChange = vi.fn()
    attachNotificationRealtimeHandlers(
      socket as unknown as Parameters<typeof attachNotificationRealtimeHandlers>[0],
      queryClient,
      onConnectedChange,
    )

    socket.emitLocal('connect')
    expect(onConnectedChange).toHaveBeenCalledWith(true)
    await vi.waitFor(() => {
      expect(queryClient.invalidateQueries).toHaveBeenCalledTimes(2)
    })

    socket.emitLocal('disconnect')
    socket.emitLocal('connect_error')
    expect(onConnectedChange).toHaveBeenNthCalledWith(2, false)
    expect(onConnectedChange).toHaveBeenNthCalledWith(3, false)
  })

  it('合法通知事件递增到达序号并通知订阅者，非法负载与清理后不触发', () => {
    const socket = sockets[0] ?? (ioMock() as (typeof sockets)[number])
    const queryClient = createQueryClient()
    const cleanup = attachNotificationRealtimeHandlers(
      socket as unknown as Parameters<typeof attachNotificationRealtimeHandlers>[0],
      queryClient,
      vi.fn(),
    )
    const before = getNotificationArrivalSnapshot()
    const listener = vi.fn()
    const unsubscribe = subscribeNotificationArrival(listener)

    socket.emitLocal('notification:new', validPayload)
    expect(getNotificationArrivalSnapshot()).toBe(before + 1)
    expect(listener).toHaveBeenCalledTimes(1)

    socket.emitLocal('notification:new', { id: 1 })
    expect(getNotificationArrivalSnapshot()).toBe(before + 1)
    expect(listener).toHaveBeenCalledTimes(1)

    unsubscribe()
    cleanup()
    socket.emitLocal('notification:new', validPayload)
    expect(getNotificationArrivalSnapshot()).toBe(before + 1)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('清理后不再响应旧连接的事件', async () => {
    const socket = sockets[0] ?? (ioMock() as (typeof sockets)[number])
    const queryClient = createQueryClient()
    const onConnectedChange = vi.fn()
    const cleanup = attachNotificationRealtimeHandlers(
      socket as unknown as Parameters<typeof attachNotificationRealtimeHandlers>[0],
      queryClient,
      onConnectedChange,
    )

    cleanup()
    socket.emitLocal('notification:new', validPayload)
    socket.emitLocal('connect')
    await Promise.resolve()

    expect(queryClient.invalidateQueries).not.toHaveBeenCalled()
    expect(onConnectedChange).not.toHaveBeenCalled()
  })
})

describe('connectNotificationRealtime', () => {
  it('携带凭证连接服务端，连接状态随 socket 变化并在清理后重置', () => {
    const queryClient = createQueryClient()

    const cleanup = connectNotificationRealtime(queryClient)
    expect(ioMock).toHaveBeenCalledWith(env.apiBaseUrl, { withCredentials: true })
    const socket = sockets[0]
    expect(socket).toBeDefined()
    expect(getNotificationRealtimeSnapshot()).toBe(false)

    socket?.emitLocal('connect')
    expect(getNotificationRealtimeSnapshot()).toBe(true)

    cleanup()
    expect(socket?.disconnect).toHaveBeenCalledTimes(1)
    expect(getNotificationRealtimeSnapshot()).toBe(false)
  })
})
