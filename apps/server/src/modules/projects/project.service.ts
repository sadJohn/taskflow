import { Injectable, Logger } from '@nestjs/common'
import type { DbExecutor } from '@repo/db'
import {
  type ActivityDto,
  type ActivityListQuery,
  type AddProjectMemberInput,
  type CreateProjectInput,
  type CursorPaginated,
  ErrorCode,
  MessageKey,
  type Paginated,
  type ProjectDto,
  type ProjectListQuery,
  type ProjectMemberDto,
  type ProjectRole,
  paginate,
  type UpdateProjectInput,
} from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { ActivityRepository } from '../activities/activity.repository.js'
import { listActivityPage } from '../activities/activity-pagination.js'
import { DashboardCacheService } from '../cache/dashboard-cache.service.js'
import { TaskCacheService } from '../cache/task-cache.service.js'
import { DatabaseTransactionService } from '../database/database-transaction.service.js'
import { IDEMPOTENCY_SCOPES, IdempotencyService } from '../idempotency/idempotency.service.js'
import { StorageService } from '../storage/storage.service.js'
import type { ProjectWithRoleRow, UpdateProjectRecord } from './project.repository.js'
import { ProjectRepository } from './project.repository.js'
import type { ProjectMemberRow } from './project-member.repository.js'
import { ProjectMemberRepository } from './project-member.repository.js'

function toProjectDto(row: ProjectWithRoleRow): ProjectDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.status,
    ownerId: row.ownerId,
    role: row.role,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

function toMemberDto(
  row: ProjectMemberRow,
  resolveImageUrl: (key: string | null) => string | null,
): ProjectMemberDto {
  return {
    projectId: row.projectId,
    userId: row.userId,
    email: row.email,
    name: row.name,
    imageUrl: resolveImageUrl(row.image),
    role: row.role,
    joinedAt: row.joinedAt.toISOString(),
  }
}

function toUpdateRecord(input: UpdateProjectInput): UpdateProjectRecord {
  const patch: UpdateProjectRecord = {}
  if (input.name !== undefined) patch.name = input.name
  if (input.description !== undefined) patch.description = input.description
  if (input.status !== undefined) patch.status = input.status
  return patch
}

@Injectable()
export class ProjectService {
  private readonly logger = new Logger(ProjectService.name)

  constructor(
    private readonly repository: ProjectRepository,
    private readonly memberRepository: ProjectMemberRepository,
    private readonly activityRepository: ActivityRepository,
    private readonly taskCache: TaskCacheService,
    private readonly dashboardCache: DashboardCacheService,
    private readonly transactions: DatabaseTransactionService,
    private readonly idempotency: IdempotencyService,
    private readonly storage: StorageService,
  ) {}

  async create(
    userId: string,
    input: CreateProjectInput,
    idempotencyKey?: string,
  ): Promise<ProjectDto> {
    const createInTx = async (tx: DbExecutor): Promise<ProjectDto> => {
      const row = await this.repository.createWithOwner(
        {
          ownerId: userId,
          name: input.name.trim(),
          description: input.description ?? null,
          status: input.status,
        },
        tx,
      )
      return toProjectDto({ ...row, role: 'owner' })
    }
    let dto: ProjectDto
    if (idempotencyKey === undefined) {
      dto = await this.transactions.run(createInTx)
    } else {
      const result = await this.idempotency.execute({
        userId,
        scope: IDEMPOTENCY_SCOPES.ProjectCreate,
        key: idempotencyKey,
        request: input,
        run: createInTx,
      })
      // 重放请求不重复执行缓存失效
      if (result.replayed) return result.value
      dto = result.value
    }
    // 新建项目改变项目总数
    await this.invalidateUserCaches([userId])
    return dto
  }

  async list(userId: string, query: ProjectListQuery): Promise<Paginated<ProjectDto>> {
    const { items, total } = await this.repository.listVisibleToUser(userId, query)
    return paginate(items.map(toProjectDto), total, query)
  }

  private projectNotFound(): BusinessException {
    return new BusinessException(ErrorCode.NotFound, MessageKey.ProjectNotFound)
  }

  private projectUserNotFound(): BusinessException {
    return new BusinessException(ErrorCode.NotFound, MessageKey.ProjectUserNotFound)
  }

  private projectMemberNotFound(): BusinessException {
    return new BusinessException(ErrorCode.NotFound, MessageKey.ProjectMemberNotFound)
  }

