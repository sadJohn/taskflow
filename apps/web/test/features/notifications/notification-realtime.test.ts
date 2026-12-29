import { NOTIFICATION_REALTIME_EVENT } from '@repo/shared'
import type { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  attachNotificationRealtimeHandlers,
  connectNotificationRealtime,
  getNotificationArrivalSnapshot,
  getNotificationRealtimeSnapshot,
  resolveNotificationRefetchInterval,
  subscribeNotificationArrival,
} from '@/features/notifications/notification-realtime'
import { env } from '@/lib/env'

class FakeEventSource {
  static instances: FakeEventSource[] = []
  readonly url: string
  readonly options?: EventSourceInit
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>()
  readonly close = vi.fn()

  constructor(url: string, options?: EventSourceInit) {
    this.url = url
    this.options = options
    FakeEventSource.instances.push(this)
  }

  addEventListener(event: string, listener: (event: unknown) => void): void {
    const set = this.listeners.get(event) ?? new Set()
    set.add(listener)
    this.listeners.set(event, set)
  }

  removeEventListener(event: string, listener: (event: unknown) => void): void {
    this.listeners.get(event)?.delete(listener)
  }

  emit(event: string, payload?: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) listener(payload)
  }

  emitNotification(payload: unknown): void {
    this.emit(NOTIFICATION_REALTIME_EVENT, { data: JSON.stringify(payload) })
  }
}

type RealtimeSource = Parameters<typeof attachNotificationRealtimeHandlers>[0]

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
    resetQueries: vi.fn().mockResolvedValue(undefined),
    invalidateQueries: vi.fn().mockResolvedValue(undefined),
  }) as unknown as QueryClient & {
    resetQueries: ReturnType<typeof vi.fn>
    invalidateQueries: ReturnType<typeof vi.fn>
  }

const attach = (source: FakeEventSource, queryClient: QueryClient, onConnectedChange = vi.fn()) =>
  attachNotificationRealtimeHandlers(
    source as unknown as RealtimeSource,
    queryClient,
    onConnectedChange,
  )

beforeEach(() => {
  FakeEventSource.instances.length = 0
  vi.stubGlobal('EventSource', FakeEventSource)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('resolveNotificationRefetchInterval', () => {
  it('已连接时停止轮询，否则保留 30s 轮询', () => {
    expect(resolveNotificationRefetchInterval(true)).toBe(false)
    expect(resolveNotificationRefetchInterval(false)).toBe(30_000)
  })
})

describe('attachNotificationRealtimeHandlers', () => {
  it('合法通知事件重置列表到第一页并刷新未读数', async () => {
    const source = new FakeEventSource('http://localhost/stream')
    const queryClient = createQueryClient()
    attach(source, queryClient)

    source.emitNotification(validPayload)

    await vi.waitFor(() => {
      expect(queryClient.resetQueries).toHaveBeenCalledTimes(1)
    })
    expect(queryClient.resetQueries).toHaveBeenCalledWith({
      queryKey: ['notifications', 'list'],
    })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['notifications', 'unreadCount'],
    })
    expect(queryClient.invalidateQueries).toHaveBeenCalledTimes(1)
  })

  it('非法 JSON 或非法负载的通知事件被忽略', async () => {
    const source = new FakeEventSource('http://localhost/stream')
    const queryClient = createQueryClient()
    attach(source, queryClient)

    source.emit(NOTIFICATION_REALTIME_EVENT, { data: '{bad-json' })
    source.emitNotification({ id: 1 })
    await Promise.resolve()

    expect(queryClient.resetQueries).not.toHaveBeenCalled()
    expect(queryClient.invalidateQueries).not.toHaveBeenCalled()
  })

  it('open 上报已连接并重置列表补齐查询，error 上报未连接', async () => {
    const source = new FakeEventSource('http://localhost/stream')
    const queryClient = createQueryClient()
    const onConnectedChange = vi.fn()
    attach(source, queryClient, onConnectedChange)

    source.emit('open')
    expect(onConnectedChange).toHaveBeenCalledWith(true)
    await vi.waitFor(() => {
      expect(queryClient.resetQueries).toHaveBeenCalledTimes(1)
    })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['notifications', 'unreadCount'],
    })

    source.emit('error')
    expect(onConnectedChange).toHaveBeenLastCalledWith(false)
  })

  it('合法通知事件递增到达序号并通知订阅者，非法负载与清理后不触发', () => {
    const source = new FakeEventSource('http://localhost/stream')
    const queryClient = createQueryClient()
    const cleanup = attach(source, queryClient)
    const before = getNotificationArrivalSnapshot()
    const listener = vi.fn()
    const unsubscribe = subscribeNotificationArrival(listener)

    source.emitNotification(validPayload)
    expect(getNotificationArrivalSnapshot()).toBe(before + 1)
    expect(listener).toHaveBeenCalledTimes(1)

    source.emitNotification({ id: 1 })
    expect(getNotificationArrivalSnapshot()).toBe(before + 1)
    expect(listener).toHaveBeenCalledTimes(1)

    unsubscribe()
    cleanup()
    source.emitNotification(validPayload)
    expect(getNotificationArrivalSnapshot()).toBe(before + 1)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('清理后不再响应旧连接的事件与状态变化', async () => {
    const source = new FakeEventSource('http://localhost/stream')
    const queryClient = createQueryClient()
    const onConnectedChange = vi.fn()
    const cleanup = attach(source, queryClient, onConnectedChange)

    cleanup()
    source.emitNotification(validPayload)
    source.emit('open')
    await Promise.resolve()

    expect(queryClient.resetQueries).not.toHaveBeenCalled()
    expect(queryClient.invalidateQueries).not.toHaveBeenCalled()
    expect(onConnectedChange).not.toHaveBeenCalled()
  })
})

describe('connectNotificationRealtime', () => {
  it('携带凭证连接 SSE 端点，连接状态随 open/error 变化并在清理后关闭', () => {
    const queryClient = createQueryClient()

    const cleanup = connectNotificationRealtime(queryClient)
    const source = FakeEventSource.instances[0]
    expect(source).toBeDefined()
    expect(source?.url).toBe(`${env.apiBaseUrl}/api/notifications/stream`)
    expect(source?.options).toEqual({ withCredentials: true })
    expect(getNotificationRealtimeSnapshot()).toBe(false)

    source?.emit('open')
    expect(getNotificationRealtimeSnapshot()).toBe(true)

    source?.emit('error')
    expect(getNotificationRealtimeSnapshot()).toBe(false)

    cleanup()
    expect(source?.close).toHaveBeenCalledTimes(1)
    expect(getNotificationRealtimeSnapshot()).toBe(false)
  })
})
