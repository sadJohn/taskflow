import { Injectable } from '@nestjs/common'
import {
  type CursorPaginated,
  type CursorPayload,
  decodeCursor,
  ErrorCode,
  encodeCursor,
  type MarkAllReadResultDto,
  MessageKey,
  type NotificationDto,
  type NotificationJobPayload,
  type NotificationListQuery,
  type UnreadCountDto,
} from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { NotificationRepository, type NotificationRow } from './notification.repository.js'

function toNotificationDto(row: NotificationRow): NotificationDto {
  return {
    id: row.id,
    type: row.type,
    taskId: row.taskId,
    data: row.data,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  }
}

@Injectable()
export class NotificationService {
  constructor(private readonly repository: NotificationRepository) {}

  async create(payload: NotificationJobPayload): Promise<NotificationDto | null> {
    const row = await this.repository.createIfNew({
      userId: payload.recipientId,
      type: payload.type,
      taskId: payload.taskId,
      data: payload.data,
      dedupeKey: payload.dedupeKey,
    })
    return row ? toNotificationDto(row) : null
  }

  async exists(userId: string, dedupeKey: string): Promise<boolean> {
    return this.repository.exists(userId, dedupeKey)
  }

  async list(
    userId: string,
    query: NotificationListQuery,
  ): Promise<CursorPaginated<NotificationDto>> {
    let cursor: CursorPayload | null = null
    if (query.cursor) {
      cursor = decodeCursor(query.cursor)
      if (!cursor) {
        throw new BusinessException(ErrorCode.ValidationError, MessageKey.ValidationError)
      }
    }
    const { items, hasMore } = await this.repository.listByUser(userId, {
      unreadOnly: query.unreadOnly,
      limit: query.pageSize,
      cursor: cursor ? { createdAt: new Date(cursor.createdAt), id: cursor.id } : null,
    })
    const last = items.at(-1)
    const nextCursor =
      hasMore && last
        ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.id })
        : null
    return { items: items.map(toNotificationDto), nextCursor }
  }

  async unreadCount(userId: string): Promise<UnreadCountDto> {
    return { count: await this.repository.countUnread(userId) }
  }

  async markRead(userId: string, id: string): Promise<NotificationDto> {
    const row = await this.repository.markRead(userId, id, new Date())
    if (!row) {
      throw new BusinessException(ErrorCode.NotFound, MessageKey.NotificationNotFound)
    }
    return toNotificationDto(row)
  }

  async markAllRead(userId: string): Promise<MarkAllReadResultDto> {
    return { updated: await this.repository.markAllRead(userId, new Date()) }
  }
}
