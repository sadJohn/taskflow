import { Global, Module } from '@nestjs/common'
import { NotificationRealtimeGateway } from './notification-realtime.gateway.js'

/** 全局模块：队列处理器等业务模块无需显式导入即可注入实时网关。 */
@Global()
@Module({
  providers: [NotificationRealtimeGateway],
  exports: [NotificationRealtimeGateway],
})
export class RealtimeModule {}
