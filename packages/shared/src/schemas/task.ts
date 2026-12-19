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
})

export const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(TASK_TITLE_MAX_LENGTH),
  description: z.string().max(TASK_DESCRIPTION_MAX_LENGTH).nullable().optional(),
  status: taskStatusSchema.default('todo'),
  priority: taskPrioritySchema.default('medium'),
  dueAt: z.iso.datetime({ offset: true }).nullable().optional(),
  projectId: z.string().nullable().optional(),
  assigneeId: z.string().nullable().optional(),
})

export const updateTaskSchema = z
  .object({
    title: z.string().trim().min(1).max(TASK_TITLE_MAX_LENGTH).optional(),
    description: z.string().max(TASK_DESCRIPTION_MAX_LENGTH).nullable().optional(),
    status: taskStatusSchema.optional(),
    priority: taskPrioritySchema.optional(),
    dueAt: z.iso.datetime({ offset: true }).nullable().optional(),
    projectId: z.string().nullable().optional(),
    assigneeId: z.string().nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0)

export const taskListQuerySchema = paginationQuerySchema.extend({
  status: taskStatusSchema.optional(),
  priority: taskPrioritySchema.optional(),
  q: z.string().trim().max(100).optional(),
  projectId: z.string().optional(),
  sortBy: z.enum(['createdAt', 'updatedAt', 'dueAt']).default('createdAt'),
  sortOrder: sortOrderSchema.default('desc'),
})

export type TaskDto = z.infer<typeof taskSchema>
export type CreateTaskInput = z.infer<typeof createTaskSchema>
export type TaskListQuery = z.infer<typeof taskListQuerySchema>
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>
