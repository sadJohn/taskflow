import { Controller, Get, UseGuards } from '@nestjs/common'
import { parsePresenceUserIds, type UserBatchDto, usersBatchQuerySchema } from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { ZodQuery } from '../../common/decorators/zod-param.decorator.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import type { SessionUser } from '../auth/auth.service.js'
import { MeService } from './me.service.js'

@Controller('users')
@UseGuards(AuthGuard)
export class UsersController {
  constructor(private readonly meService: MeService) {}

  @Get('batch')
  async getBatch(
    @CurrentUser() user: SessionUser,
    @ZodQuery(usersBatchQuerySchema) query: { userIds: string },
  ): Promise<UserBatchDto> {
    return {
      users: await this.meService.listUserSummaries(user.id, parsePresenceUserIds(query.userIds)),
    }
  }
}
