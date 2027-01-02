import { Injectable } from '@nestjs/common'
import type { DbExecutor } from '@repo/db'
import {
  type CreateOrganizationInput,
  ErrorCode,
  ORGANIZATION_MAX_OWNED_PER_USER,
  type OrganizationDto,
  type OrganizationMemberDto,
  type OrganizationRole,
  type TransferOwnershipInput,
  type UpdateOrganizationInput,
} from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { CacheHelperService } from '../cache/cache-helper.service.js'
import { DatabaseTransactionService } from '../database/database-transaction.service.js'
import { StorageService } from '../storage/storage.service.js'
import type {
  OrganizationRow,
  OrganizationWithRoleRow,
  UpdateOrganizationRecord,
} from './organization.repository.js'
import { OrganizationRepository } from './organization.repository.js'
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
  ) {}

  private organizationNotFound(): BusinessException {
    return new BusinessException(ErrorCode.OrganizationNotFound)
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
    await this.requireOwner(orgId, userId)
    if (targetUserId === userId) {
      throw new BusinessException(ErrorCode.OrganizationOwnerCannotLeave)
    }
    const targetRole = await this.memberRepository.findRole(orgId, targetUserId)
    if (!targetRole) {
      throw new BusinessException(ErrorCode.OrganizationMemberNotFound)
    }
    if (targetRole === 'owner') {
      throw new BusinessException(ErrorCode.OrganizationOwnerCannotLeave)
    }
    const ownedProjects = await this.memberRepository.countOwnedProjects(orgId, targetUserId)
    if (ownedProjects > 0) {
      throw new BusinessException(ErrorCode.OrganizationMemberOwnsProjects)
    }
    const affectedUserIds = await this.transactions.run((tx) =>
      this.memberRepository.removeMemberWithProjectCleanup(orgId, targetUserId, tx),
    )
    await this.cacheHelper.invalidateUsers(affectedUserIds)
  }

  async leave(userId: string, orgId: string): Promise<void> {
    const role = await this.memberRepository.findRole(orgId, userId)
    if (!role) {
      throw this.organizationNotFound()
    }
    if (role === 'owner') {
      throw new BusinessException(ErrorCode.OrganizationOwnerCannotLeave)
    }
    const ownedProjects = await this.memberRepository.countOwnedProjects(orgId, userId)
    if (ownedProjects > 0) {
      throw new BusinessException(ErrorCode.OrganizationMemberOwnsProjects)
    }
    const affectedUserIds = await this.transactions.run((tx) =>
      this.memberRepository.removeMemberWithProjectCleanup(orgId, userId, tx),
    )
    await this.cacheHelper.invalidateUsers(affectedUserIds)
  }

  async transferOwnership(
    userId: string,
    orgId: string,
    input: TransferOwnershipInput,
  ): Promise<OrganizationDto> {
    const organization = await this.requireOwner(orgId, userId)
    const targetRole = await this.memberRepository.findRole(orgId, input.userId)
    if (!targetRole) {
      throw new BusinessException(ErrorCode.OrganizationMemberNotFound)
    }
    if (input.userId === userId) {
      return this.get(userId, orgId)
    }
    await this.transactions.run((tx) =>
      this.memberRepository.transferOwnership(orgId, userId, input.userId, tx),
    )
    return toOrganizationDto({ ...organization, role: 'member' })
  }
}
