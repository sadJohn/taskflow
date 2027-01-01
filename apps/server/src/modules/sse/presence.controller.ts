import { Controller, Get, UseGuards } from '@nestjs/common'
import { type PresenceDto, parsePresenceUserIds, presenceQuerySchema } from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { ZodQuery } from '../../common/decorators/zod-param.decorator.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import type { SessionUser } from '../auth/auth.service.js'
import { PresenceService } from './presence.service.js'

@Controller('presence')
@UseGuards(AuthGuard)
export class PresenceController {
  constructor(private readonly presence: PresenceService) {}

  @Get()
  async list(
    @CurrentUser() _user: SessionUser,
    @ZodQuery(presenceQuerySchema) query: { userIds: string },
  ): Promise<PresenceDto> {
    return { onlineUserIds: await this.presence.listOnline(parsePresenceUserIds(query.userIds)) }
  }
}
