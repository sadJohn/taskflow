import { NOTIFICATION_SSE_EVENT } from '@repo/shared'
import type { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { attachSseHandlers, connectSse, type SseActions } from '@/features/sse/sse-client'
import { env } from '@/lib/env'
import { subscribeNotificationArrival, useSseStore } from '@/stores/sse-store'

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
    this.emit(NOTIFICATION_SSE_EVENT, { data: JSON.stringify(payload) })
  }
}

type SseSource = Parameters<typeof attachSseHandlers>[0]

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

const createActions = (overrides: Partial<SseActions> = {}): SseActions => ({
  setConnected: useSseStore.getState().setConnected,
  bumpArrival: useSseStore.getState().bumpArrival,
  ...overrides,
})

const attach = (source: FakeEventSource, queryClient: QueryClient, actions = createActions()) =>
  attachSseHandlers(source as unknown as SseSource, queryClient, actions)

beforeEach(() => {
  FakeEventSource.instances.length = 0
  vi.stubGlobal('EventSource', FakeEventSource)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('attachSseHandlers', () => {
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

    source.emit(NOTIFICATION_SSE_EVENT, { data: '{bad-json' })
    source.emitNotification({ id: 1 })
    await Promise.resolve()

    expect(queryClient.resetQueries).not.toHaveBeenCalled()
    expect(queryClient.invalidateQueries).not.toHaveBeenCalled()
  })

  it('open 上报已连接并重置列表补齐查询，error 上报未连接', async () => {
    const source = new FakeEventSource('http://localhost/stream')
    const queryClient = createQueryClient()
    const setConnected = vi.fn()
    attach(source, queryClient, createActions({ setConnected }))

    source.emit('open')
    expect(setConnected).toHaveBeenCalledWith(true)
    await vi.waitFor(() => {
      expect(queryClient.resetQueries).toHaveBeenCalledTimes(1)
    })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['notifications', 'unreadCount'],
    })

    source.emit('error')
    expect(setConnected).toHaveBeenLastCalledWith(false)
  })

  it('合法通知事件递增到达序号并通知订阅者，非法负载与清理后不触发', () => {
    const source = new FakeEventSource('http://localhost/stream')
    const queryClient = createQueryClient()
    const cleanup = attach(source, queryClient)
    const before = useSseStore.getState().arrivalVersion
    const listener = vi.fn()
    const unsubscribe = subscribeNotificationArrival(listener)

    source.emitNotification(validPayload)
    expect(useSseStore.getState().arrivalVersion).toBe(before + 1)
    expect(listener).toHaveBeenCalledTimes(1)

    source.emitNotification({ id: 1 })
    expect(useSseStore.getState().arrivalVersion).toBe(before + 1)
    expect(listener).toHaveBeenCalledTimes(1)

    unsubscribe()
    cleanup()
    source.emitNotification(validPayload)
    expect(useSseStore.getState().arrivalVersion).toBe(before + 1)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('连接状态变化不触发通知到达订阅者', () => {
    const source = new FakeEventSource('http://localhost/stream')
    const queryClient = createQueryClient()
    const cleanup = attach(source, queryClient)
    const listener = vi.fn()
    const unsubscribe = subscribeNotificationArrival(listener)

    source.emit('open')
    source.emit('error')
    expect(listener).not.toHaveBeenCalled()

    unsubscribe()
    cleanup()
  })

  it('清理后不再响应旧连接的事件与状态变化', async () => {
    const source = new FakeEventSource('http://localhost/stream')
    const queryClient = createQueryClient()
    const setConnected = vi.fn()
    const cleanup = attach(source, queryClient, createActions({ setConnected }))

    cleanup()
    source.emitNotification(validPayload)
    source.emit('open')
    await Promise.resolve()

    expect(queryClient.resetQueries).not.toHaveBeenCalled()
    expect(queryClient.invalidateQueries).not.toHaveBeenCalled()
    expect(setConnected).not.toHaveBeenCalled()
  })
})

describe('connectSse', () => {
  it('携带凭证连接 SSE 端点，连接状态随 open/error 变化并在清理后关闭', () => {
    const queryClient = createQueryClient()

    const cleanup = connectSse(queryClient, createActions())
    const source = FakeEventSource.instances[0]
    expect(source).toBeDefined()
    expect(source?.url).toBe(`${env.apiBaseUrl}/api/sse/stream`)
    expect(source?.options).toEqual({ withCredentials: true })
    expect(useSseStore.getState().connected).toBe(false)

    source?.emit('open')
    expect(useSseStore.getState().connected).toBe(true)

    source?.emit('error')
    expect(useSseStore.getState().connected).toBe(false)

    cleanup()
    expect(source?.close).toHaveBeenCalledTimes(1)
    expect(useSseStore.getState().connected).toBe(false)
  })
})
