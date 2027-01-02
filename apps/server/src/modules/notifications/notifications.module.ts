import { Module } from '@nestjs/common'
import { DatabaseModule } from '../database/database.module.js'
import { NotificationController } from './notification.controller.js'
import { NotificationRepository } from './notification.repository.js'
import { NotificationService } from './notification.service.js'
import { NotificationJobRepository } from './notification-job.repository.js'
import { NotificationOutboxRepository } from './outbox/notification-outbox.repository.js'
import { OwnershipNotifier } from './ownership-notifier.service.js'
import { NotificationQueueModule } from './queue/notification-queue.module.js'

@Module({
  imports: [DatabaseModule, NotificationQueueModule],
  controllers: [NotificationController],
  providers: [
    NotificationRepository,
    NotificationService,
    NotificationJobRepository,
    NotificationOutboxRepository,
    OwnershipNotifier,
  ],
  exports: [
    NotificationRepository,
    NotificationService,
    NotificationJobRepository,
    NotificationOutboxRepository,
    OwnershipNotifier,
  ],
})
export class NotificationsModule {}
