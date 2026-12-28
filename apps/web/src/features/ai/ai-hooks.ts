import type { AiKnowledgeDocumentDto, PaginationQuery } from '@repo/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  deleteConversation,
  deleteKnowledgeDocument,
  listConversations,
  listKnowledgeDocuments,
  listMessages,
  reindexKnowledgeDocument,
  uploadKnowledgeDocument,
} from './ai-api'

export const KNOWLEDGE_LIST_PAGE_SIZE = 20
export const KNOWLEDGE_POLL_INTERVAL_MS = 2_000

export const aiKeys = {
  all: ['ai'] as const,
  conversations: () => [...aiKeys.all, 'conversations'] as const,
  conversationList: (query: PaginationQuery) => [...aiKeys.conversations(), query] as const,
  messages: (conversationId: string) => [...aiKeys.all, 'messages', conversationId] as const,
  knowledgeDocuments: () => [...aiKeys.all, 'knowledge-documents'] as const,
  knowledgeDocumentList: (page: number) => [...aiKeys.knowledgeDocuments(), page] as const,
}

export const AI_CONVERSATION_LIST_QUERY: PaginationQuery = { page: 1, pageSize: 50 }

export function useConversationList(query: PaginationQuery = AI_CONVERSATION_LIST_QUERY) {
  return useQuery({
    queryKey: aiKeys.conversationList(query),
    queryFn: () => listConversations(query),
  })
}

export function useConversationMessages(conversationId: string | null) {
  return useQuery({
    queryKey: aiKeys.messages(conversationId ?? ''),
    queryFn: () => listMessages(conversationId ?? ''),
    enabled: conversationId !== null,
  })
}

export function useDeleteConversation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (conversationId: string) => deleteConversation(conversationId),
    onSuccess: (_data, conversationId) => {
      queryClient.removeQueries({ queryKey: aiKeys.messages(conversationId) })
      return queryClient.invalidateQueries({ queryKey: aiKeys.conversations() })
    },
  })
}

export function shouldPollKnowledgeDocuments(
  items: readonly AiKnowledgeDocumentDto[] | undefined,
): boolean {
  return items?.some((item) => item.status === 'pending' || item.status === 'processing') ?? false
}

export function useKnowledgeDocuments(page: number) {
  return useQuery({
    queryKey: aiKeys.knowledgeDocumentList(page),
    queryFn: () => listKnowledgeDocuments({ page, pageSize: KNOWLEDGE_LIST_PAGE_SIZE }),
    refetchInterval: (query) =>
      shouldPollKnowledgeDocuments(query.state.data?.items) ? KNOWLEDGE_POLL_INTERVAL_MS : false,
  })
}

export function useUploadKnowledgeDocument() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { file: File; title?: string }) => uploadKnowledgeDocument(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: aiKeys.knowledgeDocuments() }),
  })
}

export function useReindexKnowledgeDocument() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => reindexKnowledgeDocument(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: aiKeys.knowledgeDocuments() }),
  })
}

export function useDeleteKnowledgeDocument() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteKnowledgeDocument(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: aiKeys.knowledgeDocuments() }),
  })
}
