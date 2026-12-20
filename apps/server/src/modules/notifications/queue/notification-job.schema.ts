import { notificationDataSchema, notificationTypeSchema } from '@repo/shared'
import { z } from 'zod'

export const notificationJobPayloadSchema = z.object({
  recipientId: z.string().min(1),
  type: notificationTypeSchema,
  taskId: z.string().min(1).nullable(),
  dedupeKey: z.string().min(1).max(200),
  data: notificationDataSchema,
})

export type NotificationJobPayload = z.infer<typeof notificationJobPayloadSchema>
