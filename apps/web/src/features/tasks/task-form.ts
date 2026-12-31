import {
  type CreateTaskPayload,
  canTransitionTaskStatus,
  countMarkdownImages,
  createTaskSchema,
  TASK_DESCRIPTION_MAX_LENGTH,
  TASK_IMAGE_MAX_COUNT,
  TASK_STATUSES,
  TASK_TITLE_MAX_LENGTH,
  type TaskDto,
  type TaskStatus,
  taskPrioritySchema,
  taskStatusSchema,
  type UpdateTaskInput,
  updateTaskSchema,
} from '@repo/shared'
import { z } from 'zod'

export const taskFormSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'tasks.validation.titleRequired')
      .max(TASK_TITLE_MAX_LENGTH, 'tasks.validation.titleTooLong'),
    description: z.string().max(TASK_DESCRIPTION_MAX_LENGTH, 'tasks.validation.descriptionTooLong'),
    status: taskStatusSchema,
    priority: taskPrioritySchema,
    dueAt: z
      .string()
      .refine(
        (value) => value === '' || !Number.isNaN(new Date(value).getTime()),
        'tasks.validation.dueAt',
      ),
    projectId: z.string(),
    assigneeId: z.string(),
  })
  .refine((value) => value.assigneeId === '' || value.projectId !== '', {
    path: ['assigneeId'],
    message: 'tasks.validation.assigneeRequiresProject',
  })
  .refine((value) => countMarkdownImages(value.description) <= TASK_IMAGE_MAX_COUNT, {
    path: ['description'],
    message: 'tasks.validation.tooManyImages',
  })

export type TaskFormValues = z.infer<typeof taskFormSchema>

export const emptyTaskFormValues: TaskFormValues = {
  title: '',
  description: '',
  status: 'todo',
  priority: 'medium',
  dueAt: '',
  projectId: '',
  assigneeId: '',
}

const pad = (value: number) => String(value).padStart(2, '0')

/** 将后端 UTC ISO 时间转为 `datetime-local` 所需的本地时间字符串。 */
export function toLocalDateTimeInput(iso: string | null): string {
  if (iso === null) return ''
  const date = new Date(iso)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 将 `datetime-local` 的本地时间转为 UTC ISO；留空返回 null 以清空后端字段。 */
export function fromLocalDateTimeInput(value: string): string | null {
  if (value.trim() === '') return null
  return new Date(value).toISOString()
}

function normalizeDescription(value: string): string | null {
  return value.trim() === '' ? null : value
}

export function toCreateTaskInput(values: TaskFormValues): CreateTaskPayload {
  return createTaskSchema.parse({
    title: values.title,
    description: normalizeDescription(values.description),
    status: values.status,
    priority: values.priority,
    dueAt: fromLocalDateTimeInput(values.dueAt),
    projectId: values.projectId || null,
    assigneeId: values.assigneeId || null,
  })
}

export function toUpdateTaskInput(values: TaskFormValues): UpdateTaskInput {
  return updateTaskSchema.parse({
    title: values.title,
    description: normalizeDescription(values.description),
    status: values.status,
    priority: values.priority,
    dueAt: fromLocalDateTimeInput(values.dueAt),
    projectId: values.projectId || null,
    assigneeId: values.assigneeId || null,
  })
}

export function taskToFormValues(task: TaskDto): TaskFormValues {
  return {
    title: task.title,
    description: task.description ?? '',
    status: task.status,
    priority: task.priority,
    dueAt: toLocalDateTimeInput(task.dueAt),
    projectId: task.projectId ?? '',
    assigneeId: task.assigneeId ?? '',
  }
}

export function getAllowedStatusOptions(from: TaskStatus): TaskStatus[] {
  const allowed = TASK_STATUSES.filter((status) => canTransitionTaskStatus(from, status))
  // 当前状态始终排在首位，其余可流转状态按预设顺序展示
  return [from, ...allowed.filter((status) => status !== from)]
}
