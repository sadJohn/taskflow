import { Controller, Delete, Get, Param, UseGuards } from '@nestjs/common'
import {
  type AiConversationDto,
  type AiMessageListDto,
  type Paginated,
  type PaginationQuery,
  paginationQuerySchema,
} from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { ZodQuery } from '../../common/decorators/zod-param.decorator.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import type { SessionUser } from '../auth/auth.service.js'
import { AiService } from './ai.service.js'

@Controller('ai')
@UseGuards(AuthGuard)
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get('conversations')
  async listConversations(
    @CurrentUser() user: SessionUser,
    @ZodQuery(paginationQuerySchema) query: PaginationQuery,
  ): Promise<Paginated<AiConversationDto>> {
    return this.ai.listConversations(user.id, query)
  }

  @Get('conversations/:id/messages')
  async listMessages(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
  ): Promise<AiMessageListDto> {
    return this.ai.listMessages(user.id, id)
  }

  @Delete('conversations/:id')
  async deleteConversation(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
  ): Promise<null> {
    return this.ai.deleteConversation(user.id, id)
  }
}
