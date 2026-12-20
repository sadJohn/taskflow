import { Inject, Injectable } from '@nestjs/common'
import {
  type CommentDto,
  type CommentListQuery,
  type CreateCommentInput,
  type Paginated,
  paginate,
} from '@repo/shared'
import { uuidv7 } from 'uuidv7'
import { ActivityRepository } from '../activities/activity.repository.js'
import { DatabaseTransactionService } from '../database/database-transaction.service.js'
import {
  NOTIFICATION_ENQUEUER,
  type NotificationEnqueuer,
} from '../notifications/queue/notification-enqueuer.js'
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
    private readonly transactions: DatabaseTransactionService,
    @Inject(NOTIFICATION_ENQUEUER) private readonly notifications: NotificationEnqueuer,
  ) {}

  async create(userId: string, taskId: string, input: CreateCommentInput): Promise<CommentDto> {
    const task = await this.taskService.get(userId, taskId)
    const row = await this.transactions.run(async (tx) => {
      const created = await this.repository.create(
        {
          id: uuidv7(),
          taskId: task.id,
          authorId: userId,
          content: input.content,
        },
        tx,
      )
      const row = await this.repository.findWithAuthorById(created.id, tx)
      if (!row) {
        throw new Error('评论读取未返回记录')
      }
      await this.activityRepository.create(
        {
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
        },
        tx,
      )
      return row
    })

    // 事务提交后再执行通知入队，避免在事务中做网络请求
    const recipients = new Set([task.userId, ...(task.assigneeId ? [task.assigneeId] : [])])
    recipients.delete(userId)
    for (const recipientId of recipients) {
      await this.notifications.enqueue({
        recipientId,
        type: 'task_commented',
        taskId: task.id,
        dedupeKey: `task_commented:${row.id}`,
        data: {
          taskId: task.id,
          title: task.title,
          commentId: row.id,
          actorId: userId,
        },
      })
    }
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
