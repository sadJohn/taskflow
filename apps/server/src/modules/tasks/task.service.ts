import { HttpStatus, Injectable } from '@nestjs/common'
import {
  type CreateTaskInput,
  canTransitionTaskStatus,
  ErrorCode,
  MessageKey,
  type Paginated,
  paginate,
  type TaskDto,
  type TaskListQuery,
  type UpdateTaskInput,
} from '@repo/shared'
import { uuidv7 } from 'uuidv7'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { ProjectService } from '../projects/project.service.js'
import type { TaskRow, UpdateTaskRecord } from './task.repository.js'
import { TaskRepository } from './task.repository.js'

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

@Injectable()
export class TaskService {
  constructor(
    private readonly repository: TaskRepository,
    private readonly projectService: ProjectService,
  ) {}

  async create(userId: string, input: CreateTaskInput): Promise<TaskDto> {
    const projectId = input.projectId ?? null
    const assigneeId = input.assigneeId ?? null
    if (projectId !== null) {
      await this.projectService.assertMember(projectId, userId)
    }
    await this.assertValidAssignee(projectId, assigneeId)
    const row = await this.repository.create({
      id: uuidv7(),
      userId,
      projectId,
      assigneeId,
      title: input.title,
      description: input.description ?? null,
      status: input.status,
      priority: input.priority,
      dueAt: input.dueAt ? new Date(input.dueAt) : null,
    })
    return toTaskDto(row)
  }

  // 负责人规则：仅项目任务可分配，且负责人必须是该项目成员
  private async assertValidAssignee(
    projectId: string | null,
    assigneeId: string | null,
  ): Promise<void> {
    if (assigneeId === null) return
    if (projectId === null) {
      throw new BusinessException(
        ErrorCode.InvalidTaskAssignee,
        MessageKey.TaskAssigneeRequiresProject,
        undefined,
        HttpStatus.BAD_REQUEST,
      )
    }
    if (!(await this.projectService.isMember(projectId, assigneeId))) {
      throw new BusinessException(
        ErrorCode.InvalidTaskAssignee,
        MessageKey.TaskAssigneeNotMember,
        undefined,
        HttpStatus.BAD_REQUEST,
      )
    }
  }

  async list(userId: string, query: TaskListQuery): Promise<Paginated<TaskDto>> {
    if (query.projectId) {
      await this.projectService.assertMember(query.projectId, userId)
    }
    const { items, total } = await this.repository.listVisibleToUser(userId, query)
    return paginate(items.map(toTaskDto), total, query)
  }

  private taskNotFound(): BusinessException {
    return new BusinessException(
      ErrorCode.NotFound,
      MessageKey.TaskNotFound,
      undefined,
      HttpStatus.NOT_FOUND,
    )
  }

  async get(userId: string, id: string): Promise<TaskDto> {
    const row = await this.repository.findAccessibleById(id, userId)
    if (!row) {
      throw this.taskNotFound()
    }
    return toTaskDto(row)
  }

  async update(userId: string, id: string, input: UpdateTaskInput): Promise<TaskDto> {
    const current = await this.repository.findAccessibleById(id, userId)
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
      await this.projectService.assertMember(nextProjectId, userId)
    }
    await this.assertValidAssignee(nextProjectId, nextAssigneeId)
    if (input.status !== undefined && !canTransitionTaskStatus(current.status, input.status)) {
      throw new BusinessException(
        ErrorCode.InvalidTaskStatusTransition,
        MessageKey.InvalidTaskStatusTransition,
        { from: current.status, to: input.status },
        HttpStatus.CONFLICT,
      )
    }
    const patch = toUpdateRecord(input)
    if (nextAssigneeId !== current.assigneeId) {
      patch.assigneeId = nextAssigneeId
    }
    const row = await this.repository.updateAccessible(id, userId, patch)
    if (!row) {
      throw this.taskNotFound()
    }
    return toTaskDto(row)
  }

  async remove(userId: string, id: string): Promise<void> {
    const deleted = await this.repository.deleteAccessible(id, userId)
    if (!deleted) {
      throw this.taskNotFound()
    }
  }
}
