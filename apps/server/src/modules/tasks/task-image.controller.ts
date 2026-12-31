import { Controller, Post, UseGuards } from '@nestjs/common'
import {
  type ConfirmedTaskImageDto,
  type ConfirmTaskImageUploadInput,
  confirmTaskImageUploadSchema,
  type TaskImageUploadRequest,
  type TaskImageUploadUrlDto,
  taskImageUploadRequestSchema,
} from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { RateLimit } from '../../common/decorators/rate-limit.decorator.js'
import { ZodBody } from '../../common/decorators/zod-param.decorator.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js'
import type { SessionUser } from '../auth/auth.service.js'
import { TaskImageService } from './task-image.service.js'

@Controller('tasks/images')
@UseGuards(AuthGuard)
export class TaskImageController {
  constructor(private readonly taskImageService: TaskImageService) {}

  @Post('upload-url')
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'task-image-upload-url', limit: 30, windowMs: 60_000 })
  createUploadUrl(
    @CurrentUser() user: SessionUser,
    @ZodBody(taskImageUploadRequestSchema) body: TaskImageUploadRequest,
  ): Promise<TaskImageUploadUrlDto> {
    return this.taskImageService.createUploadUrl(user.id, body)
  }

  @Post('confirm')
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'task-image-confirm', limit: 60, windowMs: 60_000 })
  confirmUpload(
    @CurrentUser() user: SessionUser,
    @ZodBody(confirmTaskImageUploadSchema) body: ConfirmTaskImageUploadInput,
  ): Promise<ConfirmedTaskImageDto> {
    return this.taskImageService.confirmUpload(user.id, body)
  }
}
