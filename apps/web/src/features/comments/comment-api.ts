import type {
  CommentDto,
  CommentListQuery,
  CreateCommentInput,
  CursorPaginated,
} from '@repo/shared'
import { request } from '@/lib/api-client'

export function toCommentListSearchParams(query: CommentListQuery): URLSearchParams {
  const params = new URLSearchParams()
  if (query.cursor) {
    params.set('cursor', query.cursor)
  }
  params.set('pageSize', String(query.pageSize))
  return params
}

export function listTaskComments(
  taskId: string,
  query: CommentListQuery,
): Promise<CursorPaginated<CommentDto>> {
  return request<CursorPaginated<CommentDto>>(`tasks/${encodeURIComponent(taskId)}/comments`, {
    searchParams: toCommentListSearchParams(query),
  })
}

export function createTaskComment(taskId: string, input: CreateCommentInput): Promise<CommentDto> {
  return request<CommentDto>(`tasks/${encodeURIComponent(taskId)}/comments`, {
    method: 'POST',
    json: input,
  })
}
