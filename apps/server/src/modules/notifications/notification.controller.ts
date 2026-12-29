import { Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common'
import {
  type CursorPaginated,
  type MarkAllReadResultDto,
  type NotificationDto,
  type NotificationListQuery,
  notificationListQuerySchema,
  type UnreadCountDto,
} from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { ZodQuery } from '../../common/decorators/zod-param.decorator.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import type { SessionUser } from '../auth/auth.service.js'
import { NotificationService } from './notification.service.js'

@Controller('notifications')
@UseGuards(AuthGuard)
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @Get()
  async list(
    @CurrentUser() user: SessionUser,
    @ZodQuery(notificationListQuerySchema) query: NotificationListQuery,
  ): Promise<CursorPaginated<NotificationDto>> {
    return this.notificationService.list(user.id, query)
  }

  @Get('unread-count')
  async unreadCount(@CurrentUser() user: SessionUser): Promise<UnreadCountDto> {
    return this.notificationService.unreadCount(user.id)
  }

  @Patch(':id/read')
  async markRead(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
  ): Promise<NotificationDto> {
    return this.notificationService.markRead(user.id, id)
  }

  @Post('read-all')
  async markAllRead(@CurrentUser() user: SessionUser): Promise<MarkAllReadResultDto> {
    return this.notificationService.markAllRead(user.id)
  }
}
