import type {
  CreateTaskPayload,
  Paginated,
  TaskDto,
  TaskListQuery,
  UpdateTaskInput,
} from '@repo/shared'
import { request } from '@/lib/api-client'

export function toTaskListSearchParams(query: TaskListQuery): URLSearchParams {
  const params = new URLSearchParams()
  params.set('page', String(query.page))
  params.set('pageSize', String(query.pageSize))
  if (query.status) params.set('status', query.status)
  if (query.priority) params.set('priority', query.priority)
  if (query.projectId) params.set('projectId', query.projectId)
  if (query.dueScope) params.set('dueScope', query.dueScope)
  if (query.timezone) params.set('timezone', query.timezone)

  const keyword = query.q?.trim()
  if (keyword) params.set('q', keyword)

  params.set('sortBy', query.sortBy)
  params.set('sortOrder', query.sortOrder)
  return params
}

export function listTasks(query: TaskListQuery): Promise<Paginated<TaskDto>> {
  return request<Paginated<TaskDto>>('tasks', { searchParams: toTaskListSearchParams(query) })
}

export function createTask(input: CreateTaskPayload, idempotencyKey: string): Promise<TaskDto> {
  return request<TaskDto>('tasks', {
    method: 'POST',
    json: input,
    headers: { 'Idempotency-Key': idempotencyKey },
  })
}

export function updateTask(id: string, input: UpdateTaskInput): Promise<TaskDto> {
  return request<TaskDto>(`tasks/${encodeURIComponent(id)}`, { method: 'PATCH', json: input })
}

export function getTask(id: string): Promise<TaskDto> {
  return request<TaskDto>(`tasks/${encodeURIComponent(id)}`)
}

export async function removeTask(id: string): Promise<void> {
  await request<null>(`tasks/${encodeURIComponent(id)}`, { method: 'DELETE' })
}
