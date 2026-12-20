import { HttpStatus, Injectable } from '@nestjs/common'
import {
  type AvatarUploadRequest,
  type AvatarUploadUrlDto,
  type ConfirmAvatarUploadInput,
  ErrorCode,
  MessageKey,
  type UpdateProfileInput,
  type UserProfileDto,
} from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { StorageService } from '../storage/storage.service.js'
import type { MeProfileRow } from './me.repository.js'
import { MeRepository } from './me.repository.js'

@Injectable()
export class MeService {
  constructor(
    private readonly repository: MeRepository,
    private readonly storage: StorageService,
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

  private unauthorized(): BusinessException {
    return new BusinessException(
      ErrorCode.Unauthorized,
      MessageKey.Unauthorized,
      undefined,
      HttpStatus.UNAUTHORIZED,
    )
  }

  private toProfileDto(row: MeProfileRow): UserProfileDto {
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      imageUrl: this.storage.toPublicUrl(row.image),
      hasPassword: row.hasPassword,
    }
  }
}
