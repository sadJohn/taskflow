import type { NestWorkerOptions } from '@nestjs/bullmq'

export const NOTIFICATION_QUEUE = 'taskflow-notifications'

export const NOTIFICATION_PRODUCER_QUEUE = Symbol('NOTIFICATION_PRODUCER_QUEUE')

export const NOTIFICATION_JOB_NAMES = {
  SendNotification: 'send-notification',
} as const

export const NOTIFICATION_WORKER_OPTIONS = {
  concurrency: 5,
  lockDuration: 30_000,
  stalledInterval: 30_000,
  maxStalledCount: 1,
} satisfies NestWorkerOptions
