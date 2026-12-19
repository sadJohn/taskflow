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
    if (projectId !== null) {
      await this.projectService.assertMember(projectId, userId)
    }
    const row = await this.repository.create({
      id: uuidv7(),
      userId,
      projectId,
      title: input.title,
      description: input.description ?? null,
      status: input.status,
      priority: input.priority,
      dueAt: input.dueAt ? new Date(input.dueAt) : null,
    })
    return toTaskDto(row)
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
    if (input.status !== undefined && !canTransitionTaskStatus(current.status, input.status)) {
      throw new BusinessException(
        ErrorCode.InvalidTaskStatusTransition,
        MessageKey.InvalidTaskStatusTransition,
        { from: current.status, to: input.status },
        HttpStatus.CONFLICT,
      )
    }
    if (
      input.projectId !== undefined &&
      input.projectId !== null &&
      input.projectId !== current.projectId
    ) {
      await this.projectService.assertMember(input.projectId, userId)
    }
    const row = await this.repository.updateAccessible(id, userId, toUpdateRecord(input))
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
