import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common'
import { NOTIFICATION_SSE_EVENT, type NotificationDto, PRESENCE_SSE_EVENT } from '@repo/shared'
import type { SseEventMap } from './sse-events.js'
import { SseEvents } from './sse-events.js'

export const SSE_HEARTBEAT_INTERVAL_MS = 20_000

interface SseConnection {
  response: SseResponse
  heartbeat: ReturnType<typeof setInterval>
  release: () => void
}

export interface SseResponse {
  write(chunk: string): unknown
  end(): unknown
  readonly writableEnded: boolean
}

/**
 * SSE 连接注册表（单实例内存）。负责按用户维护连接、心跳保活、
 * 各类事件帧写入与关闭清理，配合优雅停机避免长连接阻塞 httpServer.close。
 * 对业务逻辑与 Redis 一无所知：生命周期经 SseEvents 的 `sse.*` 对外广播，
 * 本地事件投递由 `*.deliver` 事件驱动。
 */
@Injectable()
export class SseConnectionService implements OnModuleDestroy, OnModuleInit {
  private readonly logger = new Logger(SseConnectionService.name)
  private readonly connections = new Map<string, Set<SseConnection>>()
  private unsubscribeDeliver: Array<() => void> = []

  constructor(private readonly sseEvents: SseEvents) {}

  onModuleInit(): void {
    this.unsubscribeDeliver = [
      this.sseEvents.on(
        'presence.deliver',
        ({ watchers, change }: SseEventMap['presence.deliver']) => {
          this.publishPresence(watchers, change)
        },
      ),
      this.sseEvents.on(
        'notification.deliver',
        ({ userId, notification }: SseEventMap['notification.deliver']) => {
          this.publishNotification(userId, notification)
        },
      ),
    ]
  }

  onModuleDestroy(): void {
    for (const unsubscribe of this.unsubscribeDeliver) unsubscribe()
    this.unsubscribeDeliver = []
    for (const set of this.connections.values()) {
      for (const connection of set) {
        clearInterval(connection.heartbeat)
        if (!connection.response.writableEnded) {
          connection.response.end()
        }
      }
    }
    this.connections.clear()
  }

  register(userId: string, response: SseResponse): () => void {
    let released = false
    const connection: SseConnection = {
      response,
      heartbeat: setInterval(() => {
        this.writeFrame(userId, connection, ': ping\n\n')
        this.sseEvents.emit('sse.heartbeat', { userId })
      }, SSE_HEARTBEAT_INTERVAL_MS),
      release: () => releaseConnection(),
    }
    connection.heartbeat.unref()

    const releaseConnection = () => {
      if (released) return
      released = true
      clearInterval(connection.heartbeat)
      const set = this.connections.get(userId)
      if (!set) return
      set.delete(connection)
      if (set.size === 0) {
        this.connections.delete(userId)
        this.sseEvents.emit('sse.disconnected', { userId })
      }
    }

    const existing = this.connections.get(userId)
    const isLocalOnlineStart = !existing
    if (existing) {
      existing.add(connection)
    } else {
      this.connections.set(userId, new Set([connection]))
    }
    if (isLocalOnlineStart) {
      this.sseEvents.emit('sse.connected', { userId })
    }

    return releaseConnection
  }

  /** 尽力而为的实时推送；数据库与 REST 已持久化，失败只记录日志不影响调用方。 */
  publishNotification(userId: string, notification: NotificationDto): void {
    const set = this.connections.get(userId)
    if (!set) return
    const frame = `event: ${NOTIFICATION_SSE_EVENT}\ndata: ${JSON.stringify(notification)}\n\n`
    for (const connection of [...set]) {
      this.writeFrame(userId, connection, frame)
    }
  }

  /** 尽力而为的本地 presence 直投：只写本实例上 watcher 的连接，watcher 列表去重。 */
  publishPresence(watchers: string[], change: SseEventMap['presence.publish']['change']): void {
    const frame = `event: ${PRESENCE_SSE_EVENT}\ndata: ${JSON.stringify(change)}\n\n`
    for (const userId of new Set(watchers)) {
      const set = this.connections.get(userId)
      if (!set) continue
      for (const connection of [...set]) {
        this.writeFrame(userId, connection, frame)
      }
    }
  }

  private writeFrame(userId: string, connection: SseConnection, frame: string): void {
    try {
      connection.response.write(frame)
    } catch (error) {
      this.logger.warn(
        { userId, err: error instanceof Error ? error : new Error(String(error)) },
        'SSE 事件帧写入失败',
      )
      connection.release()
    }
  }
}
