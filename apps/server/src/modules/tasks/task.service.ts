import { Injectable, Logger } from '@nestjs/common'
import type { DbExecutor } from '@repo/db'
import {
  ACTIVITY_CHANGE_FIELDS,
  type ActivityChange,
  type ActivityDto,
  type ActivityListQuery,
  type CreateTaskInput,
  type CursorPaginated,
  canTransitionTaskStatus,
  countMarkdownImages,
  type DeepReadonly,
  ErrorCode,
  MessageKey,
  type Paginated,
  paginate,
  TASK_IMAGE_MAX_COUNT,
  type TaskDto,
  type TaskListQuery,
  type UpdateTaskInput,
} from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { ActivityRepository } from '../activities/activity.repository.js'
import { listActivityPage } from '../activities/activity-pagination.js'
import { DashboardCacheService } from '../cache/dashboard-cache.service.js'
import { TaskCacheService } from '../cache/task-cache.service.js'
import { DatabaseTransactionService } from '../database/database-transaction.service.js'
import { IDEMPOTENCY_SCOPES, IdempotencyService } from '../idempotency/idempotency.service.js'
import { NotificationOutboxService } from '../notifications/outbox/notification-outbox.service.js'
import { ProjectService } from '../projects/project.service.js'
import { StorageService } from '../storage/storage.service.js'
import type { TaskRow, UpdateTaskRecord } from './task.repository.js'
import { TaskRepository } from './task.repository.js'
import { TaskAttachmentRepository } from './task-attachment.repository.js'

function toTaskDto(row: TaskRow): TaskDto {
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    dueAt: row.dueAt ? row.dueAt.toISOString() : null,
    projectId: row.projectId,
    assigneeId: row.assigneeId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
  }
}

function toUpdateRecord(input: UpdateTaskInput): UpdateTaskRecord {
  const patch: UpdateTaskRecord = {}
  if (input.title !== undefined) patch.title = input.title
  if (input.description !== undefined) patch.description = input.description
  if (input.status !== undefined) patch.status = input.status
  if (input.priority !== undefined) patch.priority = input.priority
  if (input.dueAt !== undefined) patch.dueAt = input.dueAt === null ? null : new Date(input.dueAt)
  if (input.projectId !== undefined) patch.projectId = input.projectId
  if (input.assigneeId !== undefined) patch.assigneeId = input.assigneeId
  return patch
}

function normalizeChangeValue(value: string | Date | null): string | null {
  if (value === null) return null
  return value instanceof Date ? value.toISOString() : value
}

/** 仅对比 patch 涉及的字段，按 ACTIVITY_CHANGE_FIELDS 顺序输出真实发生的变更 */
function diffTaskChanges(
  current: TaskRow,
  patch: UpdateTaskRecord,
  next: TaskRow,
): ActivityChange[] {
  const changes: ActivityChange[] = []
  for (const field of ACTIVITY_CHANGE_FIELDS) {
    if (patch[field] === undefined) continue
    const from = normalizeChangeValue(current[field])
    const to = normalizeChangeValue(next[field])
    if (from !== to) {
      changes.push({ field, from, to })
    }
  }
  return changes
}

@Injectable()
export class TaskService {
  private readonly logger = new Logger(TaskService.name)

  constructor(
    private readonly repository: TaskRepository,
    private readonly projectService: ProjectService,
    private readonly activityRepository: ActivityRepository,
    private readonly taskCache: TaskCacheService,
    private readonly dashboardCache: DashboardCacheService,
    private readonly transactions: DatabaseTransactionService,
    private readonly idempotency: IdempotencyService,
    private readonly outbox: NotificationOutboxService,
    private readonly attachmentRepository: TaskAttachmentRepository,
    private readonly storage: StorageService,
  ) {}

  private async stageTaskAssigned(
    tx: DbExecutor,
    actorId: string,
    task: TaskDto,
  ): Promise<string | null> {
    if (task.assigneeId === null || task.assigneeId === actorId) return null
    return this.outbox.stage(tx, {
      recipientId: task.assigneeId,
      type: 'task_assigned',
      taskId: task.id,
      dedupeKey: `task_assigned:${task.id}:${task.updatedAt}`,
      data: { taskId: task.id, title: task.title, actorId },
    })
  }

