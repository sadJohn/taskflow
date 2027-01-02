import { Injectable } from '@nestjs/common'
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
  PERSONAL_ORGANIZATION_FILTER,
  type ProjectDto,
  type ProjectListQuery,
  type ProjectMemberDto,
  type ProjectRole,
  paginate,
  type TransferOwnershipInput,
  type UpdateProjectInput,
} from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { ActivityRepository } from '../activities/activity.repository.js'
import { listActivityPage } from '../activities/activity-pagination.js'
import { CacheHelperService } from '../cache/cache-helper.service.js'
import { DatabaseTransactionService } from '../database/database-transaction.service.js'
import { IDEMPOTENCY_SCOPES, IdempotencyService } from '../idempotency/idempotency.service.js'
import { OrganizationService } from '../organizations/organization.service.js'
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
    orgId: row.orgId,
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
  constructor(
    private readonly repository: ProjectRepository,
    private readonly memberRepository: ProjectMemberRepository,
    private readonly activityRepository: ActivityRepository,
    private readonly userCacheInvalidation: CacheHelperService,
    private readonly transactions: DatabaseTransactionService,
    private readonly idempotency: IdempotencyService,
    private readonly storage: StorageService,
    private readonly organizations: OrganizationService,
  ) {}

  async create(
    userId: string,
    input: CreateProjectInput,
    idempotencyKey?: string,
  ): Promise<ProjectDto> {
    const createInTx = async (tx: DbExecutor): Promise<ProjectDto> => {
      if (input.orgId !== null) {
        await this.organizations.assertMember(input.orgId, userId, tx)
      }
      const row = await this.repository.createWithOwner(
        {
          ownerId: userId,
          name: input.name.trim(),
          description: input.description ?? null,
          orgId: input.orgId,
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
    await this.userCacheInvalidation.invalidateUsers([userId])
    return dto
  }

  async list(userId: string, query: ProjectListQuery): Promise<Paginated<ProjectDto>> {
    if (query.orgId !== undefined && query.orgId !== PERSONAL_ORGANIZATION_FILTER) {
      await this.organizations.assertMember(query.orgId, userId)
    }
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
    const access = await this.repository.findAccessibleRole(projectId, userId, executor)
    if (!access) {
      throw this.projectNotFound()
    }
    return access.role
  }

  async isMember(projectId: string, userId: string, executor?: DbExecutor): Promise<boolean> {
    return (await this.repository.findAccessibleRole(projectId, userId, executor)) !== null
  }

  async listMemberIds(projectId: string): Promise<string[]> {
    return this.memberRepository.listUserIdsByProject(projectId)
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
    await this.userCacheInvalidation.invalidateUsers(memberIds)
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
    await this.userCacheInvalidation.invalidateUsers(memberIds)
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
    const project = await this.requireOwner(projectId, userId)
    const target = await this.memberRepository.findUserByEmail(input.email)
    if (!target) {
      throw this.projectUserNotFound()
    }
    if (project.orgId !== null && !(await this.organizations.isMember(project.orgId, target.id))) {
      throw new BusinessException(
        ErrorCode.ProjectMemberMustBeOrgMember,
        MessageKey.ProjectMemberMustBeOrgMember,
      )
    }
    const inserted = await this.memberRepository.addMember(projectId, target.id)
    if (!inserted) {
      throw new BusinessException(ErrorCode.ProjectMemberExists)
    }
    await this.userCacheInvalidation.invalidateUsers([target.id])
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
    await this.requireOwner(projectId, userId)
    // 与所有权转让共用项目行锁串行化：锁内重新校验调用者仍是 owner、目标仍不是 owner
    const removed = await this.transactions.run(async (tx) => {
      const project = await this.repository.findByIdForUpdate(projectId, tx)
      if (!project) {
        throw this.projectNotFound()
      }
      const callerRole = await this.memberRepository.findMemberRole(projectId, userId, tx)
      if (callerRole !== 'owner') {
        throw new BusinessException(ErrorCode.Forbidden)
      }
      if (targetUserId === project.ownerId) {
        throw new BusinessException(ErrorCode.ProjectOwnerCannotBeRemoved)
      }
      return this.memberRepository.removeMember(projectId, targetUserId, tx)
    })
    if (!removed) {
      throw this.projectMemberNotFound()
    }
    const remaining = await this.memberRepository.listUserIdsByProject(projectId)
    await this.userCacheInvalidation.invalidateUsers([targetUserId, ...remaining])
  }

  async listActivities(
    userId: string,
    projectId: string,
    query: ActivityListQuery,
  ): Promise<CursorPaginated<ActivityDto>> {
    await this.assertMember(projectId, userId)
    return listActivityPage(this.activityRepository, { projectId }, query)
  }

  async transferOwnership(
    userId: string,
    projectId: string,
    input: TransferOwnershipInput,
  ): Promise<ProjectDto> {
    const project = await this.requireOwner(projectId, userId)
    if (input.userId === project.ownerId) {
      return toProjectDto(project)
    }
    const updated = await this.transactions.run(async (tx) => {
      // 先锁项目行，再校验/更新归属与成员角色，避免并发转让互相覆盖或与移除成员交错
      const locked = await this.repository.findByIdForUpdate(projectId, tx)
      if (!locked) {
        throw this.projectNotFound()
      }
      const callerRole = await this.memberRepository.findMemberRole(projectId, userId, tx)
      if (callerRole !== 'owner') {
        throw new BusinessException(ErrorCode.Forbidden)
      }
      if (input.userId === locked.ownerId) {
        return { ...locked, role: 'owner' as const }
      }
      const targetRole = await this.memberRepository.findMemberRole(projectId, input.userId, tx)
      if (targetRole === null) {
        throw this.projectMemberNotFound()
      }
      const row = await this.repository.updateOwnerId(projectId, input.userId, locked.ownerId, tx)
      if (!row) {
        throw this.projectNotFound()
      }
      await this.memberRepository.transferOwnership(projectId, locked.ownerId, input.userId, tx)
      return { ...row, role: 'member' as const }
    })
    return toProjectDto(updated)
  }
}
