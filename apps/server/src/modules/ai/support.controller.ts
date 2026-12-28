import { Controller, Post, Res, UseGuards } from '@nestjs/common'
import type { NodeResponse } from '@nestjs/platform-node'
import { type AiSupportChatRequest, aiSupportChatRequestSchema } from '@repo/shared'
import { RateLimit } from '../../common/decorators/rate-limit.decorator.js'
import { ZodBody } from '../../common/decorators/zod-param.decorator.js'
import { RateLimitGuard } from '../../common/guards/rate-limit.guard.js'
import { AiService } from './ai.service.js'
import { createRequestAbortController, pipeUiMessageStream } from './ai-stream.js'

@Controller('ai/support')
export class SupportController {
  constructor(private readonly ai: AiService) {}

  @Post('chat')
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'ai-support-chat', limit: 10, windowMs: 60_000 })
  async chat(
    @ZodBody(aiSupportChatRequestSchema) body: AiSupportChatRequest,
    @Res() response: NodeResponse,
  ): Promise<void> {
    const abort = createRequestAbortController(response)
    const { response: streamResponse } = await this.ai.startSupportChat(body, {
      signal: abort.signal,
    })
    await pipeUiMessageStream(streamResponse, response)
  }
}
