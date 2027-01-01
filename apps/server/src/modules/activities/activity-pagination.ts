import {
  type ActivityDto,
  type ActivityListQuery,
  type CursorPaginated,
  type CursorPayload,
  decodeCursor,
  ErrorCode,
  encodeCursor,
  MessageKey,
} from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { toActivityDto } from './activity.mapper.js'
import type { ActivityRepository } from './activity.repository.js'

export type ActivityScope = { taskId: string } | { projectId: string }

/**
 * 活动记录按 (createdAt, id) 倒序做 keyset 分页。
 * 多取一条判断是否还有下一页，避免额外 count 查询；新活动插入头部不会导致已加载页错位。
 */
export async function listActivityPage(
  repository: ActivityRepository,
  scope: ActivityScope,
  query: ActivityListQuery,
): Promise<CursorPaginated<ActivityDto>> {
  let cursor: CursorPayload | null = null
  if (query.cursor) {
    cursor = decodeCursor(query.cursor)
    if (!cursor) {
      throw new BusinessException(ErrorCode.ValidationError, MessageKey.ValidationError)
    }
  }

  const options = {
    cursor: cursor ? { createdAt: new Date(cursor.createdAt), id: cursor.id } : null,
    limit: query.pageSize,
  }
  const { items, hasMore } =
    'taskId' in scope
      ? await repository.listByTask(scope.taskId, options)
      : await repository.listByProject(scope.projectId, options)

  const last = items.at(-1)
  const nextCursor =
    hasMore && last ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.id }) : null
  return { items: items.map(toActivityDto), nextCursor }
}
