import { Inject, Injectable, Logger } from '@nestjs/common'
import {
  AI_RETRIEVAL_MAX_DISTANCE,
  AI_RETRIEVAL_TOP_K,
  type AiKnowledgeDocumentDto,
  ErrorCode,
  MessageKey,
  type Paginated,
  type PaginationQuery,
  paginate,
} from '@repo/shared'
import { BusinessException } from '../../../common/exceptions/business.exception.js'
import { DatabaseTransactionService } from '../../database/database-transaction.service.js'
import { AiModelService } from '../ai-model.service.js'
import type { KnowledgeContextChunk, KnowledgeRewriteMessage } from '../ai-prompt.js'
import type { AiKnowledgeDocumentRow } from './knowledge.repository.js'
import { KnowledgeRepository } from './knowledge.repository.js'
import { extractKnowledgeText } from './knowledge-file.js'
import { KnowledgeIngestionService } from './knowledge-ingestion.service.js'
import { KnowledgeQueryRewriter } from './knowledge-query-rewriter.js'
import type { KnowledgeEnqueuer } from './queue/knowledge-enqueuer.js'
import { KNOWLEDGE_ENQUEUER } from './queue/knowledge-enqueuer.js'

export interface KnowledgeRetrievalInput {
  message: string
  history: readonly KnowledgeRewriteMessage[]
}

export interface KnowledgeRetrievalResult {
  chunks: KnowledgeContextChunk[]
  hasKnowledgeBase: boolean
}

export interface KnowledgeUploadInput {
  createdBy: string
  fileName: string
  title?: string
  bytes: Uint8Array
}

function toDocumentDto(row: AiKnowledgeDocumentRow): AiKnowledgeDocumentDto {
  return {
    id: row.id,
    title: row.title,
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    status: row.status,
    errorMessage: row.errorMessage,
    chunkCount: row.chunkCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

function embeddingUnavailable(): BusinessException {
  return new BusinessException(ErrorCode.AiEmbeddingUnavailable, MessageKey.AiEmbeddingUnavailable)
}

function documentNotFound(): BusinessException {
  return new BusinessException(ErrorCode.NotFound, MessageKey.AiDocumentNotFound)
}

@Injectable()
export class KnowledgeService {
  private readonly logger = new Logger(KnowledgeService.name)

  constructor(
    private readonly repository: KnowledgeRepository,
    private readonly ingestion: KnowledgeIngestionService,
    private readonly model: AiModelService,
    private readonly rewriter: KnowledgeQueryRewriter,
    private readonly transactions: DatabaseTransactionService,
    @Inject(KNOWLEDGE_ENQUEUER) private readonly enqueuer: KnowledgeEnqueuer,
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

  async uploadDocument(input: KnowledgeUploadInput): Promise<AiKnowledgeDocumentDto> {
    if (!this.model.isEmbeddingAvailable()) {
      throw embeddingUnavailable()
    }

    const extracted = await extractKnowledgeText({
      fileName: input.fileName,
      bytes: input.bytes,
    })
    const title = input.title?.trim() || input.fileName.trim()
    const created = await this.repository.createDocument({
      title,
      fileName: input.fileName,
      mimeType: extracted.mimeType,
      sizeBytes: extracted.sizeBytes,
      sourceText: extracted.text,
      createdBy: input.createdBy,
    })
    return this.triggerIndex(created.id)
  }

  async listDocuments(query: PaginationQuery): Promise<Paginated<AiKnowledgeDocumentDto>> {
    const { items, total } = await this.repository.listDocuments(query)
    return paginate(items.map(toDocumentDto), total, query)
  }

  async reindexDocument(id: string): Promise<AiKnowledgeDocumentDto> {
    if (!this.model.isEmbeddingAvailable()) {
      throw embeddingUnavailable()
    }

    const document = await this.repository.findDocumentById(id)
    if (!document) {
      throw documentNotFound()
    }

    // 重置 pending 与清空旧分块放在同一事务内，避免重新索引前留下半截数据
    await this.transactions.run(async (tx) => {
      await this.repository.deleteChunks(id, tx)
      await this.repository.updateDocument(
        id,
        { status: 'pending', errorMessage: null, chunkCount: 0 },
        tx,
      )
    })
    return this.triggerIndex(id)
  }

  async deleteDocument(id: string): Promise<null> {
    const deleted = await this.repository.deleteDocument(id)
    if (!deleted) {
      throw documentNotFound()
    }
    return null
  }

  private async triggerIndex(documentId: string): Promise<AiKnowledgeDocumentDto> {
    const queued = await this.enqueuer.enqueueIndex(documentId)
    if (!queued) {
      // 未配置 Redis 或入队失败时退回请求内同步索引；失败状态已由 ingestion 落库
      try {
        await this.ingestion.indexDocument(documentId)
      } catch {
        this.logger.warn({ documentId }, '知识文档同步索引失败，已记录失败状态')
      }
    }

    const latest = await this.repository.findDocumentById(documentId)
    if (!latest) {
      throw new Error('知识文档索引后未找到记录')
    }
    return toDocumentDto(latest)
  }
}
