import { Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common'
import {
  type ConfirmTaskAttachmentUploadInput,
  confirmTaskAttachmentUploadSchema,
  type TaskAttachmentDownloadUrlDto,
  type TaskAttachmentDto,
  type TaskAttachmentUploadRequest,
  type TaskAttachmentUploadUrlDto,
  taskAttachmentUploadRequestSchema,
} from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { RateLimit } from '../../common/decorators/rate-limit.decorator.js'
import { ZodBody } from '../../common/decorators/zod-param.decorator.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js'
import type { SessionUser } from '../auth/auth.service.js'
import { TaskAttachmentService } from './task-attachment.service.js'

@Controller('tasks/:taskId/attachments')
@UseGuards(AuthGuard)
export class TaskAttachmentController {
  constructor(private readonly taskAttachmentService: TaskAttachmentService) {}

  @Post('upload-url')
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'task-attachment-upload-url', limit: 30, windowMs: 60_000 })
  createUploadUrl(
    @CurrentUser() user: SessionUser,
    @Param('taskId') taskId: string,
    @ZodBody(taskAttachmentUploadRequestSchema) body: TaskAttachmentUploadRequest,
  ): Promise<TaskAttachmentUploadUrlDto> {
    return this.taskAttachmentService.createUploadUrl(user.id, taskId, body)
  }

  @Post()
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'task-attachment-confirm', limit: 60, windowMs: 60_000 })
  confirmUpload(
    @CurrentUser() user: SessionUser,
    @Param('taskId') taskId: string,
    @ZodBody(confirmTaskAttachmentUploadSchema) body: ConfirmTaskAttachmentUploadInput,
  ): Promise<TaskAttachmentDto> {
    return this.taskAttachmentService.confirmUpload(user.id, taskId, body)
  }

  @Get()
  list(
    @CurrentUser() user: SessionUser,
    @Param('taskId') taskId: string,
  ): Promise<TaskAttachmentDto[]> {
    return this.taskAttachmentService.list(user.id, taskId)
  }

  @Get(':attachmentId/download-url')
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'task-attachment-download-url', limit: 120, windowMs: 60_000 })
  createDownloadUrl(
    @CurrentUser() user: SessionUser,
    @Param('taskId') taskId: string,
    @Param('attachmentId') attachmentId: string,
  ): Promise<TaskAttachmentDownloadUrlDto> {
    return this.taskAttachmentService.createDownloadUrl(user.id, taskId, attachmentId)
  }

  @Delete(':attachmentId')
  async remove(
    @CurrentUser() user: SessionUser,
    @Param('taskId') taskId: string,
    @Param('attachmentId') attachmentId: string,
  ): Promise<null> {
    await this.taskAttachmentService.remove(user.id, taskId, attachmentId)
    return null
  }
}
