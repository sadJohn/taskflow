import { Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common'
import {
  type ActivityDto,
  type ActivityListQuery,
  type AddProjectMemberInput,
  activityListQuerySchema,
  addProjectMemberSchema,
  type CreateProjectInput,
  type CursorPaginated,
  createProjectSchema,
  idempotencyKeySchema,
  type Paginated,
  type ProjectDto,
  type ProjectListQuery,
  type ProjectMemberDto,
  projectListQuerySchema,
  type TransferOwnershipInput,
  transferOwnershipSchema,
  type UpdateProjectInput,
  updateProjectSchema,
} from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { RateLimit } from '../../common/decorators/rate-limit.decorator.js'
import { ValidatedHeaders } from '../../common/decorators/validated-headers.decorator.js'
import { ZodBody, ZodQuery } from '../../common/decorators/zod-param.decorator.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js'
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js'
import type { SessionUser } from '../auth/auth.service.js'
import { ProjectService } from './project.service.js'

@Controller('projects')
@UseGuards(AuthGuard)
export class ProjectController {
  constructor(private readonly projectService: ProjectService) {}

  @Post()
  async create(
    @CurrentUser() user: SessionUser,
    @ValidatedHeaders('idempotency-key', new ZodValidationPipe(idempotencyKeySchema.optional()))
    idempotencyKey: string | undefined,
    @ZodBody(createProjectSchema) body: CreateProjectInput,
  ): Promise<ProjectDto> {
    return this.projectService.create(user.id, body, idempotencyKey)
  }

  @Get()
  async list(
    @CurrentUser() user: SessionUser,
    @ZodQuery(projectListQuerySchema) query: ProjectListQuery,
  ): Promise<Paginated<ProjectDto>> {
    return this.projectService.list(user.id, query)
  }

  @Get(':id')
  async get(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<ProjectDto> {
    return this.projectService.get(user.id, id)
  }

  @Get(':id/activities')
  async listActivities(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @ZodQuery(activityListQuerySchema) query: ActivityListQuery,
  ): Promise<CursorPaginated<ActivityDto>> {
    return this.projectService.listActivities(user.id, id, query)
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @ZodBody(updateProjectSchema) body: UpdateProjectInput,
  ): Promise<ProjectDto> {
    return this.projectService.update(user.id, id, body)
  }

  @Delete(':id')
  async remove(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<null> {
    await this.projectService.remove(user.id, id)
    return null
  }

  @Get(':id/members')
  async listMembers(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
  ): Promise<ProjectMemberDto[]> {
    return this.projectService.listMembers(user.id, id)
  }

  @Post(':id/members')
  // 按客户端 IP 维度限流
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'project-member-add', limit: 10, windowMs: 60_000 })
  async addMember(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @ZodBody(addProjectMemberSchema) body: AddProjectMemberInput,
  ): Promise<ProjectMemberDto> {
    return this.projectService.addMember(user.id, id, body)
  }

  @Post(':id/transfer-ownership')
  async transferOwnership(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @ZodBody(transferOwnershipSchema) body: TransferOwnershipInput,
  ): Promise<ProjectDto> {
    return this.projectService.transferOwnership(user.id, id, body)
  }

  @Delete(':id/members/:userId')
  async removeMember(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Param('userId') userId: string,
  ): Promise<null> {
    await this.projectService.removeMember(user.id, id, userId)
    return null
  }
}
