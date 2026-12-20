import { BullModule } from '@nestjs/bullmq'
import { type DynamicModule, Module } from '@nestjs/common'
import { Queue } from 'bullmq'
import { env } from '../../../config/env.js'
import { parseBullProducerConnection } from '../../jobs/bull-connection.js'
import { NotificationsModule } from '../notifications.module.js'
import { NotificationOutboxService } from '../outbox/notification-outbox.service.js'
import { NotificationProcessor } from './notification.processor.js'
import { disabledNotificationEnqueuer, NOTIFICATION_ENQUEUER } from './notification-enqueuer.js'
import { NOTIFICATION_PRODUCER_QUEUE, NOTIFICATION_QUEUE } from './notification-queue.constants.js'
import { NotificationQueueService } from './notification-queue.service.js'

@Module({})
// biome-ignore lint/complexity/noStaticOnlyClass: NestJS 动态模块需通过类上的静态 register() 条件注册
export class NotificationQueueModule {
  static register(): DynamicModule {
    const redisUrl = env.REDIS_URL
    if (!redisUrl) {
      return {
        global: true,
        module: NotificationQueueModule,
        imports: [NotificationsModule],
        providers: [
          NotificationOutboxService,
          { provide: NOTIFICATION_ENQUEUER, useValue: disabledNotificationEnqueuer },
        ],
        exports: [NOTIFICATION_ENQUEUER, NotificationOutboxService],
      }
    }

    return {
      global: true,
      module: NotificationQueueModule,
      imports: [BullModule.registerQueue({ name: NOTIFICATION_QUEUE }), NotificationsModule],
      providers: [
        {
          provide: NOTIFICATION_PRODUCER_QUEUE,
          useFactory: () =>
            new Queue(NOTIFICATION_QUEUE, {
              connection: parseBullProducerConnection(redisUrl),
            }),
        },
        NotificationQueueService,
        NotificationProcessor,
        NotificationOutboxService,
        { provide: NOTIFICATION_ENQUEUER, useExisting: NotificationQueueService },
      ],
      exports: [NOTIFICATION_ENQUEUER, NotificationOutboxService],
    }
  }
}
