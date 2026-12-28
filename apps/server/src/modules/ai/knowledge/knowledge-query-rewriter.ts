import { Injectable, Logger } from '@nestjs/common'
import {
  AI_REWRITE_MAX_OUTPUT_TOKENS,
  AI_REWRITE_MESSAGE_MAX_CHARS,
  AI_REWRITE_RECENT_MESSAGES,
  AI_REWRITE_TIMEOUT_MS,
} from '@repo/shared'
import { generateText } from 'ai'
import type { AiModelService } from '../ai-model.service.js'
import {
  buildQueryRewritePrompt,
  buildQueryRewriteSystemPrompt,
  type KnowledgeRewriteMessage,
} from '../ai-prompt.js'

@Injectable()
export class KnowledgeQueryRewriter {
  private readonly logger = new Logger(KnowledgeQueryRewriter.name)

  constructor(private readonly model: AiModelService) {}

  async rewrite(input: {
    message: string
    history: readonly KnowledgeRewriteMessage[]
  }): Promise<string> {
    if (input.history.length === 0) return input.message

    const history = input.history
      .slice(-AI_REWRITE_RECENT_MESSAGES)
      .map(({ role, content }) => ({
        role,
        content: content.slice(0, AI_REWRITE_MESSAGE_MAX_CHARS),
      }))

    try {
      const result = await generateText({
        model: this.model.requireChatModel(),
        system: buildQueryRewriteSystemPrompt(),
        prompt: buildQueryRewritePrompt({ history, message: input.message }),
        maxOutputTokens: AI_REWRITE_MAX_OUTPUT_TOKENS,
        abortSignal: AbortSignal.timeout(AI_REWRITE_TIMEOUT_MS),
      })
      return result.text.trim() || input.message
    } catch (error) {
      this.logger.warn({ err: error, message: input.message }, '知识库查询改写失败，使用原始提问')
      return input.message
    }
  }
}
