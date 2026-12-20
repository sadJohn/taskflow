import { BullModule } from '@nestjs/bullmq'
import { type DynamicModule, Module } from '@nestjs/common'
import { env } from '../../../config/env.js'
import { NotificationsModule } from '../notifications.module.js'
import { NotificationProcessor } from './notification.processor.js'
import { disabledNotificationEnqueuer, NOTIFICATION_ENQUEUER } from './notification-enqueuer.js'
import { NOTIFICATION_QUEUE } from './notification-queue.constants.js'
import { NotificationQueueService } from './notification-queue.service.js'

@Module({})
// biome-ignore lint/complexity/noStaticOnlyClass: NestJS 动态模块需通过类上的静态 register() 条件注册
export class NotificationQueueModule {
  static register(): DynamicModule {
    if (!env.REDIS_URL) {
      return {
        global: true,
        module: NotificationQueueModule,
        providers: [{ provide: NOTIFICATION_ENQUEUER, useValue: disabledNotificationEnqueuer }],
        exports: [NOTIFICATION_ENQUEUER],
      }
    }

    return {
      global: true,
      module: NotificationQueueModule,
      imports: [BullModule.registerQueue({ name: NOTIFICATION_QUEUE }), NotificationsModule],
      providers: [
        NotificationQueueService,
        NotificationProcessor,
        { provide: NOTIFICATION_ENQUEUER, useExisting: NotificationQueueService },
      ],
      exports: [NOTIFICATION_ENQUEUER],
    }
  }
}
