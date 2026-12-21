import { NOTIFICATION_REALTIME_EVENT, notificationDtoSchema } from '@repo/shared'
import type { QueryClient } from '@tanstack/react-query'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'
import { io, type Socket } from 'socket.io-client'
import { env } from '@/lib/env'
import { invalidateNotificationQueries, NOTIFICATION_POLL_INTERVAL_MS } from './notification-query'

type RealtimeSocket = Pick<Socket, 'on' | 'off' | 'disconnect'>

export function resolveNotificationRefetchInterval(connected: boolean): number | false {
  return connected ? false : NOTIFICATION_POLL_INTERVAL_MS
}

export function attachNotificationRealtimeHandlers(
  socket: RealtimeSocket,
  queryClient: QueryClient,
  onConnectedChange: (connected: boolean) => void,
): () => void {
  const handleConnect = () => {
    onConnectedChange(true)
    // 断线期间可能漏掉事件，重连成功后重新拉取一次对齐
    void invalidateNotificationQueries(queryClient)
  }
  const handleDisconnect = () => onConnectedChange(false)
  const handleConnectError = () => onConnectedChange(false)
  const handleNotification = (payload: unknown) => {
    if (!notificationDtoSchema.safeParse(payload).success) return
    publishNotificationArrival()
    // 复用现有 REST 查询与 TanStack Query 缓存，由服务端数据作为权威来源
    void invalidateNotificationQueries(queryClient)
  }
  socket.on('connect', handleConnect)
  socket.on('disconnect', handleDisconnect)
  socket.on('connect_error', handleConnectError)
  socket.on(NOTIFICATION_REALTIME_EVENT, handleNotification)
  return () => {
    socket.off('connect', handleConnect)
    socket.off('disconnect', handleDisconnect)
    socket.off('connect_error', handleConnectError)
    socket.off(NOTIFICATION_REALTIME_EVENT, handleNotification)
  }
}

let activeSocket: Socket | null = null
let connected = false
const listeners = new Set<() => void>()

function setConnected(next: boolean): void {
  if (connected === next) return
  connected = next
  for (const listener of listeners) listener()
}

export function connectNotificationRealtime(queryClient: QueryClient): () => void {
  const socket = io(env.apiBaseUrl, { withCredentials: true })
  activeSocket = socket
  const detach = attachNotificationRealtimeHandlers(socket, queryClient, (next) => {
    if (activeSocket === socket) setConnected(next)
  })
  return () => {
    detach()
    socket.disconnect()
    if (activeSocket === socket) {
      activeSocket = null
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
