import { randomBytes } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import type { DbExecutor } from '@repo/db'
import {
  type CreateOrganizationInput,
  ErrorCode,
  MessageKey,
  ORGANIZATION_INVITATION_TOKEN_BYTES,
  ORGANIZATION_INVITATION_TTL_MS,
  ORGANIZATION_MAX_OWNED_PER_USER,
  type OrganizationDto,
  type OrganizationInvitationDto,
  type OrganizationInvitationPreviewDto,
  type OrganizationMemberDto,
  type OrganizationRole,
  type TransferOwnershipInput,
  type UpdateOrganizationInput,
} from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { CacheHelperService } from '../cache/cache-helper.service.js'
import { DatabaseTransactionService } from '../database/database-transaction.service.js'
import { OwnershipNotifier } from '../notifications/ownership-notifier.service.js'
import { StorageService } from '../storage/storage.service.js'
import type {
  OrganizationRow,
  OrganizationWithRoleRow,
  UpdateOrganizationRecord,
} from './organization.repository.js'
import { OrganizationRepository } from './organization.repository.js'
import {
  resolveInvitationStatus,
  toOrganizationInvitationDto,
} from './organization-invitation.mapper.js'
import { OrganizationInvitationRepository } from './organization-invitation.repository.js'
import type { OrganizationMemberRow } from './organization-member.repository.js'
import { OrganizationMemberRepository } from './organization-member.repository.js'

function toOrganizationDto(row: OrganizationWithRoleRow): OrganizationDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    role: row.role,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

function toMemberDto(
  row: OrganizationMemberRow,
  resolveImageUrl: (key: string | null) => string | null,
): OrganizationMemberDto {
  return {
    orgId: row.orgId,
    userId: row.userId,
    email: row.email,
    name: row.name,
    imageUrl: resolveImageUrl(row.image),
    role: row.role,
    joinedAt: row.joinedAt.toISOString(),
  }
}

function toUpdateRecord(input: UpdateOrganizationInput): UpdateOrganizationRecord {
  const patch: UpdateOrganizationRecord = {}
  if (input.name !== undefined) patch.name = input.name.trim()
  if (input.description !== undefined) patch.description = input.description
  return patch
}

@Injectable()
export class OrganizationService {
  constructor(
    private readonly repository: OrganizationRepository,
    private readonly memberRepository: OrganizationMemberRepository,
    private readonly transactions: DatabaseTransactionService,
    private readonly cacheHelper: CacheHelperService,
    private readonly storage: StorageService,
    private readonly invitationRepository: OrganizationInvitationRepository,
    private readonly ownershipNotifier: OwnershipNotifier,
  ) {}

  private organizationNotFound(): BusinessException {
    return new BusinessException(ErrorCode.OrganizationNotFound)
  }

  private invitationInvalid(): BusinessException {
    return new BusinessException(
      ErrorCode.OrganizationInvitationInvalid,
      MessageKey.OrganizationInvitationInvalid,
    )
  }

  private ownerCannotLeave(): BusinessException {
    return new BusinessException(
      ErrorCode.OrganizationOwnerCannotLeave,
      MessageKey.OrganizationOwnerCannotLeave,
    )
  }

  private memberNotFound(): BusinessException {
    return new BusinessException(
      ErrorCode.OrganizationMemberNotFound,
      MessageKey.OrganizationMemberNotFound,
    )
  }

  private memberOwnsProjects(): BusinessException {
    return new BusinessException(
      ErrorCode.OrganizationMemberOwnsProjects,
      MessageKey.OrganizationMemberOwnsProjects,
    )
  }

  private async requireOwner(orgId: string, userId: string): Promise<OrganizationWithRoleRow> {
    const organization = await this.repository.findForUser(orgId, userId)
    if (!organization) {
      throw this.organizationNotFound()
    }
    if (organization.role !== 'owner') {
      throw new BusinessException(ErrorCode.Forbidden)
    }
    return organization
  }

  async create(userId: string, input: CreateOrganizationInput): Promise<OrganizationDto> {
    const ownedCount = await this.repository.countOwnedByUser(userId)
    if (ownedCount >= ORGANIZATION_MAX_OWNED_PER_USER) {
      throw new BusinessException(ErrorCode.OrganizationLimitReached)
    }
    return this.transactions.run(async (tx) => {
      const row = await this.repository.createWithOwner(
        { name: input.name.trim(), description: input.description ?? null },
        userId,
        tx,
      )
      return toOrganizationDto({ ...row, role: 'owner' })
    })
  }

  async list(userId: string): Promise<OrganizationDto[]> {
    const rows = await this.repository.listByUser(userId)
    return rows.map(toOrganizationDto)
  }

  async get(userId: string, orgId: string): Promise<OrganizationDto> {
    const row = await this.repository.findForUser(orgId, userId)
    if (!row) {
      throw this.organizationNotFound()
    }
    return toOrganizationDto(row)
  }

