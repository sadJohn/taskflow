import { Controller, Get, Param, Post, UseGuards } from '@nestjs/common'
import {
  type CommentDto,
  type CommentListQuery,
  type CreateCommentInput,
  type CursorPaginated,
  commentListQuerySchema,
  createCommentSchema,
} from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { ZodBody, ZodQuery } from '../../common/decorators/zod-param.decorator.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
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
    @ZodBody(createCommentSchema) body: CreateCommentInput,
  ): Promise<CommentDto> {
    return this.commentService.create(user.id, taskId, body)
  }

  @Get()
  async list(
    @CurrentUser() user: SessionUser,
    @Param('taskId') taskId: string,
    @ZodQuery(commentListQuerySchema) query: CommentListQuery,
  ): Promise<CursorPaginated<CommentDto>> {
    return this.commentService.list(user.id, taskId, query)
  }
}
