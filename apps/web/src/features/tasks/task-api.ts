import type { Paginated, TaskDto, TaskListQuery } from '@repo/shared'
import { request } from '@/lib/api-client'

export function toTaskListSearchParams(query: TaskListQuery): URLSearchParams {
  const params = new URLSearchParams()
  params.set('page', String(query.page))
  params.set('pageSize', String(query.pageSize))
  if (query.status) params.set('status', query.status)
  if (query.priority) params.set('priority', query.priority)

  const keyword = query.q?.trim()
  if (keyword) params.set('q', keyword)

  params.set('sortBy', query.sortBy)
  params.set('sortOrder', query.sortOrder)
  return params
}

export function listTasks(query: TaskListQuery): Promise<Paginated<TaskDto>> {
  return request<Paginated<TaskDto>>('tasks', { searchParams: toTaskListSearchParams(query) })
}
