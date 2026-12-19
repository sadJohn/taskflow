import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common'
import {
  type CreateProjectInput,
  createProjectSchema,
  type Paginated,
  type ProjectDto,
  type ProjectListQuery,
  projectListQuerySchema,
  type UpdateProjectInput,
  updateProjectSchema,
} from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js'
import type { SessionUser } from '../auth/auth.service.js'
// biome-ignore lint/style/useImportType: emitDecoratorMetadata 依赖运行时引用供 NestJS 注入
import { ProjectService } from './project.service.js'

@Controller('projects')
@UseGuards(AuthGuard)
export class ProjectController {
  constructor(private readonly projectService: ProjectService) {}

  @Post()
  async create(
    @CurrentUser() user: SessionUser,
    @Body(new ZodValidationPipe(createProjectSchema)) body: CreateProjectInput,
  ): Promise<ProjectDto> {
    return this.projectService.create(user.id, body)
  }

  @Get()
  async list(
    @CurrentUser() user: SessionUser,
    @Query(new ZodValidationPipe(projectListQuerySchema)) query: ProjectListQuery,
  ): Promise<Paginated<ProjectDto>> {
    return this.projectService.list(user.id, query)
  }

  @Get(':id')
  async get(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<ProjectDto> {
    return this.projectService.get(user.id, id)
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateProjectSchema)) body: UpdateProjectInput,
  ): Promise<ProjectDto> {
    return this.projectService.update(user.id, id, body)
  }

  @Delete(':id')
  async remove(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<null> {
    await this.projectService.remove(user.id, id)
    return null
  }
}
