import type { Database } from '@repo/db'
import { NotificationOutboxRepository } from '../../src/modules/notifications/outbox/notification-outbox.repository.js'
import { NotificationOutboxService } from '../../src/modules/notifications/outbox/notification-outbox.service.js'
import { OwnershipNotifier } from '../../src/modules/notifications/ownership-notifier.service.js'
import { disabledNotificationEnqueuer } from '../../src/modules/notifications/queue/notification-enqueuer.js'

/** 集成测试用：走真实 Outbox 落库，但禁用队列投递。 */
export function createOwnershipNotifier(db: Database): OwnershipNotifier {
  return new OwnershipNotifier(
    new NotificationOutboxService(
      new NotificationOutboxRepository(db),
      disabledNotificationEnqueuer,
    ),
  )
}
