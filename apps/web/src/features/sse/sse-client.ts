import {
  NOTIFICATION_SSE_EVENT,
  notificationDtoSchema,
  PRESENCE_SSE_EVENT,
  presenceChangeSchema,
} from '@repo/shared'
import type { QueryClient } from '@tanstack/react-query'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { env } from '@/lib/env'
import { useSseStore } from '@/stores/sse-store'
import { resetNotificationListQueries } from '../notifications/notification-query'
import { applyPresenceChange } from '../presence/presence-query'

export type SseSource = Pick<EventSource, 'addEventListener' | 'removeEventListener' | 'close'>

export interface SseActions {
  setConnected: (connected: boolean) => void
  bumpArrival: () => void
}

export function attachSseHandlers(
  source: SseSource,
  queryClient: QueryClient,
  actions: SseActions,
): () => void {
  const handleOpen = () => {
    actions.setConnected(true)
    // 断线期间可能漏掉事件，重连成功后重置到第一页对齐
    void resetNotificationListQueries(queryClient)
  }
  const handleError = () => actions.setConnected(false)
  const handleNotification = (event: Event) => {
    let payload: unknown
    try {
      payload = JSON.parse((event as MessageEvent<string>).data)
    } catch {
      return
    }
    if (!notificationDtoSchema.safeParse(payload).success) return
    actions.bumpArrival()
    // 新通知插入头部会让已加载的游标页边界失效，重置回第一页并刷新未读数
    void resetNotificationListQueries(queryClient)
  }
  const handlePresence = (event: Event) => {
    let payload: unknown
    try {
      payload = JSON.parse((event as MessageEvent<string>).data)
    } catch {
      return
    }
    const parsed = presenceChangeSchema.safeParse(payload)
    if (!parsed.success) return
    applyPresenceChange(queryClient, parsed.data)
  }
  source.addEventListener('open', handleOpen)
  source.addEventListener('error', handleError)
  source.addEventListener(NOTIFICATION_SSE_EVENT, handleNotification)
  source.addEventListener(PRESENCE_SSE_EVENT, handlePresence)
  return () => {
    source.removeEventListener('open', handleOpen)
    source.removeEventListener('error', handleError)
    source.removeEventListener(NOTIFICATION_SSE_EVENT, handleNotification)
    source.removeEventListener(PRESENCE_SSE_EVENT, handlePresence)
  }
}

let activeSource: EventSource | null = null

export function connectSse(queryClient: QueryClient, actions: SseActions): () => void {
  const source = new EventSource(`${env.apiBaseUrl}/api/sse/stream`, {
    withCredentials: true,
  })
  activeSource = source
  // 单实例保护：旧连接的 open/error 不得覆盖新连接的在线状态
  const scopedActions: SseActions = {
    ...actions,
    setConnected: (next) => {
      if (activeSource === source) actions.setConnected(next)
    },
  }
  const detach = attachSseHandlers(source, queryClient, scopedActions)
  return () => {
    detach()
    source.close()
    if (activeSource === source) {
      activeSource = null
      actions.setConnected(false)
    }
  }
}

export function useSse(): void {
  const queryClient = useQueryClient()
  const setConnected = useSseStore((state) => state.setConnected)
  const bumpArrival = useSseStore((state) => state.bumpArrival)
  useEffect(
    () => connectSse(queryClient, { setConnected, bumpArrival }),
    [queryClient, setConnected, bumpArrival],
  )
}
