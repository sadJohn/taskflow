import { Injectable, Logger } from '@nestjs/common'
import {
  type AvatarUploadRequest,
  type AvatarUploadUrlDto,
  type ConfirmAvatarUploadInput,
  type DeleteAccountInput,
  ErrorCode,
  MessageKey,
  type UpdateProfileInput,
  type UserProfileDto,
  type UserSummary,
} from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { isAdminEmail } from '../../config/admin-emails.js'
import { ConfigService } from '../../config/config.service.js'
import { TaskCacheService } from '../cache/task-cache.service.js'
import { DatabaseTransactionService } from '../database/database-transaction.service.js'
import { StorageService } from '../storage/storage.service.js'
import type { MeProfileRow, MeUserRow } from './me.repository.js'
import { MeRepository } from './me.repository.js'

@Injectable()
export class MeService {
  private readonly logger = new Logger(MeService.name)

  constructor(
    private readonly repository: MeRepository,
    private readonly storage: StorageService,
    private readonly taskCache: TaskCacheService,
    private readonly config: ConfigService,
    private readonly transactions: DatabaseTransactionService,
  ) {}

  async getProfile(userId: string): Promise<UserProfileDto> {
    const row = await this.repository.findProfileById(userId)
    if (!row) {
      throw this.unauthorized()
    }
    return this.toProfileDto(row)
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<UserProfileDto> {
    const updated = await this.repository.updateName(userId, input.name)
    if (!updated) {
      throw this.unauthorized()
    }
    return this.getProfile(userId)
  }

  async createAvatarUploadUrl(
    userId: string,
    input: AvatarUploadRequest,
  ): Promise<AvatarUploadUrlDto> {
    return this.storage.createAvatarUploadUrl(userId, input.contentType)
  }

  async updateAvatar(userId: string, input: ConfirmAvatarUploadInput): Promise<UserProfileDto> {
    const user = await this.repository.findById(userId)
    if (!user) {
      throw this.unauthorized()
    }
    await this.storage.verifyAvatarObject(userId, input.objectKey)
    const updated = await this.repository.updateImage(userId, input.objectKey)
    if (!updated) {
      throw this.unauthorized()
    }
    if (user.image && user.image !== input.objectKey) {
      await this.storage.tryDeleteObject(user.image)
    }
    return this.getProfile(userId)
  }

  async deleteAccount(userId: string, input: DeleteAccountInput): Promise<null> {
    const user = await this.repository.findById(userId)
    if (!user) {
      throw this.unauthorized()
    }
    if (user.email.toLowerCase() !== input.confirmEmail) {
      throw new BusinessException(ErrorCode.ConfirmationMismatch)
    }
    // 组织 owner / 组织项目所有权的校验移入删除事务并在锁内复核，避免并发转让后误删唯一 owner 或组织项目
    const { deleted, coMemberIds } = await this.transactions.run(async (tx) => {
      await this.repository.lockOwnershipRowsForUser(userId, tx)
      if (await this.repository.isOrganizationOwner(userId, tx)) {
        throw new BusinessException(
          ErrorCode.OrganizationOwnerCannotLeave,
          MessageKey.OrganizationOwnerCannotLeave,
        )
      }
      if (await this.repository.ownsOrganizationProject(userId, tx)) {
        throw new BusinessException(
          ErrorCode.OrganizationMemberOwnsProjects,
          MessageKey.OrganizationMemberOwnsProjects,
        )
      }
      const coMemberIds = await this.repository.listCoMemberIds(userId, tx)
      await this.repository.deletePersonalTasks(userId, tx)
      const deleted = await this.repository.deleteById(userId, tx)
      return { deleted, coMemberIds }
    })
    if (!deleted) {
      throw this.unauthorized()
    }

    await this.storage.tryDeleteObject(user.image)
    await this.invalidateTaskCaches(coMemberIds)
    return null
  }

  /**
   * 批量用户摘要：只允许查询「请求者本人 ∪ 共同项目成员」范围内的用户，
   * 越权 id 静默丢弃（权限边界，不是优化）；顺序按传入 ids 排列。
   */
  async listUserSummaries(requesterId: string, userIds: string[]): Promise<UserSummary[]> {
    const allowedIds = new Set(await this.repository.listCoMemberIds(requesterId))
    allowedIds.add(requesterId)
    const requestedIds = userIds.filter((id) => allowedIds.has(id))
    if (requestedIds.length === 0) return []

    const rows = await this.repository.listUsersByIds(requestedIds)
    const rowById = new Map<string, MeUserRow>(rows.map((row) => [row.id, row]))
    return requestedIds.flatMap((id) => {
      const row = rowById.get(id)
      if (!row) return []
      return [{ id: row.id, name: row.name, imageUrl: this.storage.toPublicUrl(row.image) }]
    })
  }

  private async invalidateTaskCaches(userIds: string[]): Promise<void> {
    try {
      await this.taskCache.invalidateUsers(userIds)
    } catch (error) {
      this.logger.warn(
        { userIds, err: error instanceof Error ? error : new Error(String(error)) },
        '任务缓存失效失败',
      )
    }
  }

  private unauthorized(): BusinessException {
    return new BusinessException(ErrorCode.Unauthorized)
  }

  private toProfileDto(row: MeProfileRow): UserProfileDto {
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      imageUrl: this.storage.toPublicUrl(row.image),
      hasPassword: row.hasPassword,
      isAdmin: isAdminEmail(row.email, this.config.get('ADMIN_EMAILS')),
    }
  }
}
