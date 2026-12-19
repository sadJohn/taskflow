import { Injectable } from '@nestjs/common'
import {
  type CreateTaskInput,
  type Paginated,
  paginate,
  type TaskDto,
  type TaskListQuery,
} from '@repo/shared'
import { uuidv7 } from 'uuidv7'
import type { TaskRow } from './task.repository.js'
// biome-ignore lint/style/useImportType: emitDecoratorMetadata 依赖运行时引用供 NestJS 注入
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
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

@Injectable()
export class TaskService {
  constructor(private readonly repository: TaskRepository) {}

  async create(userId: string, input: CreateTaskInput): Promise<TaskDto> {
    const row = await this.repository.create({
      id: uuidv7(),
      userId,
      title: input.title,
      description: input.description ?? null,
      status: input.status,
      priority: input.priority,
      dueAt: input.dueAt ? new Date(input.dueAt) : null,
    })
    return toTaskDto(row)
  }

  async list(userId: string, query: TaskListQuery): Promise<Paginated<TaskDto>> {
    const { items, total } = await this.repository.listByOwner(userId, query)
    return paginate(items.map(toTaskDto), total, query)
  }
}
