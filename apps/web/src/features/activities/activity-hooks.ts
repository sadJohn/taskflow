import type { ActivityListQuery } from '@repo/shared'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { listProjectActivities, listTaskActivities } from './activity-api'

export const activityKeys = {
  all: ['activities'] as const,
  taskLists: (taskId: string) => [...activityKeys.all, 'task', taskId] as const,
  taskList: (taskId: string, query: ActivityListQuery) =>
    [...activityKeys.taskLists(taskId), query] as const,
  projectLists: (projectId: string) => [...activityKeys.all, 'project', projectId] as const,
  projectList: (projectId: string, query: ActivityListQuery) =>
    [...activityKeys.projectLists(projectId), query] as const,
}

export function useTaskActivities(taskId: string, query: ActivityListQuery) {
  return useQuery({
    queryKey: activityKeys.taskList(taskId, query),
    queryFn: () => listTaskActivities(taskId, query),
    placeholderData: keepPreviousData,
  })
}

export function useProjectActivities(projectId: string, query: ActivityListQuery) {
  return useQuery({
    queryKey: activityKeys.projectList(projectId, query),
    queryFn: () => listProjectActivities(projectId, query),
    placeholderData: keepPreviousData,
  })
}
