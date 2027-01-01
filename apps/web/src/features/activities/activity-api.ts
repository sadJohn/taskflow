import type { ActivityDto, ActivityListQuery, CursorPaginated } from '@repo/shared'
import { request } from '@/lib/api-client'

export function toActivityListSearchParams(query: ActivityListQuery): URLSearchParams {
  const params = new URLSearchParams()
  if (query.cursor) {
    params.set('cursor', query.cursor)
  }
  params.set('pageSize', String(query.pageSize))
  return params
}

export function listTaskActivities(
  taskId: string,
  query: ActivityListQuery,
): Promise<CursorPaginated<ActivityDto>> {
  return request<CursorPaginated<ActivityDto>>(`tasks/${encodeURIComponent(taskId)}/activities`, {
    searchParams: toActivityListSearchParams(query),
  })
}

export function listProjectActivities(
  projectId: string,
  query: ActivityListQuery,
): Promise<CursorPaginated<ActivityDto>> {
  return request<CursorPaginated<ActivityDto>>(
    `projects/${encodeURIComponent(projectId)}/activities`,
    {
      searchParams: toActivityListSearchParams(query),
    },
  )
}
