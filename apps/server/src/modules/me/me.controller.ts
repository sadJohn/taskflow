import { Body, Controller, Delete, Get, Patch, Post, Put, Res, UseGuards } from '@nestjs/common'
import type { NodeResponse } from '@nestjs/platform-node'
import {
  type AvatarUploadRequest,
  type AvatarUploadUrlDto,
  avatarUploadRequestSchema,
  type ConfirmAvatarUploadInput,
  confirmAvatarUploadSchema,
  type DeleteAccountInput,
  deleteAccountSchema,
  type UpdateProfileInput,
  type UserProfileDto,
  updateProfileSchema,
} from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { RateLimit } from '../../common/decorators/rate-limit.decorator.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js'
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js'
import { ConfigService } from '../../config/config.service.js'
import type { SessionUser } from '../auth/auth.service.js'
import { buildExpiredSessionCookie } from '../auth/auth-config.js'
import { MeService } from './me.service.js'

@Controller('me')
@UseGuards(AuthGuard)
export class MeController {
  constructor(
    private readonly meService: MeService,
    private readonly config: ConfigService,
  ) {}

  @Get()
  async getProfile(@CurrentUser() user: SessionUser): Promise<UserProfileDto> {
    return this.meService.getProfile(user.id)
  }

  @Patch()
  async updateProfile(
    @CurrentUser() user: SessionUser,
    @Body(new ZodValidationPipe(updateProfileSchema)) body: UpdateProfileInput,
  ): Promise<UserProfileDto> {
    return this.meService.updateProfile(user.id, body)
  }

  @Post('avatar/upload-url')
  // Nest 先执行类级 @UseGuards(AuthGuard) 再执行方法级守卫，RateLimitGuard 可读取 request.user.id
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'me-avatar-upload-url', limit: 30, windowMs: 60_000 })
  async createAvatarUploadUrl(
    @CurrentUser() user: SessionUser,
    @Body(new ZodValidationPipe(avatarUploadRequestSchema)) body: AvatarUploadRequest,
  ): Promise<AvatarUploadUrlDto> {
    return this.meService.createAvatarUploadUrl(user.id, body)
  }

  @Put('avatar')
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'me-avatar-update', limit: 20, windowMs: 60_000 })
  async updateAvatar(
    @CurrentUser() user: SessionUser,
    @Body(new ZodValidationPipe(confirmAvatarUploadSchema)) body: ConfirmAvatarUploadInput,
  ): Promise<UserProfileDto> {
    return this.meService.updateAvatar(user.id, body)
  }

  @Delete()
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'me-delete', limit: 3, windowMs: 60_000 })
  async deleteAccount(
    @CurrentUser() user: SessionUser,
    @Body(new ZodValidationPipe(deleteAccountSchema)) body: DeleteAccountInput,
    @Res({ passthrough: true }) response: NodeResponse,
  ): Promise<null> {
    await this.meService.deleteAccount(user.id, body)
    response.setHeader('Set-Cookie', buildExpiredSessionCookie(this.config.get('BETTER_AUTH_URL')))
    return null
  }
}
