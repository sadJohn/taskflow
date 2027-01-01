import { PRESENCE_SSE_EVENT } from '@repo/shared'
import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { presenceKeys } from '@/features/presence/presence-query'
import { attachSseHandlers, type SseActions } from '@/features/sse/sse-client'
import { useSseStore } from '@/stores/sse-store'

type SseSource = Parameters<typeof attachSseHandlers>[0]

const actions: SseActions = {
  setConnected: useSseStore.getState().setConnected,
  bumpArrival: useSseStore.getState().bumpArrival,
}

const isUserOnline = (queryClient: QueryClient, userId: string): boolean =>
  (queryClient.getQueryData<Set<string>>(presenceKeys.all) ?? new Set()).has(userId)

/** 最小 SseSource 假对象：记录监听者并支持手动派发合成事件。 */
class FakeSseSource {
  private readonly handlers = new Map<string, Set<(event: unknown) => void>>()

  readonly addEventListener = vi.fn((type: string, listener: (event: unknown) => void) => {
    const set = this.handlers.get(type) ?? new Set()
    set.add(listener)
    this.handlers.set(type, set)
  })

  readonly removeEventListener = vi.fn((type: string, listener: (event: unknown) => void) => {
    this.handlers.get(type)?.delete(listener)
  })

  readonly close = vi.fn()

  /** 派发合成事件（{ type, data }），与 SSE MessageEvent 形状一致。 */
  emit(type: string, data: string): void {
    for (const listener of this.handlers.get(type) ?? []) listener({ type, data })
  }
}

describe('attachSseHandlers presence 接线', () => {
  it('收到 presence:update 事件时应用合法 PresenceChange 到 presence 缓存', () => {
    const source = new FakeSseSource()
    const queryClient = new QueryClient()
    queryClient.setQueryData(presenceKeys.all, new Set(['u0']))
    const detach = attachSseHandlers(source as unknown as SseSource, queryClient, actions)
    expect(source.addEventListener).toHaveBeenCalledWith(PRESENCE_SSE_EVENT, expect.any(Function))

    source.emit(PRESENCE_SSE_EVENT, JSON.stringify({ userId: 'u1', online: true }))

    expect(isUserOnline(queryClient, 'u1')).toBe(true)
    expect(isUserOnline(queryClient, 'u0')).toBe(true)

    source.emit(PRESENCE_SSE_EVENT, JSON.stringify({ userId: 'u1', online: false }))
    expect(isUserOnline(queryClient, 'u1')).toBe(false)

    detach()
  })

  it('非法 JSON 或缺字段的 presence 事件被静默忽略且状态不变', () => {
    const source = new FakeSseSource()
    const queryClient = new QueryClient()
    const detach = attachSseHandlers(source as unknown as SseSource, queryClient, actions)
    expect(isUserOnline(queryClient, 'u2')).toBe(false)

    expect(() => {
      source.emit(PRESENCE_SSE_EVENT, 'not-json')
      source.emit(PRESENCE_SSE_EVENT, '{"userId":"u2"}')
      source.emit(PRESENCE_SSE_EVENT, JSON.stringify({ userId: 'u2', online: 'yes' }))
    }).not.toThrow()

    expect(isUserOnline(queryClient, 'u2')).toBe(false)

    detach()
  })

  it('detach 同时移除 presence 监听者，后续事件不再生效', () => {
    const source = new FakeSseSource()
    const queryClient = new QueryClient()
    const detach = attachSseHandlers(source as unknown as SseSource, queryClient, actions)

    detach()

    expect(source.removeEventListener).toHaveBeenCalledWith(
      PRESENCE_SSE_EVENT,
      expect.any(Function),
    )

    source.emit(PRESENCE_SSE_EVENT, JSON.stringify({ userId: 'u3', online: true }))

    expect(isUserOnline(queryClient, 'u3')).toBe(false)
  })
})