  async assertMember(
    orgId: string,
    userId: string,
    executor?: DbExecutor,
  ): Promise<OrganizationRole> {
    const role = await this.memberRepository.findRole(orgId, userId, executor)
    if (!role) {
      throw this.organizationNotFound()
    }
    return role
  }

  async isMember(orgId: string, userId: string, executor?: DbExecutor): Promise<boolean> {
    return (await this.memberRepository.findRole(orgId, userId, executor)) !== null
  }

  async update(
    userId: string,
    orgId: string,
    input: UpdateOrganizationInput,
  ): Promise<OrganizationDto> {
    await this.requireOwner(orgId, userId)
    const row: OrganizationRow | null = await this.repository.updateById(
      orgId,
      toUpdateRecord(input),
    )
    if (!row) {
      throw this.organizationNotFound()
    }
    return toOrganizationDto({ ...row, role: 'owner' })
  }

  async remove(userId: string, orgId: string): Promise<void> {
    await this.requireOwner(orgId, userId)
    const projectCount = await this.repository.countProjects(orgId)
    if (projectCount > 0) {
      throw new BusinessException(ErrorCode.OrganizationHasProjects)
    }
    const deleted = await this.repository.deleteById(orgId)
    if (!deleted) {
      throw this.organizationNotFound()
    }
  }

  async listMembers(userId: string, orgId: string): Promise<OrganizationMemberDto[]> {
    await this.assertMember(orgId, userId)
    const rows = await this.memberRepository.listByOrg(orgId)
    return rows.map((row) => toMemberDto(row, (key) => this.storage.toPublicUrl(key)))
  }

  async removeMember(userId: string, orgId: string, targetUserId: string): Promise<void> {
    const result = await this.transactions.run(async (tx) => {
      // 全局锁序：organization → project → task → project_member → organization_member
      // 锁 organization 行串行化所有成员/所有权变更，锁内重新校验调用者与目标角色
      const organization = await this.repository.findByIdForUpdate(orgId, tx)
      if (!organization) {
        throw this.organizationNotFound()
      }
      const callerRole = await this.memberRepository.findRole(orgId, userId, tx)
      if (callerRole === null) {
        throw this.organizationNotFound()
      }
      if (callerRole !== 'owner') {
        throw new BusinessException(ErrorCode.Forbidden)
      }
      if (targetUserId === userId) {
        throw this.ownerCannotLeave()
      }
      const targetRole = await this.memberRepository.findRole(orgId, targetUserId, tx)
      if (!targetRole) {
        throw this.memberNotFound()
      }
      if (targetRole === 'owner') {
        throw this.ownerCannotLeave()
      }
      const result = await this.memberRepository.removeMemberWithProjectCleanup(
        orgId,
        targetUserId,
        tx,
      )
      if (result.status === 'owns_projects') {
        throw this.memberOwnsProjects()
      }
      const outboxId = await this.ownershipNotifier.stageOrganizationMemberRemoved(
        tx,
        targetUserId,
        orgId,
        organization.name,
        result.unassignedTaskCount,
      )
      return { removal: result, outboxId }
    })
    await this.cacheHelper.invalidateUsers(result.removal.affectedUserIds)
    // 事务提交后即时发布，失败由 outbox-relay 补偿
    await this.ownershipNotifier.publish([result.outboxId])
  }

  async leave(userId: string, orgId: string): Promise<void> {
    const result = await this.transactions.run(async (tx) => {
      // 与 transferOwnership 共用 organization 行锁：锁内重新校验角色，避免在被提升为 owner 后仍退出
      const organization = await this.repository.findByIdForUpdate(orgId, tx)
      if (!organization) {
        throw this.organizationNotFound()
      }
      const role = await this.memberRepository.findRole(orgId, userId, tx)
      if (!role) {
        throw this.organizationNotFound()
      }
      if (role === 'owner') {
        throw this.ownerCannotLeave()
      }
      const ownerUserId = await this.memberRepository.findOwnerUserId(orgId, tx)
      const removal = await this.memberRepository.removeMemberWithProjectCleanup(orgId, userId, tx)
      if (removal.status === 'owns_projects') {
        throw this.memberOwnsProjects()
      }
      const outboxIds: string[] = []
      if (ownerUserId !== null && ownerUserId !== userId) {
        outboxIds.push(
          await this.ownershipNotifier.stageOrganizationMemberLeft(
            tx,
            ownerUserId,
            orgId,
            organization.name,
            userId,
          ),
        )
      }
      return { removal, outboxIds }
    })
    await this.cacheHelper.invalidateUsers(result.removal.affectedUserIds)
    // 事务提交后即时发布，失败由 outbox-relay 补偿
    await this.ownershipNotifier.publish(result.outboxIds)
  }

