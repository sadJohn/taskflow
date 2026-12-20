import type { NotificationJobPayload } from './notification-job.schema.js'

export const NOTIFICATION_ENQUEUER = Symbol('NOTIFICATION_ENQUEUER')

export interface NotificationEnqueuer {
  enqueue(payload: NotificationJobPayload): Promise<boolean>
}

/** 未配置 REDIS_URL 时的空操作实现，业务调用方无需感知作业队列是否启用。 */
export const disabledNotificationEnqueuer: NotificationEnqueuer = {
  enqueue: async () => false,
}
