import type {
  AiConversationDto,
  AiKnowledgeDocumentDto,
  AiMessageListDto,
  Paginated,
  PaginationQuery,
} from '@repo/shared'
import { request } from '@/lib/api-client'

function toPaginationSearchParams(query: PaginationQuery): URLSearchParams {
  const params = new URLSearchParams()
  params.set('page', String(query.page))
  params.set('pageSize', String(query.pageSize))
  return params
}

export function listConversations(query: PaginationQuery): Promise<Paginated<AiConversationDto>> {
  return request<Paginated<AiConversationDto>>('ai/conversations', {
    searchParams: toPaginationSearchParams(query),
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

export function listKnowledgeDocuments(
  query: PaginationQuery,
): Promise<Paginated<AiKnowledgeDocumentDto>> {
  return request<Paginated<AiKnowledgeDocumentDto>>('ai/admin/documents', {
    searchParams: toPaginationSearchParams(query),
  })
}

export function uploadKnowledgeDocument(input: {
  file: File
  title?: string
}): Promise<AiKnowledgeDocumentDto> {
  const searchParams = new URLSearchParams()
  searchParams.set('fileName', input.file.name)
  const title = input.title?.trim()
  if (title) {
    searchParams.set('title', title)
  }
  return request<AiKnowledgeDocumentDto>('ai/admin/documents', {
    method: 'POST',
    searchParams,
    body: input.file,
    headers: { 'Content-Type': input.file.type || 'application/octet-stream' },
    // 无 Redis 时服务端在请求内同步完成索引，耗时可能较长
    timeout: 60_000,
  })
}

export function reindexKnowledgeDocument(id: string): Promise<AiKnowledgeDocumentDto> {
  return request<AiKnowledgeDocumentDto>(`ai/admin/documents/${encodeURIComponent(id)}/reindex`, {
    method: 'POST',
  })
}

export function deleteKnowledgeDocument(id: string): Promise<null> {
  return request<null>(`ai/admin/documents/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}
