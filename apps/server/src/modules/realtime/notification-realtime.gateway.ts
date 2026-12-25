import { Logger } from '@nestjs/common'
import { type OnGatewayConnection, type OnGatewayInit, WebSocketGateway } from '@nestjs/websockets'
import { NOTIFICATION_REALTIME_EVENT, type NotificationDto } from '@repo/shared'
import type { Server, Socket } from 'socket.io'
import { resolveAllowedCorsOrigin } from '../../config/cors.js'
import { env } from '../../config/env.js'
import { AuthService } from '../auth/auth.service.js'

export function userRoom(userId: string): string {
  return `user:${userId}`
}

@WebSocketGateway({
  cors: {
    origin: resolveAllowedCorsOrigin({ corsOrigins: env.CORS_ORIGINS, nodeEnv: env.NODE_ENV }),
    credentials: true,
  },
})
export class NotificationRealtimeGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly logger = new Logger(NotificationRealtimeGateway.name)
  private server: Server | null = null

  constructor(private readonly authService: AuthService) {}

  afterInit(server: Server): void {
    this.server = server
    // 握手阶段校验 Better Auth 会话：未登录连接在建立前拒绝，避免短暂加入任何房间
    server.use(async (socket, next) => {
      try {
        const user = await this.authService.getSession(socket.handshake.headers)
        if (!user) {
          next(new Error('unauthorized'))
          return
        }
        socket.data.userId = user.id
        next()
      } catch (error) {
        this.logger.warn(
          { err: error instanceof Error ? error : new Error(String(error)) },
          'Socket 握手认证失败',
        )
        next(new Error('unauthorized'))
      }
    })
  }

  async handleConnection(client: Socket): Promise<void> {
    const userId = client.data.userId as string | undefined
    if (!userId) {
      client.disconnect(true)
      return
    }
    await client.join(userRoom(userId))
  }

  /** 尽力而为的实时推送；数据库与 REST 已持久化，失败只记录日志不影响调用方。 */
  publishNotification(userId: string, notification: NotificationDto): void {
    if (!this.server) return
    this.server.to(userRoom(userId)).emit(NOTIFICATION_REALTIME_EVENT, notification)
  }
}
