import { Injectable, Logger } from '@nestjs/common'
import { AI_EMBEDDING_DIMENSIONS, ErrorCode, MessageKey } from '@repo/shared'
import { BusinessException } from '../../../common/exceptions/business.exception.js'
import { translate } from '../../../common/i18n/translate.js'
import { DatabaseTransactionService } from '../../database/database-transaction.service.js'
import { AiModelService } from '../ai-model.service.js'
import { KnowledgeRepository } from './knowledge.repository.js'
import { splitKnowledgeText } from './knowledge-chunker.js'

const FALLBACK_ERROR_MESSAGE = '向量索引生成失败'

@Injectable()
export class KnowledgeIngestionService {
  private readonly logger = new Logger(KnowledgeIngestionService.name)

  constructor(
    private readonly repository: KnowledgeRepository,
    private readonly model: AiModelService,
    private readonly transactions: DatabaseTransactionService,
  ) {}

  async indexDocument(documentId: string): Promise<void> {
    const document = await this.repository.findDocumentById(documentId)
    if (!document) {
      this.logger.warn({ documentId }, '知识文档不存在，跳过索引')
      return
    }

    await this.repository.updateDocument(documentId, { status: 'processing', errorMessage: null })

    try {
      const chunks = await splitKnowledgeText(document.fileName, document.sourceText)
      if (chunks.length === 0) {
        throw new BusinessException(ErrorCode.AiDocumentEmptyText, MessageKey.AiDocumentEmptyText)
      }

      const embeddings = await this.model.embedDocuments(chunks.map((chunk) => chunk.content))
      if (embeddings.length !== chunks.length) {
        throw new Error('向量数量不一致')
      }
      if (embeddings.some((vector) => vector.length !== AI_EMBEDDING_DIMENSIONS)) {
        throw new Error('向量维度不一致')
      }

      const records = chunks.map((chunk, index) => {
        const embedding = embeddings[index]
        if (!embedding) {
          throw new Error('向量数量不一致')
        }
        return {
          documentId,
          chunkIndex: chunk.index,
          content: chunk.content,
          embedding,
        }
      })

      // 替换旧分块与更新 ready 状态必须在同一事务内，避免并发重试留下重复分块或半成品状态
      await this.transactions.run(async (tx) => {
        await this.repository.deleteChunks(documentId, tx)
        await this.repository.insertChunks(records, tx)
        await this.repository.updateDocument(
          documentId,
          { status: 'ready', errorMessage: null, chunkCount: chunks.length },
          tx,
        )
      })
    } catch (error) {
      const errorMessage =
        error instanceof BusinessException
          ? translate(error.messageKey, { lang: 'zh-CN', params: error.params })
          : FALLBACK_ERROR_MESSAGE
      await this.repository.updateDocument(documentId, {
        status: 'failed',
        errorMessage,
        chunkCount: 0,
      })
      throw error
    }
  }
}
