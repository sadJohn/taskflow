import { z } from 'zod'
import { decodeCursor } from '../utils/pagination.js'
import { cursorPaginationQuerySchema } from './pagination.js'

// 服务端推送 → 前端订阅的通知事件契约，前后端必须保持一致
export const NOTIFICATION_SSE_EVENT = 'notification:new'

export const NOTIFICATION_TYPES = [
  'task_assigned',
  'task_commented',
  'task_due_soon',
  'task_overdue',
  'daily_summary',
  'project_ownership_transferred',
  'organization_ownership_transferred',
  'organization_member_joined',
  'organization_member_left',
  'organization_member_removed',
  'project_member_added',
  'project_member_removed',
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
  // 所有权变更与成员移除类通知的上下文（无关联任务，taskId 为 null）
  projectTitle: z.string().min(1).optional(),
  organizationName: z.string().min(1).optional(),
  unassignedCount: z.number().int().nonnegative().optional(),
})

export const notificationDtoSchema = z.object({
  id: z.string(),
  type: notificationTypeSchema,
  taskId: z.string().nullable(),
  data: notificationDataSchema,
  readAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
})

export const notificationJobPayloadSchema = z.object({
  recipientId: z.string().min(1),
  type: notificationTypeSchema,
  taskId: z.string().min(1).nullable(),
  dedupeKey: z.string().min(1).max(200),
  data: notificationDataSchema,
  // 可选：携带来源请求的 requestId，供 Worker 日志串联；兼容历史 Outbox 行与定时任务作业
  requestId: z.string().min(1).optional(),
})

export const notificationListQuerySchema = cursorPaginationQuerySchema.extend({
  // query string 只接受 "true" / "false"；用 z.coerce.boolean 会把 "false" 误判为 true
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
  // 游标必须可解码为合法的 (createdAt, id)，非法游标按校验失败返回 400
  cursor: z
    .string()
    .min(1)
    .refine((value) => decodeCursor(value) !== null)
    .optional(),
})

export const unreadCountSchema = z.object({
  count: z.number().int().nonnegative(),
})

export const markAllReadResultSchema = z.object({
  updated: z.number().int().nonnegative(),
})

export type NotificationType = z.infer<typeof notificationTypeSchema>
export type NotificationSummary = z.infer<typeof notificationSummarySchema>
export type NotificationData = z.infer<typeof notificationDataSchema>
export type NotificationDto = z.infer<typeof notificationDtoSchema>
export type NotificationJobPayload = z.infer<typeof notificationJobPayloadSchema>
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>
export type UnreadCountDto = z.infer<typeof unreadCountSchema>
export type MarkAllReadResultDto = z.infer<typeof markAllReadResultSchema>
