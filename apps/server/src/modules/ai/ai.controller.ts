import { Controller, Delete, Get, Param, Post, Res, UseGuards } from '@nestjs/common'
import type { NodeResponse } from '@nestjs/platform-node'
import {
  type AiChatRequest,
  type AiConversationDto,
  type AiMessageListDto,
  aiChatRequestSchema,
  type Paginated,
  type PaginationQuery,
  paginationQuerySchema,
} from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { ZodBody, ZodQuery } from '../../common/decorators/zod-param.decorator.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import type { SessionUser } from '../auth/auth.service.js'
import { AiService } from './ai.service.js'
import { createRequestAbortController, pipeUiMessageStream } from './ai-stream.js'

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

  @Post('chat')
  async chat(
    @CurrentUser() user: SessionUser,
    @ZodBody(aiChatRequestSchema) body: AiChatRequest,
    @Res() response: NodeResponse,
  ): Promise<void> {
    const abort = createRequestAbortController(response)
    const { response: streamResponse } = await this.ai.startChat(user.id, body, {
      signal: abort.signal,
    })
    await pipeUiMessageStream(streamResponse, response)
  }
}
