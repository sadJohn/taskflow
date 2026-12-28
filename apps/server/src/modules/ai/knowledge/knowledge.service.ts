import { Injectable, Logger } from '@nestjs/common'
import { AI_RETRIEVAL_MAX_DISTANCE, AI_RETRIEVAL_TOP_K } from '@repo/shared'
import type { AiModelService } from '../ai-model.service.js'
import type { KnowledgeContextChunk, KnowledgeRewriteMessage } from '../ai-prompt.js'
import type { KnowledgeRepository } from './knowledge.repository.js'
import type { KnowledgeQueryRewriter } from './knowledge-query-rewriter.js'

export interface KnowledgeRetrievalInput {
  message: string
  history: readonly KnowledgeRewriteMessage[]
}

export interface KnowledgeRetrievalResult {
  chunks: KnowledgeContextChunk[]
  hasKnowledgeBase: boolean
}

@Injectable()
export class KnowledgeService {
  private readonly logger = new Logger(KnowledgeService.name)

  constructor(
    private readonly repository: KnowledgeRepository,
    private readonly model: AiModelService,
    private readonly rewriter: KnowledgeQueryRewriter,
  ) {}

  async retrieveContext(input: KnowledgeRetrievalInput): Promise<KnowledgeRetrievalResult> {
    if (!this.model.isEmbeddingAvailable()) {
      return { chunks: [], hasKnowledgeBase: false }
    }

    try {
      const query = await this.rewriter.rewrite({ message: input.message, history: input.history })
      const vector = await this.model.embedQuery(query)
      const chunks = await this.repository.searchReadyChunks(vector, {
        limit: AI_RETRIEVAL_TOP_K,
        maxDistance: AI_RETRIEVAL_MAX_DISTANCE,
      })
      return { chunks, hasKnowledgeBase: true }
    } catch (error) {
      this.logger.warn({ err: error }, '知识库检索失败，跳过知识库上下文')
      return { chunks: [], hasKnowledgeBase: true }
    }
  }
}
