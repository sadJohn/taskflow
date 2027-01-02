import { z } from 'zod'
import { decodeCursor } from '../utils/pagination.js'
import { cursorPaginationQuerySchema } from './pagination.js'

export const ACTIVITY_TYPES = [
  'task_created',
  'task_updated',
  'task_deleted',
  'comment_created',
] as const
export const activityTypeSchema = z.enum(ACTIVITY_TYPES)
export type ActivityType = z.infer<typeof activityTypeSchema>

export const ACTIVITY_CHANGE_FIELDS = [
  'title',
  'description',
  'status',
  'priority',
  'dueAt',
  'projectId',
  'assigneeId',
] as const
export const activityChangeFieldSchema = z.enum(ACTIVITY_CHANGE_FIELDS)
export type ActivityChangeField = z.infer<typeof activityChangeFieldSchema>

export const activityChangeSchema = z.object({
  field: activityChangeFieldSchema,
  from: z.string().nullable(),
  to: z.string().nullable(),
})
export type ActivityChange = z.infer<typeof activityChangeSchema>

export const activityDataSchema = z.object({
  taskId: z.string(),
  title: z.string(),
  commentId: z.string().optional(),
  changes: z.array(activityChangeSchema).optional(),
})
export type ActivityData = z.infer<typeof activityDataSchema>

export const activitySchema = z.object({
  id: z.string(),
  projectId: z.string().nullable(),
  taskId: z.string().nullable(),
  actorId: z.string().nullable(),
  actorName: z.string().nullable(),
  type: activityTypeSchema,
  data: activityDataSchema,
  createdAt: z.iso.datetime(),
})
export type ActivityDto = z.infer<typeof activitySchema>

// 活动记录只追加且按时间倒序展示，用 (createdAt, id) 游标定位下一页，避免新记录插入头部导致分页错位
export const activityListQuerySchema = cursorPaginationQuerySchema.extend({
  // 游标必须可解码为合法的 (createdAt, id)，非法游标按校验失败返回 400
  cursor: z
    .string()
    .min(1)
    .refine((value) => decodeCursor(value) !== null)
    .optional(),
})
export type ActivityListQuery = z.infer<typeof activityListQuerySchema>
