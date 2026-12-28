import type { PaginationQuery } from '@repo/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { deleteConversation, listConversations, listMessages } from './ai-api'

export const aiKeys = {
  all: ['ai'] as const,
  conversations: () => [...aiKeys.all, 'conversations'] as const,
  conversationList: (query: PaginationQuery) => [...aiKeys.conversations(), query] as const,
  messages: (conversationId: string) => [...aiKeys.all, 'messages', conversationId] as const,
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
