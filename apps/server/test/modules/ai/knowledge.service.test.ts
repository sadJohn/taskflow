import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiModelService } from '../../../src/modules/ai/ai-model.service.js'
import type { KnowledgeRepository } from '../../../src/modules/ai/knowledge/knowledge.repository.js'
import { KnowledgeService } from '../../../src/modules/ai/knowledge/knowledge.service.js'
import type { KnowledgeIngestionService } from '../../../src/modules/ai/knowledge/knowledge-ingestion.service.js'
import type { KnowledgeQueryRewriter } from '../../../src/modules/ai/knowledge/knowledge-query-rewriter.js'
import type { KnowledgeEnqueuer } from '../../../src/modules/ai/knowledge/queue/knowledge-enqueuer.js'
import type { DatabaseTransactionService } from '../../../src/modules/database/database-transaction.service.js'

const repositoryMock = {
  searchReadyChunks: vi.fn(),
  createDocument: vi.fn(),
  findDocumentById: vi.fn(),
  updateDocument: vi.fn(),
  deleteChunks: vi.fn(),
  deleteDocument: vi.fn(),
  listDocuments: vi.fn(),
}
const ingestionMock = { indexDocument: vi.fn() }
const transactionsMock = {
  run: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb({ tx: true })),
}
const enqueuerMock = { enqueueIndex: vi.fn() }
const modelMock = { isEmbeddingAvailable: vi.fn(), embedQuery: vi.fn() }
const rewriterMock = { rewrite: vi.fn() }

function createService(): KnowledgeService {
  return new KnowledgeService(
    repositoryMock as unknown as KnowledgeRepository,
    ingestionMock as unknown as KnowledgeIngestionService,
    modelMock as unknown as AiModelService,
    rewriterMock as unknown as KnowledgeQueryRewriter,
    transactionsMock as unknown as DatabaseTransactionService,
    enqueuerMock as unknown as KnowledgeEnqueuer,
  )
}

const docRow = {
  id: 'd1',
  title: '手册',
  fileName: 'manual.md',
  mimeType: 'text/markdown',
  sizeBytes: 12,
  sourceText: '# 标题',
  status: 'pending' as const,
  errorMessage: null,
  chunkCount: 0,
  createdBy: 'admin-1',
  createdAt: new Date('2026-12-28T00:00:00.000Z'),
  updatedAt: new Date('2026-12-28T00:00:00.000Z'),
}

beforeEach(() => vi.clearAllMocks())

describe('KnowledgeService.retrieveContext', () => {
  it('未配置 Embedding 模型时跳过检索并返回 hasKnowledgeBase:false', async () => {
    modelMock.isEmbeddingAvailable.mockReturnValue(false)
    await expect(createService().retrieveContext({ message: 'hi', history: [] })).resolves.toEqual({
      chunks: [],
      hasKnowledgeBase: false,
    })
    expect(rewriterMock.rewrite).not.toHaveBeenCalled()
    expect(modelMock.embedQuery).not.toHaveBeenCalled()
  })

  it('使用改写后的查询生成向量并按 Top5 / 距离 0.75 检索', async () => {
    modelMock.isEmbeddingAvailable.mockReturnValue(true)
    rewriterMock.rewrite.mockResolvedValue('如何给项目添加成员？')
    modelMock.embedQuery.mockResolvedValue([0.1])
    repositoryMock.searchReadyChunks.mockResolvedValue([
      { title: '手册', content: '添加成员步骤', score: 0.9 },
    ])
    const history = [{ role: 'user' as const, content: '怎么创建项目？' }]
    await expect(
      createService().retrieveContext({ message: '那怎么给它加成员呢？', history }),
    ).resolves.toEqual({
      chunks: [{ title: '手册', content: '添加成员步骤', score: 0.9 }],
      hasKnowledgeBase: true,
    })
    expect(rewriterMock.rewrite).toHaveBeenCalledWith({
      message: '那怎么给它加成员呢？',
      history,
    })
    expect(modelMock.embedQuery).toHaveBeenCalledWith('如何给项目添加成员？')
    expect(repositoryMock.searchReadyChunks).toHaveBeenCalledWith([0.1], {
      limit: 5,
      maxDistance: 0.75,
    })
  })

  it('检索过程抛错时降级为空上下文且不抛出', async () => {
    modelMock.isEmbeddingAvailable.mockReturnValue(true)
    rewriterMock.rewrite.mockResolvedValue('查询')
    modelMock.embedQuery.mockRejectedValue(new Error('embedding down'))
    await expect(createService().retrieveContext({ message: 'hi', history: [] })).resolves.toEqual({
      chunks: [],
      hasKnowledgeBase: true,
    })
  })
})

