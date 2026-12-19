import type { CommentListQuery, CreateCommentInput } from '@repo/shared'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { activityKeys } from '@/features/activities/activity-hooks'
import { createTaskComment, listTaskComments } from './comment-api'

export const commentKeys = {
  all: ['comments'] as const,
  taskLists: (taskId: string) => [...commentKeys.all, 'task', taskId] as const,
  taskList: (taskId: string, query: CommentListQuery) =>
    [...commentKeys.taskLists(taskId), query] as const,
}

export function useTaskComments(taskId: string, query: CommentListQuery) {
  return useQuery({
    queryKey: commentKeys.taskList(taskId, query),
    queryFn: () => listTaskComments(taskId, query),
    placeholderData: keepPreviousData,
  })
}

export function useCreateComment(taskId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateCommentInput) => createTaskComment(taskId, input),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: commentKeys.taskLists(taskId) }),
        // 评论会写入 comment_created 活动，刷新任务与项目活动流
        queryClient.invalidateQueries({ queryKey: activityKeys.all }),
      ]),
  })
}
