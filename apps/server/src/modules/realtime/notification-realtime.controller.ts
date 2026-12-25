import { Controller, Get, Res, UseGuards } from '@nestjs/common'
import type { NodeResponse } from '@nestjs/platform-node'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import type { SessionUser } from '../auth/auth.service.js'
import { NotificationRealtimeService } from './notification-realtime.service.js'

@Controller('notifications')
export class NotificationRealtimeController {
  constructor(private readonly realtime: NotificationRealtimeService) {}

  // 使用非 passthrough 的 @Res() 直接接管响应流，避免全局 ResponseInterceptor 包装 SSE 帧
  @Get('stream')
  @UseGuards(AuthGuard)
  stream(@CurrentUser() user: SessionUser, @Res() response: NodeResponse): void {
    response.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
    response.setHeader('Cache-Control', 'no-cache, no-transform')
    response.setHeader('Connection', 'keep-alive')
    response.setHeader('X-Accel-Buffering', 'no')
    response.flushHeaders()
    response.write(': connected\n\n')
    const unsubscribe = this.realtime.register(user.id, response)
    response.on('close', unsubscribe)
  }
}
