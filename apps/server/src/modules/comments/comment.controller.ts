import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common'
import {
  type CommentDto,
  type CommentListQuery,
  type CreateCommentInput,
  commentListQuerySchema,
  createCommentSchema,
  type Paginated,
} from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js'
import type { SessionUser } from '../auth/auth.service.js'
import { CommentService } from './comment.service.js'

@Controller('tasks/:taskId/comments')
@UseGuards(AuthGuard)
export class CommentController {
  constructor(private readonly commentService: CommentService) {}

  @Post()
  async create(
    @CurrentUser() user: SessionUser,
    @Param('taskId') taskId: string,
    @Body(new ZodValidationPipe(createCommentSchema)) body: CreateCommentInput,
  ): Promise<CommentDto> {
    return this.commentService.create(user.id, taskId, body)
  }

  @Get()
  async list(
    @CurrentUser() user: SessionUser,
    @Param('taskId') taskId: string,
    @Query(new ZodValidationPipe(commentListQuerySchema)) query: CommentListQuery,
  ): Promise<Paginated<CommentDto>> {
    return this.commentService.list(user.id, taskId, query)
  }
}
