import { Injectable } from '@nestjs/common'
import {
  type CommentDto,
  type CommentListQuery,
  type CreateCommentInput,
  type CursorPaginated,
} from '@repo/shared'
import { ActivityRepository } from '../activities/activity.repository.js'
import { DatabaseTransactionService } from '../database/database-transaction.service.js'
import { NotificationOutboxService } from '../notifications/outbox/notification-outbox.service.js'
import { StorageService } from '../storage/storage.service.js'
import { TaskService } from '../tasks/task.service.js'
import type { CommentWithAuthorRow } from './comment.repository.js'
import { CommentRepository } from './comment.repository.js'
import { listCommentPage } from './comment-pagination.js'

function toCommentDto(
  row: CommentWithAuthorRow,
  resolveImageUrl: (key: string | null) => string | null,
): CommentDto {
  return {
    id: row.id,
    taskId: row.taskId,
    authorId: row.authorId,
    authorName: row.authorName,
    authorImageUrl: resolveImageUrl(row.authorImage),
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
    private readonly outbox: NotificationOutboxService,
    private readonly storage: StorageService,
  ) {}

  async create(userId: string, taskId: string, input: CreateCommentInput): Promise<CommentDto> {
    const task = await this.taskService.get(userId, taskId)
    const outboxIds: string[] = []
    const row = await this.transactions.run(async (tx) => {
      const created = await this.repository.create(
        {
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
      // Outbox 与评论、活动同事务写入；提交后再发布，避免在事务中做外部网络请求
      // 任务创建者可能已注销（userId 为 null），收件人集合只加入非 null 用户
      const recipients = new Set<string>()
      if (task.userId !== null) recipients.add(task.userId)
      if (task.assigneeId !== null) recipients.add(task.assigneeId)
      recipients.delete(userId)
      for (const recipientId of recipients) {
        const outboxId = await this.outbox.stage(tx, {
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
        outboxIds.push(outboxId)
      }
      return row
    })

    await this.outbox.publish(outboxIds)
    return toCommentDto(row, (key) => this.storage.toPublicUrl(key))
  }

  async list(
    userId: string,
    taskId: string,
    query: CommentListQuery,
  ): Promise<CursorPaginated<CommentDto>> {
    await this.taskService.get(userId, taskId)
    return listCommentPage(this.repository, taskId, query, (row) =>
      toCommentDto(row, (key) => this.storage.toPublicUrl(key)),
    )
  }
}
