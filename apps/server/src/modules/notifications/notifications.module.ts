import { Module } from '@nestjs/common'
import { DatabaseModule } from '../database/database.module.js'
import { NotificationController } from './notification.controller.js'
import { NotificationRepository } from './notification.repository.js'
import { NotificationService } from './notification.service.js'
import { NotificationJobRepository } from './notification-job.repository.js'
import { NotificationOutboxRepository } from './outbox/notification-outbox.repository.js'

@Module({
  imports: [DatabaseModule],
  controllers: [NotificationController],
  providers: [
    NotificationRepository,
    NotificationService,
    NotificationJobRepository,
    NotificationOutboxRepository,
  ],
  exports: [
    NotificationRepository,
    NotificationService,
    NotificationJobRepository,
    NotificationOutboxRepository,
  ],
})
export class NotificationsModule {}
