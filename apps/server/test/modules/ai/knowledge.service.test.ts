import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiModelService } from '../../../src/modules/ai/ai-model.service.js'
import type { KnowledgeRepository } from '../../../src/modules/ai/knowledge/knowledge.repository.js'
import { KnowledgeService } from '../../../src/modules/ai/knowledge/knowledge.service.js'
import type { KnowledgeQueryRewriter } from '../../../src/modules/ai/knowledge/knowledge-query-rewriter.js'

const repositoryMock = { searchReadyChunks: vi.fn() }
const modelMock = { isEmbeddingAvailable: vi.fn(), embedQuery: vi.fn() }
const rewriterMock = { rewrite: vi.fn() }

function createService(): KnowledgeService {
  return new KnowledgeService(
    repositoryMock as unknown as KnowledgeRepository,
    modelMock as unknown as AiModelService,
    rewriterMock as unknown as KnowledgeQueryRewriter,
  )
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
