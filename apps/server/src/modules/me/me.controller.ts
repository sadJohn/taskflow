import { Controller, Get, UseGuards } from '@nestjs/common'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import type { SessionUser } from '../auth/auth.service.js'

@Controller('me')
@UseGuards(AuthGuard)
export class MeController {
  @Get()
  async getMe(@CurrentUser() user: SessionUser) {
    return user
  }
}
