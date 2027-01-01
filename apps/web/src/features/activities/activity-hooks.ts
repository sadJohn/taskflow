import type { ActivityListQuery } from '@repo/shared'
import { useInfiniteQuery } from '@tanstack/react-query'
import { listProjectActivities, listTaskActivities } from './activity-api'

export const ACTIVITY_PAGE_SIZE = 10

export const activityKeys = {
  all: ['activities'] as const,
  taskLists: (taskId: string) => [...activityKeys.all, 'task', taskId] as const,
  taskList: (taskId: string, pageSize: number) =>
    [...activityKeys.taskLists(taskId), pageSize] as const,
  projectLists: (projectId: string) => [...activityKeys.all, 'project', projectId] as const,
  projectList: (projectId: string, pageSize: number) =>
    [...activityKeys.projectLists(projectId), pageSize] as const,
}

function toActivityQuery(pageSize: number, cursor: string | undefined): ActivityListQuery {
  return cursor ? { pageSize, cursor } : { pageSize }
}

export function useTaskActivities(taskId: string, pageSize = ACTIVITY_PAGE_SIZE) {
  return useInfiniteQuery({
    queryKey: activityKeys.taskList(taskId, pageSize),
    queryFn: ({ pageParam }) => listTaskActivities(taskId, toActivityQuery(pageSize, pageParam)),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  })
}

export function useProjectActivities(projectId: string, pageSize = ACTIVITY_PAGE_SIZE) {
  return useInfiniteQuery({
    queryKey: activityKeys.projectList(projectId, pageSize),
    queryFn: ({ pageParam }) =>
      listProjectActivities(projectId, toActivityQuery(pageSize, pageParam)),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  })
}