  async transferOwnership(
    userId: string,
    orgId: string,
    input: TransferOwnershipInput,
  ): Promise<OrganizationDto> {
    const result = await this.transactions.run(async (tx) => {
      // 锁 organization 行：并发转让/退出/移除/注销在其上串行化，避免出现零 owner 或部分唯一索引 500
      const organization = await this.repository.findByIdForUpdate(orgId, tx)
      if (!organization) {
        throw this.organizationNotFound()
      }
      const callerRole = await this.memberRepository.findRole(orgId, userId, tx)
      if (callerRole === null) {
        throw this.organizationNotFound()
      }
      if (callerRole !== 'owner') {
        throw new BusinessException(ErrorCode.Forbidden)
      }
      const targetRole = await this.memberRepository.findRole(orgId, input.userId, tx)
      if (!targetRole) {
        throw this.memberNotFound()
      }
      if (input.userId === userId) {
        return {
          dto: toOrganizationDto({ ...organization, role: 'owner' }),
          outboxIds: [],
        }
      }
      await this.memberRepository.transferOwnership(orgId, userId, input.userId, tx)
      const outboxId = await this.ownershipNotifier.stageOrganizationOwnershipTransferred(
        tx,
        input.userId,
        orgId,
        organization.name,
        userId,
      )
      return {
        dto: toOrganizationDto({ ...organization, role: 'member' }),
        outboxIds: [outboxId],
      }
    })
    // 事务提交后即时发布，失败由 outbox-relay 补偿
    await this.ownershipNotifier.publish(result.outboxIds)
    return result.dto
  }

  async createInvitation(userId: string, orgId: string): Promise<OrganizationInvitationDto> {
    await this.requireOwner(orgId, userId)
    const now = new Date()
    const token = randomBytes(ORGANIZATION_INVITATION_TOKEN_BYTES).toString('base64url')
    const expiresAt = new Date(now.getTime() + ORGANIZATION_INVITATION_TTL_MS)
    const row = await this.invitationRepository.create({
      orgId,
      inviterId: userId,
      token,
      expiresAt,
    })
    return toOrganizationInvitationDto({ ...row, inviterName: null }, now)
  }

  async listInvitations(userId: string, orgId: string): Promise<OrganizationInvitationDto[]> {
    await this.requireOwner(orgId, userId)
    const now = new Date()
    const rows = await this.invitationRepository.listPendingByOrg(orgId, now)
    return rows.map((row) => toOrganizationInvitationDto(row, now))
  }

  async revokeInvitation(userId: string, invitationId: string): Promise<void> {
    const invitation = await this.invitationRepository.findById(invitationId)
    if (!invitation) {
      throw this.invitationInvalid()
    }
    await this.requireOwner(invitation.orgId, userId)
    const revoked = await this.invitationRepository.markRevoked(invitationId)
    if (!revoked) {
      throw this.invitationInvalid()
    }
  }

  async previewInvitation(token: string): Promise<OrganizationInvitationPreviewDto> {
    const row = await this.invitationRepository.findByToken(token)
    if (!row) {
      throw this.invitationInvalid()
    }
    return {
      organizationId: row.orgId,
      organizationName: row.organizationName,
      inviterName: row.inviterName,
      status: resolveInvitationStatus(row),
      expiresAt: row.expiresAt.toISOString(),
    }
  }

  async acceptInvitation(userId: string, token: string): Promise<OrganizationDto> {
    const result = await this.transactions.run(async (tx) => {
      const row = await this.invitationRepository.findRowForUpdateByToken(token, tx)
      if (!row) {
        throw this.invitationInvalid()
      }
      const now = new Date()
      const status = resolveInvitationStatus(row, now)

      if (status === 'accepted' && row.acceptedByUserId === userId) {
        const organization = await this.repository.findForUser(row.orgId, userId, tx)
        if (!organization) {
          throw this.invitationInvalid()
        }
        return { dto: toOrganizationDto(organization), outboxIds: [] }
      }
      if (status !== 'pending') {
        throw this.invitationInvalid()
      }

      const existingRole = await this.memberRepository.findRole(row.orgId, userId, tx)
      if (!existingRole) {
        // 并发加入时 onConflictDoNothing 返回 null，同样视为成功
        await this.memberRepository.addMember(row.orgId, userId, tx)
      }
      const accepted = await this.invitationRepository.markAccepted(row.id, userId, now, tx)
      if (!accepted) {
        // 不可达：findRowForUpdateByToken 的行锁保证检查到 markAccepted 之间无人能改此行，
        // 过期判断也基于同一个 now。此分支为防御性兜底，防止未来锁策略变更导致静默脏写。
        throw this.invitationInvalid()
      }
      const organization = await this.repository.findForUser(row.orgId, userId, tx)
      if (!organization) {
        throw this.invitationInvalid()
      }
      const ownerUserId = await this.memberRepository.findOwnerUserId(row.orgId, tx)
      const outboxIds: string[] = []
      if (ownerUserId !== null && ownerUserId !== userId) {
        outboxIds.push(
          await this.ownershipNotifier.stageOrganizationMemberJoined(
            tx,
            ownerUserId,
            row.orgId,
            organization.name,
            userId,
          ),
        )
      }
      return {
        dto: toOrganizationDto({ ...organization, role: existingRole ?? 'member' }),
        outboxIds,
      }
    })
    // 事务提交后即时发布，失败由 outbox-relay 补偿
    await this.ownershipNotifier.publish(result.outboxIds)
    return result.dto
  }
}
