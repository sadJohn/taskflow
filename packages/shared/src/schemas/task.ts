import { z } from 'zod'
import { paginationQuerySchema, sortOrderSchema } from './pagination.js'

export const TASK_STATUSES = ['todo', 'in_progress', 'completed'] as const
export const taskStatusSchema = z.enum(TASK_STATUSES)
export type TaskStatus = z.infer<typeof taskStatusSchema>

export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const
export const taskPrioritySchema = z.enum(TASK_PRIORITIES)
export type TaskPriority = z.infer<typeof taskPrioritySchema>

export const TASK_TITLE_MAX_LENGTH = 200
export const TASK_DESCRIPTION_MAX_LENGTH = 5000

export const taskSchema = z.object({
  id: z.string(),
  userId: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  status: taskStatusSchema,
  priority: taskPrioritySchema,
  dueAt: z.iso.datetime().nullable(),
  projectId: z.string().nullable(),
  assigneeId: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /** 最近一次进入已完成状态的时间；未完成时为 null */
  completedAt: z.iso.datetime().nullable(),
})

/** 创建与更新共用的字段规则，避免两处重复维护（默认值只在创建时追加） */
const taskInputShape = {
  title: z.string().trim().min(1).max(TASK_TITLE_MAX_LENGTH),
  description: z.string().max(TASK_DESCRIPTION_MAX_LENGTH).nullable().optional(),
  status: taskStatusSchema,
  priority: taskPrioritySchema,
  dueAt: z.iso.datetime({ offset: true }).nullable().optional(),
  projectId: z.string().nullable().optional(),
  assigneeId: z.string().nullable().optional(),
} satisfies z.ZodRawShape

export const createTaskSchema = z.object(taskInputShape).extend({
  status: taskStatusSchema.default('todo'),
  priority: taskPrioritySchema.default('medium'),
})

export const updateTaskSchema = z
  .object(taskInputShape)
  .partial()
  .refine((value) => Object.keys(value).length > 0)

export const taskListQuerySchema = paginationQuerySchema.extend({
  status: taskStatusSchema.optional(),
  priority: taskPrioritySchema.optional(),
  q: z.string().trim().max(100).optional(),
  projectId: z.string().optional(),
  dueFrom: z.iso.datetime({ offset: true }).optional(),
  dueTo: z.iso.datetime({ offset: true }).optional(),
  sortBy: z.enum(['createdAt', 'updatedAt', 'dueAt']).default('createdAt'),
  sortOrder: sortOrderSchema.default('desc'),
})

export type TaskDto = z.infer<typeof taskSchema>
/** 客户端可发送的创建请求体：带默认值的字段可省略 */
export type CreateTaskPayload = z.input<typeof createTaskSchema>
/** 服务端校验后的创建入参：默认值已填充，status / priority 必有值 */
export type CreateTaskInput = z.output<typeof createTaskSchema>
export type TaskListQuery = z.infer<typeof taskListQuerySchema>
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>
