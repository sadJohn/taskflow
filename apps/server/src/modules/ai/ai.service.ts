import { Injectable, Logger } from '@nestjs/common'
import {
  AI_CONVERSATION_HISTORY_LIMIT,
  AI_CONVERSATION_ID_HEADER,
  AI_MAX_TOOL_STEPS,
  AI_SUPPORT_HISTORY_MAX_ITEMS,
  type AiChatRequest,
  type AiConversationDto,
  type AiMessageDto,
  type AiMessageListDto,
  type AiSupportChatRequest,
  ErrorCode,
  MessageKey,
  type Paginated,
  type PaginationQuery,
  paginate,
} from '@repo/shared'
import { createUIMessageStreamResponse, stepCountIs, streamText, toUIMessageStream } from 'ai'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { ProjectService } from '../projects/project.service.js'
import { TaskService } from '../tasks/task.service.js'
import type { AiConversationRow, AiMessageRow } from './ai.repository.js'
import { AiRepository } from './ai.repository.js'
import { AiModelService } from './ai-model.service.js'
import {
  buildAssistantSystemPrompt,
  buildConversationTitle,
  buildSupportSystemPrompt,
} from './ai-prompt.js'
import { createAssistantTools } from './ai-tools.js'
import { KnowledgeService } from './knowledge/knowledge.service.js'

export interface StartChatOptions {
  signal?: AbortSignal
}

export interface StartChatResult {
  response: Response
}

function toConversationDto(row: AiConversationRow): AiConversationDto {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

function toMessageDto(row: AiMessageRow): AiMessageDto {
  return {
    id: row.id,
    conversationId: row.conversationId,
    role: row.role,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
  }
}

function conversationNotFound(): BusinessException {
  return new BusinessException(ErrorCode.NotFound, MessageKey.AiConversationNotFound)
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name)

  constructor(
    private readonly repository: AiRepository,
    private readonly model: AiModelService,
    private readonly projects: ProjectService,
    private readonly tasks: TaskService,
    private readonly knowledge: KnowledgeService,
  ) {}

  async listConversations(
    userId: string,
    query: PaginationQuery,
  ): Promise<Paginated<AiConversationDto>> {
    const { items, total } = await this.repository.listConversations(userId, query)
    return paginate(items.map(toConversationDto), total, query)
  }

  async listMessages(userId: string, conversationId: string): Promise<AiMessageListDto> {
    const conversation = await this.repository.findConversationById(conversationId, userId)
    if (!conversation) {
      throw conversationNotFound()
    }
    const messages = await this.repository.listMessages(conversationId)
    return { items: messages.map(toMessageDto) }
  }

  async deleteConversation(userId: string, conversationId: string): Promise<null> {
    const deleted = await this.repository.deleteConversation(conversationId, userId)
    if (!deleted) {
      throw conversationNotFound()
    }
    return null
  }

  async startChat(
    userId: string,
    input: AiChatRequest,
    options?: StartChatOptions,
  ): Promise<StartChatResult> {
    // AI 未配置等可失败点全部在写出任何响应头、保存任何数据之前完成
    const model = this.model.requireChatModel()

    let conversationId: string
    if (input.conversationId) {
      const conversation = await this.repository.findConversationById(input.conversationId, userId)
      if (!conversation) {
        throw conversationNotFound()
      }
      conversationId = conversation.id
    } else {
      const created = await this.repository.createConversation({
        userId,
        title: buildConversationTitle(input.message),
      })
      conversationId = created.id
    }

    await this.repository.createMessage({
      conversationId,
      role: 'user',
      content: input.message,
    })

    const recent = await this.repository.listRecentMessages(
      conversationId,
      AI_CONVERSATION_HISTORY_LIMIT,
    )
    const messages = recent.map((message) => ({ role: message.role, content: message.content }))
    const retrieval = await this.knowledge.retrieveContext({
      message: input.message,
      history: messages.slice(0, -1),
    })
    const system = buildAssistantSystemPrompt({
      timezone: input.timezone,
      knowledge: retrieval.chunks,
      hasKnowledgeBase: retrieval.hasKnowledgeBase,
    })

    // onFinish 与 onAbort 竞争写回，靠 saved 保证助手消息只落库一次
    let saved = false
    let streamedText = ''
    const persistFinalText = async (text: string): Promise<void> => {
      if (saved) return
      saved = true
      const trimmed = text.trim()
      try {
        if (trimmed.length > 0) {
          await this.repository.createMessage({
            conversationId,
            role: 'assistant',
            content: trimmed,
          })
        }
        await this.repository.touchConversation(conversationId)
      } catch (error) {
        this.logger.error(
          {
            conversationId,
            userId,
            err: error instanceof Error ? error : new Error(String(error)),
          },
          'AI 助手消息保存失败',
        )
      }
    }

    const result = streamText({
      model,
      system,
      messages,
      tools: createAssistantTools(userId, { projects: this.projects, tasks: this.tasks }),
      stopWhen: stepCountIs(AI_MAX_TOOL_STEPS),
      abortSignal: options?.signal,
      // 当前 SDK 的 onAbort 事件不携带本轮部分文本，通过 text-delta 分片自行累计
      onChunk: ({ chunk }) => {
        if (chunk.type === 'text-delta') {
          streamedText += chunk.text
        }
      },
      onFinish: async (event) => {
        await persistFinalText(event.text)
        this.logger.log({ conversationId, userId, usage: event.usage }, 'AI 对话完成')
      },
      onAbort: async () => {
        await persistFinalText(streamedText)
        this.logger.log({ conversationId, userId }, 'AI 对话被客户端中止')
      },
      onError: ({ error }) => {
        this.logger.error({ conversationId, userId, err: error }, 'AI 对话生成失败')
      },
    })

    return {
      response: createUIMessageStreamResponse({
        stream: toUIMessageStream({ stream: result.stream }),
        headers: { [AI_CONVERSATION_ID_HEADER]: conversationId },
      }),
    }
  }

  async startSupportChat(
    input: AiSupportChatRequest,
    options?: StartChatOptions,
  ): Promise<StartChatResult> {
    // AI 未配置等可失败点全部在写出任何响应头之前完成
    const model = this.model.requireChatModel()
    const history = input.history.slice(-AI_SUPPORT_HISTORY_MAX_ITEMS)
    const retrieval = await this.knowledge.retrieveContext({
      message: input.message,
      history,
    })
    const system = buildSupportSystemPrompt({
      timezone: input.timezone,
      knowledge: retrieval.chunks,
      hasKnowledgeBase: retrieval.hasKnowledgeBase,
    })
    const messages = [
      ...history.map(({ role, content }) => ({ role, content })),
      { role: 'user' as const, content: input.message },
    ]

    // 游客客服不落库、不注册任何工具，仅基于请求携带的历史与知识库上下文回答
    const result = streamText({
      model,
      system,
      messages,
      abortSignal: options?.signal,
      onFinish: ({ usage }) => {
        this.logger.log({ usage }, '游客客服对话完成')
      },
      onError: ({ error }) => {
        this.logger.error({ err: error }, '游客客服对话生成失败')
      },
    })

    return {
      response: createUIMessageStreamResponse({
        stream: toUIMessageStream({ stream: result.stream }),
      }),
    }
  }
}
