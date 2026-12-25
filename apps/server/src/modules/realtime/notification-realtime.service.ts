import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common'
import { NOTIFICATION_REALTIME_EVENT, type NotificationDto } from '@repo/shared'

export const SSE_HEARTBEAT_INTERVAL_MS = 20_000

export interface NotificationSseResponse {
  write(chunk: string): unknown
  end(): unknown
  readonly writableEnded: boolean
}

interface SseConnection {
  response: NotificationSseResponse
  heartbeat: ReturnType<typeof setInterval>
  release: () => void
}

/**
 * 通知 SSE 连接注册表（单实例内存）。负责按用户维护连接、心跳保活、
 * 事件帧写入与关闭清理，配合优雅停机避免长连接阻塞 httpServer.close。
 */
@Injectable()
export class NotificationRealtimeService implements OnModuleDestroy {
  private readonly logger = new Logger(NotificationRealtimeService.name)
  private readonly connections = new Map<string, Set<SseConnection>>()

  register(userId: string, response: NotificationSseResponse): () => void {
    let released = false
    const connection: SseConnection = {
      response,
      heartbeat: setInterval(
        () => this.writeFrame(userId, connection, ': ping\n\n'),
        SSE_HEARTBEAT_INTERVAL_MS,
      ),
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
      }
    }

    const set = this.connections.get(userId)
    if (set) {
      set.add(connection)
    } else {
      this.connections.set(userId, new Set([connection]))
    }

    return releaseConnection
  }

  /** 尽力而为的实时推送；数据库与 REST 已持久化，失败只记录日志不影响调用方。 */
  publishNotification(userId: string, notification: NotificationDto): void {
    const set = this.connections.get(userId)
    if (!set) return
    const frame = `event: ${NOTIFICATION_REALTIME_EVENT}\ndata: ${JSON.stringify(notification)}\n\n`
    for (const connection of [...set]) {
      this.writeFrame(userId, connection, frame)
    }
  }

  onModuleDestroy(): void {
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

  private writeFrame(userId: string, connection: SseConnection, frame: string): void {
    try {
      connection.response.write(frame)
    } catch (error) {
      this.logger.warn(
        { userId, err: error instanceof Error ? error : new Error(String(error)) },
        '通知实时推送写入失败',
      )
      connection.release()
    }
  }
}
