import { z } from 'zod'
import { paginationQuerySchema } from './pagination.js'

export const AI_EMBEDDING_DIMENSIONS = 1536
export const AI_DEFAULT_CHAT_MODEL = 'gemini-3.6-flash'
export const AI_DEFAULT_EMBEDDING_MODEL = 'gemini-embedding-2'
export const AI_CHAT_MESSAGE_MAX_LENGTH = 4000
export const AI_CONVERSATION_TITLE_MAX_LENGTH = 40
export const AI_CONVERSATION_HISTORY_LIMIT = 20
export const AI_MAX_TOOL_STEPS = 5
export const AI_CONVERSATION_ID_HEADER = 'X-Conversation-Id'
export const AI_SUPPORT_HISTORY_MAX_ITEMS = 10
export const AI_KNOWLEDGE_MAX_BYTES = 5 * 1024 * 1024
export const AI_KNOWLEDGE_MAX_TEXT_CHARS = 200_000
export const AI_KNOWLEDGE_EXTENSIONS = ['md', 'markdown', 'txt', 'pdf', 'docx'] as const
export const AI_RETRIEVAL_TOP_K = 5
export const AI_RETRIEVAL_MAX_DISTANCE = 0.75
export const AI_REWRITE_RECENT_MESSAGES = 6
export const AI_REWRITE_MESSAGE_MAX_CHARS = 500
export const AI_REWRITE_MAX_OUTPUT_TOKENS = 80
export const AI_REWRITE_TIMEOUT_MS = 5000
export const AI_MESSAGE_ROLES = ['user', 'assistant'] as const
export const AI_DOCUMENT_STATUSES = ['pending', 'processing', 'ready', 'failed'] as const

export const aiMessageRoleSchema = z.enum(AI_MESSAGE_ROLES)
export const aiDocumentStatusSchema = z.enum(AI_DOCUMENT_STATUSES)

export const aiChatRequestSchema = z.object({
  message: z.string().trim().min(1).max(AI_CHAT_MESSAGE_MAX_LENGTH),
  conversationId: z.string().trim().min(1).optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
})

export const aiSupportHistoryMessageSchema = z.object({
  role: aiMessageRoleSchema,
  content: z.string().trim().min(1).max(AI_CHAT_MESSAGE_MAX_LENGTH),
})

export const aiSupportChatRequestSchema = z.object({
  message: z.string().trim().min(1).max(AI_CHAT_MESSAGE_MAX_LENGTH),
  history: z.array(aiSupportHistoryMessageSchema).max(AI_SUPPORT_HISTORY_MAX_ITEMS).default([]),
  timezone: z.string().trim().min(1).max(64).optional(),
})

export const aiConversationSchema = z.object({
  id: z.string(),
  title: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})

export const aiMessageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  role: aiMessageRoleSchema,
  content: z.string(),
  createdAt: z.iso.datetime(),
})

export const aiMessageListSchema = z.object({ items: z.array(aiMessageSchema) })

export const aiKnowledgeDocumentSchema = z.object({
  id: z.string(),
  title: z.string(),
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int(),
  status: aiDocumentStatusSchema,
  errorMessage: z.string().nullable(),
  chunkCount: z.number().int(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})

export const aiKnowledgeDocumentListQuerySchema = paginationQuerySchema.extend({})

export const aiKnowledgeUploadQuerySchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  title: z.string().trim().min(1).max(200).optional(),
})

export type AiMessageRole = z.infer<typeof aiMessageRoleSchema>
export type AiDocumentStatus = z.infer<typeof aiDocumentStatusSchema>
export type AiChatRequest = z.infer<typeof aiChatRequestSchema>
export type AiSupportHistoryMessage = z.infer<typeof aiSupportHistoryMessageSchema>
export type AiSupportChatRequest = z.output<typeof aiSupportChatRequestSchema>
export type AiConversationDto = z.infer<typeof aiConversationSchema>
export type AiMessageDto = z.infer<typeof aiMessageSchema>
export type AiMessageListDto = z.infer<typeof aiMessageListSchema>
export type AiKnowledgeDocumentDto = z.infer<typeof aiKnowledgeDocumentSchema>
export type AiKnowledgeDocumentListQuery = z.infer<typeof aiKnowledgeDocumentListQuerySchema>
export type AiKnowledgeUploadQuery = z.infer<typeof aiKnowledgeUploadQuerySchema>
export type AllowedKnowledgeExtension = (typeof AI_KNOWLEDGE_EXTENSIONS)[number]
