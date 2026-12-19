import { z } from 'zod'
import { paginationQuerySchema } from './pagination.js'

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
  actorId: z.string(),
  actorName: z.string(),
  type: activityTypeSchema,
  data: activityDataSchema,
  createdAt: z.iso.datetime(),
})
export type ActivityDto = z.infer<typeof activitySchema>

export const activityListQuerySchema = paginationQuerySchema
export type ActivityListQuery = z.infer<typeof activityListQuerySchema>
