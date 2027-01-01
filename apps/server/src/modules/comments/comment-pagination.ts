import {
  type CommentDto,
  type CommentListQuery,
  type CursorPaginated,
  type CursorPayload,
  decodeCursor,
  ErrorCode,
  encodeCursor,
  MessageKey,
} from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import type { CommentRepository, CommentWithAuthorRow } from './comment.repository.js'

/**
 * 评论按 (createdAt, id) 倒序做 keyset 分页。
 * 多取一条判断是否还有下一页，避免额外 count 查询；新评论插入头部不会导致已加载页错位。
 */
export async function listCommentPage(
  repository: CommentRepository,
  taskId: string,
  query: CommentListQuery,
  toDto: (row: CommentWithAuthorRow) => CommentDto,
): Promise<CursorPaginated<CommentDto>> {
  let cursor: CursorPayload | null = null
  if (query.cursor) {
    cursor = decodeCursor(query.cursor)
    if (!cursor) {
      throw new BusinessException(ErrorCode.ValidationError, MessageKey.ValidationError)
    }
  }

  const { items, hasMore } = await repository.listByTask(taskId, {
    cursor: cursor ? { createdAt: new Date(cursor.createdAt), id: cursor.id } : null,
    limit: query.pageSize,
  })

  const last = items.at(-1)
  const nextCursor =
    hasMore && last ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.id }) : null
  return { items: items.map(toDto), nextCursor }
}
