import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { Injectable } from '@nestjs/common'
import { AI_EMBEDDING_DIMENSIONS, ErrorCode, MessageKey } from '@repo/shared'
import { type EmbeddingModel, embedMany, type LanguageModel } from 'ai'
import { ProxyAgent } from 'undici'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { ConfigService } from '../../config/config.service.js'

type GoogleProvider = ReturnType<typeof createGoogleGenerativeAI>

type EmbeddingTaskType = 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY'

/**
 * Google Gemini 对话与嵌入模型的统一入口：未配置 API Key 时保持可用性判断为不可用，
 * 并在真正需要模型时抛出 503 业务错误，避免应用启动阶段因缺少 Key 中断。
 */
@Injectable()
export class AiModelService {
  private provider: GoogleProvider | null = null

  constructor(private readonly config: ConfigService) {}

  isChatAvailable(): boolean {
    return this.getApiKey() !== undefined
  }

  isEmbeddingAvailable(): boolean {
    return this.getApiKey() !== undefined
  }

  requireChatModel(): LanguageModel {
    const provider = this.getProvider()
    if (!provider) {
      throw new BusinessException(ErrorCode.AiUnavailable, MessageKey.AiUnavailable)
    }
    return provider(this.config.get('AI_MODEL'))
  }

  requireEmbeddingModel(): EmbeddingModel {
    const provider = this.getProvider()
    if (!provider) {
      throw new BusinessException(
        ErrorCode.AiEmbeddingUnavailable,
        MessageKey.AiEmbeddingUnavailable,
      )
    }
    return provider.embedding(this.config.get('AI_EMBEDDING_MODEL'))
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    return this.embed(texts, 'RETRIEVAL_DOCUMENT')
  }

  async embedQuery(text: string): Promise<number[]> {
    const vectors = await this.embed([text], 'RETRIEVAL_QUERY')
    const [vector] = vectors
    if (!vector) {
      throw new Error('嵌入结果数量与输入不一致')
    }
    return vector
  }

  private async embed(texts: string[], taskType: EmbeddingTaskType): Promise<number[][]> {
    const model = this.requireEmbeddingModel()
    const { embeddings } = await embedMany({
      model,
      values: texts,
      providerOptions: {
        google: { taskType, outputDimensionality: AI_EMBEDDING_DIMENSIONS },
      },
    })
    if (embeddings.length !== texts.length) {
      throw new Error(`嵌入结果数量与输入不一致: 期望 ${texts.length}，实际 ${embeddings.length}`)
    }
    if (embeddings.some((vector) => vector.length !== AI_EMBEDDING_DIMENSIONS)) {
      throw new Error(`向量维度不符合预期: 期望 ${AI_EMBEDDING_DIMENSIONS}`)
    }
    return embeddings
  }

  private getApiKey(): string | undefined {
    return this.config.get('GOOGLE_GENERATIVE_AI_API_KEY')
  }

  private getProvider(): GoogleProvider | null {
    const apiKey = this.getApiKey()
    if (!apiKey) return null
    const fetch = this.createProxyFetch()
    this.provider ??= createGoogleGenerativeAI(fetch ? { apiKey, fetch } : { apiKey })
    return this.provider
  }

  private createProxyFetch(): typeof fetch | undefined {
    const proxyUrl = this.config.get('HTTPS_PROXY')
    if (!proxyUrl) return undefined
    const dispatcher = new ProxyAgent(proxyUrl)
    // Node 内置 fetch 支持 undici 的 dispatcher 扩展项，让模型请求经指定代理转发
    return (input, init) =>
      fetch(input, { ...init, dispatcher } as RequestInit & { dispatcher: ProxyAgent })
  }
}
