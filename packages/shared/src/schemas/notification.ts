import { z } from 'zod'

export const NOTIFICATION_TYPES = [
  'task_assigned',
  'task_commented',
  'task_due_soon',
  'task_overdue',
  'daily_summary',
] as const

export const notificationTypeSchema = z.enum(NOTIFICATION_TYPES)

export const notificationSummarySchema = z.object({
  todo: z.number().int().nonnegative(),
  inProgress: z.number().int().nonnegative(),
  overdue: z.number().int().nonnegative(),
})

export const notificationDataSchema = z.object({
  taskId: z.string().min(1).optional(),
  title: z.string().min(1).optional(),
  actorId: z.string().min(1).optional(),
  commentId: z.string().min(1).optional(),
  dueAt: z.iso.datetime().optional(),
  date: z.iso.date().optional(),
  summary: notificationSummarySchema.optional(),
})

export type NotificationType = z.infer<typeof notificationTypeSchema>
export type NotificationSummary = z.infer<typeof notificationSummarySchema>
export type NotificationData = z.infer<typeof notificationDataSchema>
