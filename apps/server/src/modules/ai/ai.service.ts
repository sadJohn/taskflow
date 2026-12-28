import { Injectable } from '@nestjs/common'
import {
  type AiConversationDto,
  type AiMessageDto,
  type AiMessageListDto,
  ErrorCode,
  MessageKey,
  type Paginated,
  type PaginationQuery,
  paginate,
} from '@repo/shared'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import type { ProjectService } from '../projects/project.service.js'
import type { TaskService } from '../tasks/task.service.js'
import type { AiConversationRow, AiMessageRow, AiRepository } from './ai.repository.js'
import type { AiModelService } from './ai-model.service.js'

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
  constructor(
    private readonly repository: AiRepository,
    private readonly model: AiModelService,
    private readonly projects: ProjectService,
    private readonly tasks: TaskService,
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
}
