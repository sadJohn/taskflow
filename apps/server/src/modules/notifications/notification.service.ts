import { HttpStatus, Injectable } from '@nestjs/common'
import {
  ErrorCode,
  type MarkAllReadResultDto,
  MessageKey,
  type NotificationDto,
  type NotificationJobPayload,
  type NotificationListQuery,
  type Paginated,
  paginate,
  toOffsetPagination,
  type UnreadCountDto,
} from '@repo/shared'
import { uuidv7 } from 'uuidv7'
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
      id: uuidv7(),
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

  async list(userId: string, query: NotificationListQuery): Promise<Paginated<NotificationDto>> {
    const { limit, offset } = toOffsetPagination(query)
    const { items, total } = await this.repository.listByUser(userId, {
      unreadOnly: query.unreadOnly,
      limit,
      offset,
    })
    return paginate(items.map(toNotificationDto), total, query)
  }

  async unreadCount(userId: string): Promise<UnreadCountDto> {
    return { count: await this.repository.countUnread(userId) }
  }

  async markRead(userId: string, id: string): Promise<NotificationDto> {
    const row = await this.repository.markRead(userId, id, new Date())
    if (!row) {
      throw new BusinessException(
        ErrorCode.NotFound,
        MessageKey.NotificationNotFound,
        undefined,
        HttpStatus.NOT_FOUND,
      )
    }
    return toNotificationDto(row)
  }

  async markAllRead(userId: string): Promise<MarkAllReadResultDto> {
    return { updated: await this.repository.markAllRead(userId, new Date()) }
  }
}
