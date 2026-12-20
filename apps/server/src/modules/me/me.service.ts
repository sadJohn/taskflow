import { HttpStatus, Injectable } from '@nestjs/common'
import { ErrorCode, MessageKey, type UpdateProfileInput, type UserProfileDto } from '@repo/shared'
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
      throw new BusinessException(
        ErrorCode.Unauthorized,
        MessageKey.Unauthorized,
        undefined,
        HttpStatus.UNAUTHORIZED,
      )
    }
    return this.toProfileDto(row)
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<UserProfileDto> {
    const updated = await this.repository.updateName(userId, input.name)
    if (!updated) {
      throw new BusinessException(
        ErrorCode.Unauthorized,
        MessageKey.Unauthorized,
        undefined,
        HttpStatus.UNAUTHORIZED,
      )
    }
    return this.getProfile(userId)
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
