import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConfigService } from '../../../src/config/config.service.js'

const { createGoogleMock, chatModelMock, embeddingModelMock, embedManyMock } = vi.hoisted(() => {
  const chatModelMock = { modelId: 'gemini-3.6-flash' }
  const embeddingModelMock = { modelId: 'gemini-embedding-2' }
  const embedManyMock = vi.fn()
  const createGoogleMock = vi.fn(() =>
    Object.assign((_modelId: string) => chatModelMock, {
      textEmbeddingModel: (_modelId: string) => embeddingModelMock,
      embedding: (_modelId: string) => embeddingModelMock,
    }),
  )
  return { createGoogleMock, chatModelMock, embeddingModelMock, embedManyMock }
})

vi.mock('@ai-sdk/google', () => ({ createGoogleGenerativeAI: createGoogleMock }))
vi.mock('ai', () => ({ embedMany: embedManyMock }))

import { AiModelService } from '../../../src/modules/ai/ai-model.service.js'

function createService(key: string | undefined, httpsProxy?: string): AiModelService {
  const config = {
    get: (name: string) => {
      if (name === 'GOOGLE_GENERATIVE_AI_API_KEY') return key
      if (name === 'HTTPS_PROXY') return httpsProxy
      if (name === 'AI_MODEL') return 'gemini-3.6-flash'
      if (name === 'AI_EMBEDDING_MODEL') return 'gemini-embedding-2'
      return undefined
    },
  } as unknown as ConfigService
  return new AiModelService(config)
}

describe('AiModelService', () => {
  beforeEach(() => {
    createGoogleMock.mockClear()
    embedManyMock.mockReset()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('未配置 API Key 时不可用并抛出 503 业务错误', () => {
    const service = createService(undefined)
    expect(service.isChatAvailable()).toBe(false)
    expect(service.isEmbeddingAvailable()).toBe(false)
    expect(() => service.requireChatModel()).toThrowError(
      expect.objectContaining({ code: 'AI_UNAVAILABLE', messageKey: 'ai.error.unavailable' }),
    )
    expect(() => service.requireEmbeddingModel()).toThrowError(
      expect.objectContaining({
        code: 'AI_EMBEDDING_UNAVAILABLE',
        messageKey: 'ai.error.embedding_unavailable',
      }),
    )
    expect(createGoogleMock).not.toHaveBeenCalled()
  })

  it('配置 API Key 后按配置返回对话与嵌入模型', () => {
    const service = createService('test-key')
    expect(service.isChatAvailable()).toBe(true)
    expect(service.requireChatModel()).toBe(chatModelMock)
    expect(service.requireEmbeddingModel()).toBe(embeddingModelMock)
    expect(createGoogleMock).toHaveBeenCalledWith({ apiKey: 'test-key' })
  })

  it('配置 HTTPS_PROXY 时为 Google 模型注入代理 fetch', () => {
    const service = createService('test-key', 'http://127.0.0.1:7890')
    expect(service.isChatAvailable()).toBe(true)
    service.requireChatModel()
    expect(createGoogleMock).toHaveBeenCalledWith(
      expect.objectContaining({ apiKey: 'test-key', fetch: expect.any(Function) }),
    )
  })

  it('embedDocuments 携带文档任务类型与 1536 维输出选项', async () => {
    const service = createService('test-key')
    const vector = Array.from({ length: 1536 }, () => 0.1)
    embedManyMock.mockResolvedValue({ embeddings: [vector] })
    await expect(service.embedDocuments(['hello'])).resolves.toEqual([vector])
    expect(embedManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        values: ['hello'],
        providerOptions: { google: { taskType: 'RETRIEVAL_DOCUMENT', outputDimensionality: 1536 } },
      }),
    )
  })

  it('embedQuery 使用查询任务类型并返回单条向量', async () => {
    const service = createService('test-key')
    const vector = Array.from({ length: 1536 }, () => 0.3)
    embedManyMock.mockResolvedValue({ embeddings: [vector] })
    await expect(service.embedQuery('如何创建项目')).resolves.toEqual(vector)
    expect(embedManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        values: ['如何创建项目'],
        providerOptions: { google: { taskType: 'RETRIEVAL_QUERY', outputDimensionality: 1536 } },
      }),
    )
  })

  it('返回向量维度不是 1536 时抛出普通 Error', async () => {
    const service = createService('test-key')
    embedManyMock.mockResolvedValue({ embeddings: [[0.1, 0.2]] })
    await expect(service.embedDocuments(['hello'])).rejects.toThrow('向量维度')
  })
})
