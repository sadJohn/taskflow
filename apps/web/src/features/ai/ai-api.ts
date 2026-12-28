import type { AiConversationDto, AiMessageListDto, Paginated, PaginationQuery } from '@repo/shared'
import { request } from '@/lib/api-client'

function toConversationListSearchParams(query: PaginationQuery): URLSearchParams {
  const params = new URLSearchParams()
  params.set('page', String(query.page))
  params.set('pageSize', String(query.pageSize))
  return params
}

export function listConversations(query: PaginationQuery): Promise<Paginated<AiConversationDto>> {
  return request<Paginated<AiConversationDto>>('ai/conversations', {
    searchParams: toConversationListSearchParams(query),
  })
}

export function listMessages(conversationId: string): Promise<AiMessageListDto> {
  return request<AiMessageListDto>(
    `ai/conversations/${encodeURIComponent(conversationId)}/messages`,
  )
}

export function deleteConversation(conversationId: string): Promise<null> {
  return request<null>(`ai/conversations/${encodeURIComponent(conversationId)}`, {
    method: 'DELETE',
  })
}
