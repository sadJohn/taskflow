import { Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common'
import {
  type MarkAllReadResultDto,
  type NotificationDto,
  type NotificationListQuery,
  notificationListQuerySchema,
  type Paginated,
  type UnreadCountDto,
} from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js'
import type { SessionUser } from '../auth/auth.service.js'
import { NotificationService } from './notification.service.js'

@Controller('notifications')
@UseGuards(AuthGuard)
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @Get()
  async list(
    @CurrentUser() user: SessionUser,
    @Query(new ZodValidationPipe(notificationListQuerySchema)) query: NotificationListQuery,
  ): Promise<Paginated<NotificationDto>> {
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
