import type { ActivityDto, ActivityListQuery, Paginated } from '@repo/shared'
import { request } from '@/lib/api-client'

export function toActivityListSearchParams(query: ActivityListQuery): URLSearchParams {
  const params = new URLSearchParams()
  params.set('page', String(query.page))
  params.set('pageSize', String(query.pageSize))
  return params
}

export function listTaskActivities(
  taskId: string,
  query: ActivityListQuery,
): Promise<Paginated<ActivityDto>> {
  return request<Paginated<ActivityDto>>(`tasks/${encodeURIComponent(taskId)}/activities`, {
    searchParams: toActivityListSearchParams(query),
  })
}

export function listProjectActivities(
  projectId: string,
  query: ActivityListQuery,
): Promise<Paginated<ActivityDto>> {
  return request<Paginated<ActivityDto>>(`projects/${encodeURIComponent(projectId)}/activities`, {
    searchParams: toActivityListSearchParams(query),
  })
}
