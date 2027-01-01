import { Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common'
import {
  type ActivityDto,
  type ActivityListQuery,
  activityListQuerySchema,
  type CreateTaskInput,
  type CursorPaginated,
  createTaskSchema,
  type DeepReadonly,
  idempotencyKeySchema,
  type Paginated,
  type TaskDto,
  type TaskListQuery,
  taskListQuerySchema,
  type UpdateTaskInput,
  updateTaskSchema,
} from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { ValidatedHeaders } from '../../common/decorators/validated-headers.decorator.js'
import { ZodBody, ZodQuery } from '../../common/decorators/zod-param.decorator.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js'
import type { SessionUser } from '../auth/auth.service.js'
import { TaskService } from './task.service.js'

@Controller('tasks')
@UseGuards(AuthGuard)
export class TaskController {
  constructor(private readonly taskService: TaskService) {}

  @Post()
  async create(
    @CurrentUser() user: SessionUser,
    @ValidatedHeaders('idempotency-key', new ZodValidationPipe(idempotencyKeySchema.optional()))
    idempotencyKey: string | undefined,
    @ZodBody(createTaskSchema) body: CreateTaskInput,
  ): Promise<TaskDto> {
    return this.taskService.create(user.id, body, idempotencyKey)
  }

  @Get()
  async list(
    @CurrentUser() user: SessionUser,
    @ZodQuery(taskListQuerySchema) query: TaskListQuery,
  ): Promise<DeepReadonly<Paginated<TaskDto>>> {
    return this.taskService.list(user.id, query)
  }

  @Get(':id')
  async get(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<TaskDto> {
    return this.taskService.get(user.id, id)
  }

  @Get(':id/activities')
  async listActivities(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @ZodQuery(activityListQuerySchema) query: ActivityListQuery,
  ): Promise<CursorPaginated<ActivityDto>> {
    return this.taskService.listActivities(user.id, id, query)
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @ZodBody(updateTaskSchema) body: UpdateTaskInput,
  ): Promise<TaskDto> {
    return this.taskService.update(user.id, id, body)
  }

  @Delete(':id')
  async remove(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<null> {
    await this.taskService.remove(user.id, id)
    return null
  }
}
