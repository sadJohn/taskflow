import { AI_DOCUMENT_STATUSES, AI_EMBEDDING_DIMENSIONS, AI_MESSAGE_ROLES } from '@repo/shared'
import { sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  vector,
} from 'drizzle-orm/pg-core'
import { user } from './auth.js'

// 枚举值统一取自 @repo/shared，保证前后端校验与数据库约束一致
export const aiMessageRoleEnum = pgEnum('ai_message_role', AI_MESSAGE_ROLES)
export const aiDocumentStatusEnum = pgEnum('ai_document_status', AI_DOCUMENT_STATUSES)

export const aiConversation = pgTable(
  'ai_conversation',
  {
    id: text('id').primaryKey().default(sql`uuidv7()`),
    // 用户注销时级联清理其会话
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // 侧边栏按最近更新排序
    index('ai_conversation_user_id_updated_at_idx').on(table.userId, table.updatedAt),
    // 辅助会话归属校验
    index('ai_conversation_user_id_id_idx').on(table.userId, table.id),
    // 数据库层兜底空白标题
    check('ai_conversation_title_non_empty', sql`char_length(btrim(${table.title})) > 0`),
  ],
)

export const aiMessage = pgTable(
  'ai_message',
  {
    id: text('id').primaryKey().default(sql`uuidv7()`),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => aiConversation.id, { onDelete: 'cascade' }),
    role: aiMessageRoleEnum('role').notNull(),
    content: text('content').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // 按时间顺序加载会话历史消息
    index('ai_message_conversation_id_created_at_id_idx').on(
      table.conversationId,
      table.createdAt,
      table.id,
    ),
  ],
)

export const aiKnowledgeDocument = pgTable(
  'ai_knowledge_document',
  {
    id: text('id').primaryKey().default(sql`uuidv7()`),
    title: text('title').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    // 提取后的纯文本，用于分块、Embedding 与重新索引
    sourceText: text('source_text').notNull(),
    status: aiDocumentStatusEnum('status').default('pending').notNull(),
    errorMessage: text('error_message'),
    chunkCount: integer('chunk_count').default(0).notNull(),
    // 管理员注销后站点知识文档仍需保留，因此置空而非级联删除
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('ai_knowledge_document_status_idx').on(table.status),
    index('ai_knowledge_document_updated_at_idx').on(table.updatedAt),
    check('ai_knowledge_document_title_non_empty', sql`char_length(btrim(${table.title})) > 0`),
    check(
      'ai_knowledge_document_file_name_non_empty',
      sql`char_length(btrim(${table.fileName})) > 0`,
    ),
    check('ai_knowledge_document_size_bytes_positive', sql`${table.sizeBytes} > 0`),
  ],
)

export const aiKnowledgeChunk = pgTable(
  'ai_knowledge_chunk',
  {
    id: text('id').primaryKey().default(sql`uuidv7()`),
    documentId: text('document_id')
      .notNull()
      .references(() => aiKnowledgeDocument.id, { onDelete: 'cascade' }),
    chunkIndex: integer('chunk_index').notNull(),
    content: text('content').notNull(),
    embedding: vector('embedding', { dimensions: AI_EMBEDDING_DIMENSIONS }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('ai_knowledge_chunk_document_id_chunk_index_unique').on(
      table.documentId,
      table.chunkIndex,
    ),
    // HNSW 余弦距离索引，支撑 <=> Top-K 相似度检索
    index('ai_knowledge_chunk_embedding_hnsw_idx').using(
      'hnsw',
      table.embedding.op('vector_cosine_ops'),
    ),
  ],
)
