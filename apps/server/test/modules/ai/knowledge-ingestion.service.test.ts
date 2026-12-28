import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiModelService } from '../../../src/modules/ai/ai-model.service.js'
import type { KnowledgeRepository } from '../../../src/modules/ai/knowledge/knowledge.repository.js'
import { KnowledgeIngestionService } from '../../../src/modules/ai/knowledge/knowledge-ingestion.service.js'
import type { DatabaseTransactionService } from '../../../src/modules/database/database-transaction.service.js'

const repositoryMock = {
  findDocumentById: vi.fn(),
  updateDocument: vi.fn(),
  deleteChunks: vi.fn(),
  insertChunks: vi.fn(),
}
const modelMock = { embedDocuments: vi.fn() }
const transactionsMock = {
  run: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback({ tx: true })),
}
const vector = Array.from({ length: 1536 }, () => 0.1)

function createService(): KnowledgeIngestionService {
  return new KnowledgeIngestionService(
    repositoryMock as unknown as KnowledgeRepository,
    modelMock as unknown as AiModelService,
    transactionsMock as unknown as DatabaseTransactionService,
  )
}

const documentRow = {
  id: 'd1',
  title: '手册',
  fileName: 'manual.md',
  mimeType: 'text/markdown',
  sizeBytes: 10,
  sourceText: '内容一。内容二。',
  status: 'pending',
  errorMessage: null,
  chunkCount: 0,
  createdBy: 'u1',
  createdAt: new Date(),
  updatedAt: new Date(),
}

beforeEach(() => vi.clearAllMocks())

describe('KnowledgeIngestionService', () => {
  it('索引成功：processing → 写分块 → ready 并更新 chunk_count', async () => {
    repositoryMock.findDocumentById.mockResolvedValue(documentRow)
    modelMock.embedDocuments.mockResolvedValue([vector])
    const service = createService()
    await service.indexDocument('d1')
    expect(repositoryMock.updateDocument).toHaveBeenNthCalledWith(1, 'd1', {
      status: 'processing',
      errorMessage: null,
    })
    expect(modelMock.embedDocuments).toHaveBeenCalledWith(['内容一。内容二。'])
    expect(transactionsMock.run).toHaveBeenCalled()
    expect(repositoryMock.deleteChunks).toHaveBeenCalledWith('d1', { tx: true })
    expect(repositoryMock.insertChunks).toHaveBeenCalledWith(
      [{ documentId: 'd1', chunkIndex: 0, content: '内容一。内容二。', embedding: vector }],
      { tx: true },
    )
    expect(repositoryMock.updateDocument).toHaveBeenLastCalledWith(
      'd1',
      { status: 'ready', errorMessage: null, chunkCount: 1 },
      { tx: true },
    )
  })

  it('文档不存在时直接返回且不更新状态', async () => {
    repositoryMock.findDocumentById.mockResolvedValue(null)
    await createService().indexDocument('missing')
    expect(repositoryMock.updateDocument).not.toHaveBeenCalled()
    expect(modelMock.embedDocuments).not.toHaveBeenCalled()
  })

  it('Embedding 失败时写入 failed 与安全摘要并重新抛出错误', async () => {
    repositoryMock.findDocumentById.mockResolvedValue(documentRow)
    modelMock.embedDocuments.mockRejectedValue(new Error('gemini 500 stack trace'))
    await expect(createService().indexDocument('d1')).rejects.toThrow('gemini 500 stack trace')
    expect(repositoryMock.updateDocument).toHaveBeenLastCalledWith('d1', {
      status: 'failed',
      errorMessage: '向量索引生成失败',
      chunkCount: 0,
    })
    expect(repositoryMock.insertChunks).not.toHaveBeenCalled()
  })

  it('向量数量或维度不一致时失败', async () => {
    repositoryMock.findDocumentById.mockResolvedValue(documentRow)
    modelMock.embedDocuments.mockResolvedValue([vector, vector])
    await expect(createService().indexDocument('d1')).rejects.toThrow('向量数量不一致')
    modelMock.embedDocuments.mockResolvedValue([[0.1, 0.2]])
    await expect(createService().indexDocument('d1')).rejects.toThrow('向量维度不一致')
  })
})