  private async invalidateTaskCaches(
    userIds: Array<string | null>,
    projectIds: Array<string | null> = [],
  ): Promise<void> {
    try {
      const affected = new Set(userIds.filter((id): id is string => id !== null))
      const uniqueProjectIds = new Set(projectIds.filter((id): id is string => id !== null))
      for (const projectId of uniqueProjectIds) {
        for (const memberId of await this.projectService.listMemberIds(projectId)) {
          affected.add(memberId)
        }
      }
      // 任务变更同时影响任务列表缓存与仪表盘统计缓存
      await Promise.all([
        this.taskCache.invalidateUsers([...affected]),
        this.dashboardCache.invalidateUsers([...affected]),
      ])
    } catch (error) {
      this.logger.warn(
        {
          userIds,
          projectIds,
          err: error instanceof Error ? error : new Error(String(error)),
        },
        '任务缓存失效失败',
      )
    }
  }

  private assertTaskImageLimit(description: string | null | undefined): void {
    if (description && countMarkdownImages(description) > TASK_IMAGE_MAX_COUNT) {
      throw new BusinessException(ErrorCode.TooManyTaskImages, MessageKey.TooManyTaskImages)
    }
  }

  async create(userId: string, input: CreateTaskInput, idempotencyKey?: string): Promise<TaskDto> {
    this.assertTaskImageLimit(input.description)
    const outboxIds: string[] = []
    const createInTx = async (tx: DbExecutor): Promise<TaskDto> => {
      const projectId = input.projectId ?? null
      const assigneeId = input.assigneeId ?? null
      if (projectId !== null) {
        await this.projectService.assertMember(projectId, userId, tx)
      }
      await this.assertValidAssignee(projectId, assigneeId, tx)
      const created = await this.repository.create(
        {
          userId,
          projectId,
          assigneeId,
          title: input.title,
          description: input.description ?? null,
          status: input.status,
          priority: input.priority,
          dueAt: input.dueAt ? new Date(input.dueAt) : null,
          // 直接以已完成状态创建时记录完成时间，供仪表盘完成趋势统计
          completedAt: input.status === 'completed' ? new Date() : null,
        },
        tx,
      )
      await this.activityRepository.create(
        {
          projectId: created.projectId,
          taskId: created.id,
          actorId: userId,
          type: 'task_created',
          data: { taskId: created.id, title: created.title },
        },
        tx,
      )
      const dto = toTaskDto(created)
      const outboxId = await this.stageTaskAssigned(tx, userId, dto)
      if (outboxId !== null) outboxIds.push(outboxId)
      return dto
    }

    let dto: TaskDto
    if (idempotencyKey !== undefined) {
      const result = await this.idempotency.execute({
        userId,
        scope: IDEMPOTENCY_SCOPES.TaskCreate,
        key: idempotencyKey,
        request: input,
        run: createInTx,
      })
      // 重放请求只返回首次结果，不重复执行缓存失效与通知等后置副作用
      if (result.replayed) return result.value
      dto = result.value
    } else {
      dto = await this.transactions.run(createInTx)
    }
    await this.invalidateTaskCaches([userId], [dto.projectId])
    await this.outbox.publish(outboxIds)
    return dto
  }

  // 负责人规则：仅项目任务可分配，且负责人必须是该项目成员
  private async assertValidAssignee(
    projectId: string | null,
    assigneeId: string | null,
    executor?: DbExecutor,
  ): Promise<void> {
    if (assigneeId === null) return
    if (projectId === null) {
      throw new BusinessException(
        ErrorCode.InvalidTaskAssignee,
        MessageKey.TaskAssigneeRequiresProject,
      )
    }
    if (!(await this.projectService.isMember(projectId, assigneeId, executor))) {
      throw new BusinessException(ErrorCode.InvalidTaskAssignee, MessageKey.TaskAssigneeNotMember)
    }
  }

  async list(userId: string, query: TaskListQuery): Promise<DeepReadonly<Paginated<TaskDto>>> {
    if (query.projectId) {
      await this.projectService.assertMember(query.projectId, userId)
    }
    return this.taskCache.readList(userId, query, async () => {
      const { items, total } = await this.repository.listVisibleToUser(userId, query)
      return paginate(items.map(toTaskDto), total, query)
    })
  }

  private taskNotFound(): BusinessException {
    return new BusinessException(ErrorCode.NotFound, MessageKey.TaskNotFound)
  }

  async get(userId: string, id: string): Promise<DeepReadonly<TaskDto>> {
    const dto = await this.taskCache.readDetail(userId, id, async () => {
      const row = await this.repository.findAccessibleById(id, userId)
      return row ? toTaskDto(row) : null
    })
    if (!dto) {
      throw this.taskNotFound()
    }
    return dto
  }