describe('KnowledgeService 文档管理', () => {
  it('未配置 Embedding 模型时上传抛出 AI_EMBEDDING_UNAVAILABLE 且不落库', async () => {
    modelMock.isEmbeddingAvailable.mockReturnValue(false)
    const service = createService()
    await expect(
      service.uploadDocument({
        createdBy: 'admin-1',
        fileName: 'a.md',
        bytes: new TextEncoder().encode('# hi'),
      }),
    ).rejects.toMatchObject({ code: 'AI_EMBEDDING_UNAVAILABLE' })
    expect(repositoryMock.createDocument).not.toHaveBeenCalled()
  })

  it('上传写 pending 文档并入队；入队成功不阻塞请求', async () => {
    modelMock.isEmbeddingAvailable.mockReturnValue(true)
    repositoryMock.createDocument.mockResolvedValue(docRow)
    repositoryMock.findDocumentById.mockResolvedValue(docRow)
    enqueuerMock.enqueueIndex.mockResolvedValue(true)
    const service = createService()
    const dto = await service.uploadDocument({
      createdBy: 'admin-1',
      fileName: 'manual.md',
      title: '手册',
      bytes: new TextEncoder().encode('# 标题'),
    })
    expect(repositoryMock.createDocument).toHaveBeenCalledWith({
      title: '手册',
      fileName: 'manual.md',
      mimeType: 'text/markdown',
      sizeBytes: 8,
      sourceText: '# 标题',
      createdBy: 'admin-1',
    })
    expect(enqueuerMock.enqueueIndex).toHaveBeenCalledWith('d1')
    expect(ingestionMock.indexDocument).not.toHaveBeenCalled()
    expect(dto).not.toHaveProperty('sourceText')
    expect(dto.status).toBe('pending')
  })

  it('未配置 Redis（入队返回 false）时请求内同步索引并返回最新状态', async () => {
    modelMock.isEmbeddingAvailable.mockReturnValue(true)
    repositoryMock.createDocument.mockResolvedValue(docRow)
    enqueuerMock.enqueueIndex.mockResolvedValue(false)
    ingestionMock.indexDocument.mockResolvedValue(undefined)
    repositoryMock.findDocumentById.mockResolvedValue({ ...docRow, status: 'ready', chunkCount: 1 })
    const dto = await createService().uploadDocument({
      createdBy: 'admin-1',
      fileName: 'manual.md',
      bytes: new TextEncoder().encode('# 标题'),
    })
    expect(ingestionMock.indexDocument).toHaveBeenCalledWith('d1')
    expect(dto.status).toBe('ready')
  })

  it('同步索引失败不向上抛错，返回 failed 状态', async () => {
    modelMock.isEmbeddingAvailable.mockReturnValue(true)
    repositoryMock.createDocument.mockResolvedValue(docRow)
    enqueuerMock.enqueueIndex.mockResolvedValue(false)
    ingestionMock.indexDocument.mockRejectedValue(new Error('Vector 生成失败'))
    repositoryMock.findDocumentById.mockResolvedValue({
      ...docRow,
      status: 'failed',
      errorMessage: '向量索引生成失败',
    })
    const dto = await createService().uploadDocument({
      createdBy: 'admin-1',
      fileName: 'manual.md',
      bytes: new TextEncoder().encode('# 标题'),
    })
    expect(dto.status).toBe('failed')
    expect(dto.errorMessage).toBe('向量索引生成失败')
  })

  it('重新索引清空旧分块、重置 pending 并重新入队', async () => {
    modelMock.isEmbeddingAvailable.mockReturnValue(true)
    repositoryMock.findDocumentById.mockResolvedValue(docRow)
    enqueuerMock.enqueueIndex.mockResolvedValue(true)
    const service = createService()
    await service.reindexDocument('d1')
    expect(transactionsMock.run).toHaveBeenCalled()
    expect(repositoryMock.deleteChunks).toHaveBeenCalledWith('d1', { tx: true })
    expect(repositoryMock.updateDocument).toHaveBeenCalledWith(
      'd1',
      { status: 'pending', errorMessage: null, chunkCount: 0 },
      { tx: true },
    )
    expect(enqueuerMock.enqueueIndex).toHaveBeenCalledWith('d1')
  })

  it('删除不存在的文档返回 404', async () => {
    repositoryMock.deleteDocument.mockResolvedValue(false)
    await expect(createService().deleteDocument('missing')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      messageKey: 'ai.error.document_not_found',
    })
  })
})
