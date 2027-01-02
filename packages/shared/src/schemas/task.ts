import { z } from 'zod'
import { isValidTimeZone } from '../utils/timezone.js'
import { paginationQuerySchema, sortOrderSchema } from './pagination.js'

export const TASK_STATUSES = ['todo', 'in_progress', 'completed'] as const
export const taskStatusSchema = z.enum(TASK_STATUSES)
export type TaskStatus = z.infer<typeof taskStatusSchema>

export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const
export const taskPrioritySchema = z.enum(TASK_PRIORITIES)
export type TaskPriority = z.infer<typeof taskPrioritySchema>

export const TASK_TITLE_MAX_LENGTH = 200
export const TASK_DESCRIPTION_MAX_LENGTH = 5000

/** 截止时间快捷筛选，与仪表盘「已逾期」「7 天内到期」统计口径完全一致 */
export const TASK_DUE_SCOPES = ['overdue', 'due_soon'] as const
export const taskDueScopeSchema = z.enum(TASK_DUE_SCOPES)
export type TaskDueScope = z.infer<typeof taskDueScopeSchema>

export const taskSchema = z.object({
  id: z.string(),
  userId: z.string().nullable(),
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
  /** 快捷截止筛选：overdue=未完成且已过期；due_soon=未完成且截止日期落在本地今天起 7 个自然日内 */
  dueScope: taskDueScopeSchema.optional(),
  /** dueScope 按自然日计算时使用的 IANA 时区，缺省按 UTC 处理 */
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine(isValidTimeZone, { message: 'Invalid timezone' })
    .optional(),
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
