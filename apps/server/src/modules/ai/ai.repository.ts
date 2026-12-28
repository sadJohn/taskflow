import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import { type AiMessageRole, type PaginationQuery, toOffsetPagination } from '@repo/shared'
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export type AiConversationRow = typeof schema.aiConversation.$inferSelect
export type AiMessageRow = typeof schema.aiMessage.$inferSelect

@Injectable()
export class AiRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async listConversations(
    userId: string,
    query: PaginationQuery,
    executor: DbExecutor = this.db,
  ): Promise<{ items: AiConversationRow[]; total: number }> {
    const where = eq(schema.aiConversation.userId, userId)
    const [totalRow] = await executor
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.aiConversation)
      .where(where)
    const total = Number(totalRow?.total ?? 0)

    const { limit, offset } = toOffsetPagination(query)
    const items = await executor
      .select()
      .from(schema.aiConversation)
      .where(where)
      .orderBy(desc(schema.aiConversation.updatedAt), desc(schema.aiConversation.id))
      .limit(limit)
      .offset(offset)
    return { items, total }
  }

  async findConversationById(
    id: string,
    userId: string,
    executor: DbExecutor = this.db,
  ): Promise<AiConversationRow | null> {
    const [row] = await executor
      .select()
      .from(schema.aiConversation)
      .where(and(eq(schema.aiConversation.id, id), eq(schema.aiConversation.userId, userId)))
      .limit(1)
    return row ?? null
  }

  async createConversation(
    input: { userId: string; title: string },
    executor: DbExecutor = this.db,
  ): Promise<AiConversationRow> {
    const [row] = await executor.insert(schema.aiConversation).values(input).returning()
    if (!row) {
      throw new Error('AI 会话创建未返回记录')
    }
    return row
  }

  async touchConversation(id: string, executor: DbExecutor = this.db): Promise<void> {
    await executor
      .update(schema.aiConversation)
      .set({ updatedAt: new Date() })
      .where(eq(schema.aiConversation.id, id))
  }

  async deleteConversation(
    id: string,
    userId: string,
    executor: DbExecutor = this.db,
  ): Promise<boolean> {
    const rows = await executor
      .delete(schema.aiConversation)
      .where(and(eq(schema.aiConversation.id, id), eq(schema.aiConversation.userId, userId)))
      .returning({ id: schema.aiConversation.id })
    return rows.length > 0
  }

  async listMessages(
    conversationId: string,
    executor: DbExecutor = this.db,
  ): Promise<AiMessageRow[]> {
    return executor
      .select()
      .from(schema.aiMessage)
      .where(eq(schema.aiMessage.conversationId, conversationId))
      .orderBy(asc(schema.aiMessage.createdAt), asc(schema.aiMessage.id))
  }

  async listRecentMessages(
    conversationId: string,
    limit: number,
    executor: DbExecutor = this.db,
  ): Promise<AiMessageRow[]> {
    const rows = await executor
      .select()
      .from(schema.aiMessage)
      .where(eq(schema.aiMessage.conversationId, conversationId))
      .orderBy(desc(schema.aiMessage.createdAt), desc(schema.aiMessage.id))
      .limit(limit)
    return rows.reverse()
  }

  async createMessage(
    input: { conversationId: string; role: AiMessageRole; content: string },
    executor: DbExecutor = this.db,
  ): Promise<AiMessageRow> {
    const [row] = await executor.insert(schema.aiMessage).values(input).returning()
    if (!row) {
      throw new Error('AI 消息创建未返回记录')
    }
    return row
  }
}
