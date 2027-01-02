import type { CreateTaskPayload, TaskListQuery, UpdateTaskInput } from '@repo/shared'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { activityKeys } from '@/features/activities/activity-hooks'
import { dashboardKeys } from '@/features/dashboard/dashboard-hooks'
import { createTask, getTask, listTasks, removeTask, updateTask } from './task-api'

export const taskKeys = {
  all: ['tasks'] as const,
  lists: () => [...taskKeys.all, 'list'] as const,
  list: (query: TaskListQuery) => [...taskKeys.lists(), query] as const,
  detail: (id: string) => [...taskKeys.all, 'detail', id] as const,
}

export function useTaskList(query: TaskListQuery) {
  return useQuery({
    queryKey: taskKeys.list(query),
    queryFn: () => listTasks(query),
    placeholderData: keepPreviousData,
    // 查询条件变化或重复查询都应立即请求最新数据，避免命中 30s 缓存而无接口调用
    staleTime: 0,
  })
}

export function useCreateTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: CreateTaskPayload; idempotencyKey: string }) =>
      createTask(input, idempotencyKey),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: taskKeys.lists() }),
        // 创建任务会写入 task_created 活动，刷新任务与项目活动流
        queryClient.invalidateQueries({ queryKey: activityKeys.all }),
        // 任务统计变化，刷新首页仪表盘
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      ]),
  })
}

export function useUpdateTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateTaskInput }) => updateTask(id, input),
    onSuccess: (updated, { id }) => {
      queryClient.setQueryData(taskKeys.detail(id), updated)
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: taskKeys.lists() }),
        // 更新任务会写入 task_updated 活动（含负责人变更），刷新任务与项目活动流
        queryClient.invalidateQueries({ queryKey: activityKeys.all }),
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      ])
    },
  })
}

export function useTask(id: string) {
  return useQuery({
    queryKey: taskKeys.detail(id),
    queryFn: () => getTask(id),
  })
}

export function useDeleteTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => removeTask(id),
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: taskKeys.detail(id) })
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: taskKeys.lists() }),
        // 删除任务会写入 task_deleted 活动，刷新项目活动流
        queryClient.invalidateQueries({ queryKey: activityKeys.all }),
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      ])
    },
  })
}
