import { Global, Module } from '@nestjs/common'
import { NotificationRealtimeController } from './notification-realtime.controller.js'
import { NotificationRealtimeService } from './notification-realtime.service.js'

/** 全局模块：队列处理器等业务模块无需显式导入即可注入实时推送服务。 */
@Global()
@Module({
  controllers: [NotificationRealtimeController],
  providers: [NotificationRealtimeService],
  exports: [NotificationRealtimeService],
})
export class RealtimeModule {}