  async update(userId: string, id: string, input: UpdateTaskInput): Promise<TaskDto> {
    this.assertTaskImageLimit(input.description)
    const outboxIds: string[] = []
    const { current, row } = await this.transactions.run(async (tx) => {
      // 先锁定任务行，串行化同一任务的并发更新；后续校验基于锁后最新状态
      const current = await this.repository.findAccessibleByIdForUpdate(id, userId, tx)
      if (!current) {
        throw this.taskNotFound()
      }
      const projectChanged = input.projectId !== undefined && input.projectId !== current.projectId
      const nextProjectId = input.projectId === undefined ? current.projectId : input.projectId
      let nextAssigneeId = input.assigneeId === undefined ? current.assigneeId : input.assigneeId
      // 跨项目移动或移出项目时，原负责人可能已不属于目标项目，未显式指定则自动清空
      if (projectChanged && input.assigneeId === undefined) {
        nextAssigneeId = null
      }
      if (projectChanged && nextProjectId !== null) {
        await this.projectService.assertMember(nextProjectId, userId, tx)
      }
      await this.assertValidAssignee(nextProjectId, nextAssigneeId, tx)
      if (input.status !== undefined && !canTransitionTaskStatus(current.status, input.status)) {
        throw new BusinessException(
          ErrorCode.InvalidTaskStatusTransition,
          MessageKey.InvalidTaskStatusTransition,
          { from: current.status, to: input.status },
        )
      }
      const patch = toUpdateRecord(input)
      // 仅在状态实际发生变化时维护完成时间：完成时记录当前时间，重新打开时清空
      if (input.status !== undefined && input.status !== current.status) {
        if (input.status === 'completed') {
          patch.completedAt = new Date()
        } else if (current.status === 'completed') {
          patch.completedAt = null
        }
      }
      if (nextAssigneeId !== current.assigneeId) {
        patch.assigneeId = nextAssigneeId
      }
      const row = await this.repository.updateAccessible(id, userId, patch, tx)
      if (!row) {
        throw this.taskNotFound()
      }
      const changes = diffTaskChanges(current, patch, row)
      if (changes.length > 0) {
        await this.activityRepository.create(
          {
            projectId: row.projectId,
            taskId: row.id,
            actorId: userId,
            type: 'task_updated',
            data: { taskId: row.id, title: row.title, changes },
          },
          tx,
        )
      }
      if (row.assigneeId !== current.assigneeId) {
        const outboxId = await this.stageTaskAssigned(tx, userId, toTaskDto(row))
        if (outboxId !== null) outboxIds.push(outboxId)
      }
      return { current, row }
    })
    const dto = toTaskDto(row)
    await this.invalidateTaskCaches([userId, current.userId], [current.projectId, row.projectId])
    await this.outbox.publish(outboxIds)
    return dto
  }

  async remove(userId: string, id: string): Promise<void> {
    const { current, attachmentKeys } = await this.transactions.run(async (tx) => {
      const current = await this.repository.findAccessibleById(id, userId, tx)
      if (!current) {
        throw this.taskNotFound()
      }
      // 必须在删除任务前收集对象 key：附件行随任务级联删除，删后无法再查
      const attachmentKeys = await this.attachmentRepository.listObjectKeysByTask(id, tx)
      const deleted = await this.repository.deleteAccessible(id, userId, tx)
      if (!deleted) {
        throw this.taskNotFound()
      }
      await this.activityRepository.create(
        {
          projectId: current.projectId,
          taskId: null,
          actorId: userId,
          type: 'task_deleted',
          data: { taskId: current.id, title: current.title },
        },
        tx,
      )
      return { current, attachmentKeys }
    })
    await this.invalidateTaskCaches([userId, current.userId], [current.projectId])
    // 数据库已提交，对象清理失败不影响删除结果，残留由每日孤儿清理兜底
    for (const objectKey of attachmentKeys) {
      await this.storage.deleteTaskAttachmentObject(objectKey)
    }
  }

  async listActivities(
    userId: string,
    taskId: string,
    query: ActivityListQuery,
  ): Promise<CursorPaginated<ActivityDto>> {
    const row = await this.repository.findAccessibleById(taskId, userId)
    if (!row) {
      throw this.taskNotFound()
    }
    return listActivityPage(this.activityRepository, { taskId }, query)
  }
}
