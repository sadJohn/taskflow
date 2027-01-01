import type { CommentListQuery, CreateCommentInput } from '@repo/shared'
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { activityKeys } from '@/features/activities/activity-hooks'
import { createTaskComment, listTaskComments } from './comment-api'

export const COMMENT_PAGE_SIZE = 10

export const commentKeys = {
  all: ['comments'] as const,
  taskLists: (taskId: string) => [...commentKeys.all, 'task', taskId] as const,
  taskList: (taskId: string, pageSize: number) =>
    [...commentKeys.taskLists(taskId), pageSize] as const,
}

function toCommentQuery(pageSize: number, cursor: string | undefined): CommentListQuery {
  return cursor ? { pageSize, cursor } : { pageSize }
}

export function useTaskComments(taskId: string, pageSize = COMMENT_PAGE_SIZE) {
  return useInfiniteQuery({
    queryKey: commentKeys.taskList(taskId, pageSize),
    queryFn: ({ pageParam }) => listTaskComments(taskId, toCommentQuery(pageSize, pageParam)),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  })
}

export function useCreateComment(taskId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateCommentInput) => createTaskComment(taskId, input),
    onSuccess: () =>
      Promise.all([
        // 新评论插入头部会让已加载页的游标错位，重置为仅第一页再重新拉取
        queryClient.resetQueries({ queryKey: commentKeys.taskLists(taskId) }),
        // 评论会写入 comment_created 活动，刷新任务与项目活动流
        queryClient.invalidateQueries({ queryKey: activityKeys.all }),
      ]),
  })
}
