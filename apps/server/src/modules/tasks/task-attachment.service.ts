import { Injectable } from '@nestjs/common'
import type { DbExecutor } from '@repo/db'
import {
  type ConfirmTaskAttachmentUploadInput,
  ErrorCode,
  MessageKey,
  sanitizeTaskAttachmentFileName,
  TASK_ATTACHMENT_MAX_COUNT,
  TASK_ATTACHMENT_MAX_TOTAL_BYTES,
  type TaskAttachmentContentType,
  type TaskAttachmentDownloadUrlDto,
  type TaskAttachmentDto,
  type TaskAttachmentUploadRequest,
  type TaskAttachmentUploadUrlDto,
} from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { DatabaseTransactionService } from '../database/database-transaction.service.js'
import { ProjectService } from '../projects/project.service.js'
import { StorageService } from '../storage/storage.service.js'
import { TaskRepository, type TaskRow } from './task.repository.js'
import { TaskAttachmentRepository, type TaskAttachmentRow } from './task-attachment.repository.js'

function toTaskAttachmentDto(row: TaskAttachmentRow, canDelete: boolean): TaskAttachmentDto {
  return {
    id: row.id,
    taskId: row.taskId,
    uploaderId: row.uploaderId,
    originalName: row.originalName,
    // 数据库列是文本，写入时已由存储校验保证属于白名单 MIME
    contentType: row.contentType as TaskAttachmentContentType,
    sizeBytes: row.sizeBytes,
    createdAt: row.createdAt.toISOString(),
    canDelete,
  }
}

@Injectable()
export class TaskAttachmentService {
  constructor(
    private readonly repository: TaskAttachmentRepository,
    private readonly taskRepository: TaskRepository,
    private readonly projectService: ProjectService,
    private readonly storage: StorageService,
    private readonly transactions: DatabaseTransactionService,
  ) {}

  private taskNotFound(): BusinessException {
    return new BusinessException(ErrorCode.NotFound, MessageKey.TaskNotFound)
  }

  private attachmentNotFound(): BusinessException {
    return new BusinessException(ErrorCode.TaskAttachmentNotFound)
  }

  private async assertTaskAccessible(
    userId: string,
    taskId: string,
    executor?: DbExecutor,
  ): Promise<TaskRow> {
    const task = await this.taskRepository.findAccessibleById(taskId, userId, executor)
    if (!task) {
      throw this.taskNotFound()
    }
    return task
  }

  private assertUsageWithinLimits(
    usage: { count: number; totalBytes: number },
    incomingBytes: number,
  ): void {
    if (usage.count >= TASK_ATTACHMENT_MAX_COUNT) {
      throw new BusinessException(ErrorCode.TooManyTaskAttachments)
    }
    if (usage.totalBytes + incomingBytes > TASK_ATTACHMENT_MAX_TOTAL_BYTES) {
      throw new BusinessException(ErrorCode.TaskAttachmentTotalTooLarge)
    }
  }

  private async isProjectOwner(task: TaskRow, userId: string): Promise<boolean> {
    if (task.projectId === null) return false
    return (await this.projectService.assertMember(task.projectId, userId)) === 'owner'
  }

  private async assertCanDelete(task: TaskRow, row: TaskAttachmentRow, userId: string) {
    if (row.uploaderId === userId || task.userId === userId) return
    if (await this.isProjectOwner(task, userId)) return
    throw new BusinessException(ErrorCode.TaskAttachmentDeleteForbidden)
  }

  async createUploadUrl(
    userId: string,
    taskId: string,
    input: TaskAttachmentUploadRequest,
  ): Promise<TaskAttachmentUploadUrlDto> {
    await this.assertTaskAccessible(userId, taskId)
    const usage = await this.repository.getTaskUsage(taskId)
    this.assertUsageWithinLimits(usage, input.sizeBytes)
    return this.storage.createTaskAttachmentUploadUrl(taskId, userId, input.contentType)
  }

  async confirmUpload(
    userId: string,
    taskId: string,
    input: ConfirmTaskAttachmentUploadInput,
  ): Promise<TaskAttachmentDto> {
    await this.assertTaskAccessible(userId, taskId)
    // 先做外部 HEAD 校验，避免持锁期间等待对象存储响应
    const verified = await this.storage.verifyTaskAttachmentObject(taskId, userId, input.objectKey)
    const originalName = sanitizeTaskAttachmentFileName(input.originalName)
    const row = await this.transactions.run(async (tx) => {
      // 锁定任务行，串行化同一任务的并发确认，确保数量与总大小校验基于最新状态
      const task = await this.taskRepository.findAccessibleByIdForUpdate(taskId, userId, tx)
      if (!task) {
        throw this.taskNotFound()
      }
      const existing = await this.repository.findByObjectKey(input.objectKey, tx)
      if (existing) {
        throw new BusinessException(ErrorCode.TaskAttachmentAlreadyBound)
      }
      const usage = await this.repository.getTaskUsage(taskId, tx)
      this.assertUsageWithinLimits(usage, verified.sizeBytes)
      return this.repository.create(
        {
          taskId,
          uploaderId: userId,
          objectKey: input.objectKey,
          originalName,
          contentType: verified.contentType,
          sizeBytes: verified.sizeBytes,
        },
        tx,
      )
    })
    return toTaskAttachmentDto(row, true)
  }

  async list(userId: string, taskId: string): Promise<TaskAttachmentDto[]> {
    const task = await this.assertTaskAccessible(userId, taskId)
    const canDeleteAll = task.userId === userId || (await this.isProjectOwner(task, userId))
    const rows = await this.repository.listByTask(taskId)
    return rows.map((row) => toTaskAttachmentDto(row, canDeleteAll || row.uploaderId === userId))
  }

  async createDownloadUrl(
    userId: string,
    taskId: string,
    attachmentId: string,
  ): Promise<TaskAttachmentDownloadUrlDto> {
    await this.assertTaskAccessible(userId, taskId)
    const row = await this.repository.findByIdInTask(taskId, attachmentId)
    if (!row) {
      throw this.attachmentNotFound()
    }
    return this.storage.createTaskAttachmentDownloadUrl(row.objectKey, row.originalName)
  }

  async remove(userId: string, taskId: string, attachmentId: string): Promise<void> {
    const task = await this.assertTaskAccessible(userId, taskId)
    const row = await this.repository.findByIdInTask(taskId, attachmentId)
    if (!row) {
      throw this.attachmentNotFound()
    }
    await this.assertCanDelete(task, row, userId)
    // 单条 DELETE 自带原子性，无需包事务；并发删除时以影响行数为准
    const deleted = await this.repository.deleteByIdInTask(taskId, attachmentId)
    if (!deleted) {
      throw this.attachmentNotFound()
    }
    // 数据库记录已删除，对象清理失败不影响删除结果，残留由每日孤儿清理兜底
    await this.storage.deleteTaskAttachmentObject(row.objectKey)
  }
}