  async get(userId: string, id: string): Promise<ProjectDto> {
    const row = await this.repository.findVisibleById(id, userId)
    if (!row) {
      throw this.projectNotFound()
    }
    return toProjectDto(row)
  }

  async assertMember(
    projectId: string,
    userId: string,
    executor?: DbExecutor,
  ): Promise<ProjectRole> {
    const role = await this.repository.findRole(projectId, userId, executor)
    if (!role) {
      throw this.projectNotFound()
    }
    return role
  }

  async isMember(projectId: string, userId: string, executor?: DbExecutor): Promise<boolean> {
    return (await this.repository.findRole(projectId, userId, executor)) !== null
  }

  async listMemberIds(projectId: string): Promise<string[]> {
    return this.memberRepository.listUserIdsByProject(projectId)
  }

  private async invalidateUserCaches(userIds: string[]): Promise<void> {
    try {
      await Promise.all([
        this.taskCache.invalidateUsers(userIds),
        this.dashboardCache.invalidateUsers(userIds),
      ])
    } catch (error) {
      this.logger.warn(
        { userIds, err: error instanceof Error ? error : new Error(String(error)) },
        '任务与仪表盘缓存失效失败',
      )
    }
  }

  private async requireOwner(projectId: string, userId: string): Promise<ProjectWithRoleRow> {
    const project = await this.repository.findVisibleById(projectId, userId)
    if (!project) {
      throw this.projectNotFound()
    }
    if (project.role !== 'owner') {
      throw new BusinessException(ErrorCode.Forbidden)
    }
    return project
  }

  async update(userId: string, id: string, input: UpdateProjectInput): Promise<ProjectDto> {
    await this.requireOwner(id, userId)
    const row = await this.repository.updateById(id, toUpdateRecord(input))
    if (!row) {
      throw this.projectNotFound()
    }
    // 项目名称/状态变更影响所有成员仪表盘中的项目统计与 Top 项目
    const memberIds = await this.memberRepository.listUserIdsByProject(id)
    await this.invalidateUserCaches(memberIds)
    return toProjectDto({ ...row, role: 'owner' })
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.requireOwner(id, userId)
    // 删除前读取成员列表，删除会级联清理 project_member
    const memberIds = await this.memberRepository.listUserIdsByProject(id)
    const deleted = await this.repository.deleteById(id)
    if (!deleted) {
      throw this.projectNotFound()
    }
    await this.invalidateUserCaches(memberIds)
  }

  async listMembers(userId: string, projectId: string): Promise<ProjectMemberDto[]> {
    await this.assertMember(projectId, userId)
    const rows = await this.memberRepository.listByProject(projectId)
    return rows.map((row) => toMemberDto(row, (key) => this.storage.toPublicUrl(key)))
  }

  async addMember(
    userId: string,
    projectId: string,
    input: AddProjectMemberInput,
  ): Promise<ProjectMemberDto> {
    await this.requireOwner(projectId, userId)
    const target = await this.memberRepository.findUserByEmail(input.email)
    if (!target) {
      throw this.projectUserNotFound()
    }
    const inserted = await this.memberRepository.addMember(projectId, target.id)
    if (!inserted) {
      throw new BusinessException(ErrorCode.ProjectMemberExists)
    }
    await this.invalidateUserCaches([target.id])
    return {
      projectId: inserted.projectId,
      userId: inserted.userId,
      email: target.email,
      name: target.name,
      imageUrl: this.storage.toPublicUrl(target.image),
      role: inserted.role,
      joinedAt: inserted.joinedAt.toISOString(),
    }
  }

  async removeMember(userId: string, projectId: string, targetUserId: string): Promise<void> {
    const project = await this.requireOwner(projectId, userId)
    if (targetUserId === project.ownerId) {
      throw new BusinessException(ErrorCode.ProjectOwnerCannotBeRemoved)
    }
    const removed = await this.memberRepository.removeMember(projectId, targetUserId)
    if (!removed) {
      throw this.projectMemberNotFound()
    }
    const remaining = await this.memberRepository.listUserIdsByProject(projectId)
    await this.invalidateUserCaches([targetUserId, ...remaining])
  }

  async listActivities(
    userId: string,
    projectId: string,
    query: ActivityListQuery,
  ): Promise<CursorPaginated<ActivityDto>> {
    await this.assertMember(projectId, userId)
    return listActivityPage(this.activityRepository, { projectId }, query)
  }
}
