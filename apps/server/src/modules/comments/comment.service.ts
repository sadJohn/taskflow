import { Injectable } from '@nestjs/common'
import {
  type CommentDto,
  type CommentListQuery,
  type CreateCommentInput,
  type Paginated,
  paginate,
} from '@repo/shared'
import { uuidv7 } from 'uuidv7'
import { ActivityRepository } from '../activities/activity.repository.js'
import { TaskService } from '../tasks/task.service.js'
import type { CommentWithAuthorRow } from './comment.repository.js'
import { CommentRepository } from './comment.repository.js'

function toCommentDto(row: CommentWithAuthorRow): CommentDto {
  return {
    id: row.id,
    taskId: row.taskId,
    authorId: row.authorId,
    authorName: row.authorName,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

@Injectable()
export class CommentService {
  constructor(
    private readonly taskService: TaskService,
    private readonly repository: CommentRepository,
    private readonly activityRepository: ActivityRepository,
  ) {}

  async create(userId: string, taskId: string, input: CreateCommentInput): Promise<CommentDto> {
    const task = await this.taskService.get(userId, taskId)
    const created = await this.repository.create({
      id: uuidv7(),
      taskId: task.id,
      authorId: userId,
      content: input.content,
    })
    const row = await this.repository.findWithAuthorById(created.id)
    if (!row) {
      throw new Error('评论读取未返回记录')
    }
    await this.activityRepository.create({
      id: uuidv7(),
      projectId: task.projectId,
      taskId: task.id,
      actorId: userId,
      type: 'comment_created',
      data: {
        taskId: task.id,
        title: task.title,
        commentId: created.id,
      },
    })
    return toCommentDto(row)
  }

  async list(
    userId: string,
    taskId: string,
    query: CommentListQuery,
  ): Promise<Paginated<CommentDto>> {
    await this.taskService.get(userId, taskId)
    const { items, total } = await this.repository.listByTask(taskId, query)
    return paginate(items.map(toCommentDto), total, query)
  }
}
