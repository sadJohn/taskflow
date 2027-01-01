import { Global, Module } from '@nestjs/common'
import { ProjectModule } from '../projects/project.module.js'
import { PresenceController } from './presence.controller.js'
import { PresenceService } from './presence.service.js'
import { SseConnectionService } from './sse-connection.service.js'
import { SseEvents } from './sse-events.js'
import { SsePubSubService } from './sse-pubsub.service.js'
import { SseStreamController } from './sse-stream.controller.js'

/** 全局模块：队列处理器等业务模块无需显式导入即可注入实时推送服务。 */
@Global()
@Module({
  imports: [ProjectModule],
  controllers: [SseStreamController, PresenceController],
  providers: [SseEvents, SseConnectionService, PresenceService, SsePubSubService],
  exports: [SseConnectionService, PresenceService, SseEvents, SsePubSubService],
})
export class SseModule {}
