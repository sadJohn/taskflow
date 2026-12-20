import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common'
import { type UpdateProfileInput, type UserProfileDto, updateProfileSchema } from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js'
import type { SessionUser } from '../auth/auth.service.js'
import { MeService } from './me.service.js'

@Controller('me')
@UseGuards(AuthGuard)
export class MeController {
  constructor(private readonly meService: MeService) {}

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
}
