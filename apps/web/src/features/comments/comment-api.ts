import type { CommentDto, CommentListQuery, CreateCommentInput, Paginated } from '@repo/shared'
import { request } from '@/lib/api-client'

export function toCommentListSearchParams(query: CommentListQuery): URLSearchParams {
  const params = new URLSearchParams()
  params.set('page', String(query.page))
  params.set('pageSize', String(query.pageSize))
  return params
}

export function listTaskComments(
  taskId: string,
  query: CommentListQuery,
): Promise<Paginated<CommentDto>> {
  return request<Paginated<CommentDto>>(`tasks/${encodeURIComponent(taskId)}/comments`, {
    searchParams: toCommentListSearchParams(query),
  })
}

export function createTaskComment(taskId: string, input: CreateCommentInput): Promise<CommentDto> {
  return request<CommentDto>(`tasks/${encodeURIComponent(taskId)}/comments`, {
    method: 'POST',
    json: input,
  })
}
