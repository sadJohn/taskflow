import { NOTIFICATION_REALTIME_EVENT, notificationDtoSchema } from '@repo/shared'
import type { QueryClient } from '@tanstack/react-query'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'
import { env } from '@/lib/env'
import { NOTIFICATION_POLL_INTERVAL_MS, resetNotificationListQueries } from './notification-query'

export type NotificationRealtimeSource = Pick<
  EventSource,
  'addEventListener' | 'removeEventListener' | 'close'
>

export function resolveNotificationRefetchInterval(connected: boolean): number | false {
  return connected ? false : NOTIFICATION_POLL_INTERVAL_MS
}

export function attachNotificationRealtimeHandlers(
  source: NotificationRealtimeSource,
  queryClient: QueryClient,
  onConnectedChange: (connected: boolean) => void,
): () => void {
  const handleOpen = () => {
    onConnectedChange(true)
    // 断线期间可能漏掉事件，重连成功后重置到第一页对齐
    void resetNotificationListQueries(queryClient)
  }
  const handleError = () => onConnectedChange(false)
  const handleNotification = (event: Event) => {
    let payload: unknown
    try {
      payload = JSON.parse((event as MessageEvent<string>).data)
    } catch {
      return
    }
    if (!notificationDtoSchema.safeParse(payload).success) return
    publishNotificationArrival()
    // 新通知插入头部会让已加载的游标页边界失效，重置回第一页并刷新未读数
    void resetNotificationListQueries(queryClient)
  }
  source.addEventListener('open', handleOpen)
  source.addEventListener('error', handleError)
  source.addEventListener(NOTIFICATION_REALTIME_EVENT, handleNotification)
  return () => {
    source.removeEventListener('open', handleOpen)
    source.removeEventListener('error', handleError)
    source.removeEventListener(NOTIFICATION_REALTIME_EVENT, handleNotification)
  }
}

let activeSource: EventSource | null = null
let connected = false
const listeners = new Set<() => void>()

function setConnected(next: boolean): void {
  if (connected === next) return
  connected = next
  for (const listener of listeners) listener()
}

export function connectNotificationRealtime(queryClient: QueryClient): () => void {
  const source = new EventSource(`${env.apiBaseUrl}/api/notifications/stream`, {
    withCredentials: true,
  })
  activeSource = source
  const detach = attachNotificationRealtimeHandlers(source, queryClient, (next) => {
    if (activeSource === source) setConnected(next)
  })
  return () => {
    detach()
    source.close()
    if (activeSource === source) {
      activeSource = null
      setConnected(false)
    }
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getNotificationRealtimeSnapshot(): boolean {
  return connected
}

export function useNotificationRealtimeConnected(): boolean {
  return useSyncExternalStore(subscribe, getNotificationRealtimeSnapshot, () => false)
}

export function useNotificationRealtime(): void {
  const queryClient = useQueryClient()
  useEffect(() => connectNotificationRealtime(queryClient), [queryClient])
}

let arrivalVersion = 0
const arrivalListeners = new Set<() => void>()

function publishNotificationArrival(): void {
  arrivalVersion += 1
  for (const listener of arrivalListeners) listener()
}

export function getNotificationArrivalSnapshot(): number {
  return arrivalVersion
}

export function subscribeNotificationArrival(listener: () => void): () => void {
  arrivalListeners.add(listener)
  return () => {
    arrivalListeners.delete(listener)
  }
}

export function useNotificationArrivalVersion(): number {
  return useSyncExternalStore(subscribeNotificationArrival, getNotificationArrivalSnapshot, () => 0)
}
