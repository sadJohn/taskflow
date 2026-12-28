import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import { type AiDocumentStatus, type PaginationQuery, toOffsetPagination } from '@repo/shared'
import { and, desc, eq, sql } from 'drizzle-orm'
import { DATABASE } from '../../database/database.constants.js'

export type AiKnowledgeDocumentRow = typeof schema.aiKnowledgeDocument.$inferSelect
export type AiKnowledgeChunkRow = typeof schema.aiKnowledgeChunk.$inferSelect

export interface CreateKnowledgeDocumentRecord {
  title: string
  fileName: string
  mimeType: string
  sizeBytes: number
  sourceText: string
  createdBy: string | null
}

export interface UpdateKnowledgeDocumentRecord {
  status?: AiDocumentStatus
  errorMessage?: string | null
  chunkCount?: number
}

export interface CreateKnowledgeChunkRecord {
  documentId: string
  chunkIndex: number
  content: string
  embedding: number[]
}

export interface KnowledgeSearchHit {
  title: string
  content: string
  score: number
}

@Injectable()
export class KnowledgeRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async createDocument(
    input: CreateKnowledgeDocumentRecord,
    executor: DbExecutor = this.db,
  ): Promise<AiKnowledgeDocumentRow> {
    const [row] = await executor.insert(schema.aiKnowledgeDocument).values(input).returning()
    if (!row) {
      throw new Error('知识文档创建未返回记录')
    }
    return row
  }

  async findDocumentById(
    id: string,
    executor: DbExecutor = this.db,
  ): Promise<AiKnowledgeDocumentRow | null> {
    const [row] = await executor
      .select()
      .from(schema.aiKnowledgeDocument)
      .where(eq(schema.aiKnowledgeDocument.id, id))
      .limit(1)
    return row ?? null
  }

  async listDocuments(
    query: PaginationQuery,
    executor: DbExecutor = this.db,
  ): Promise<{ items: AiKnowledgeDocumentRow[]; total: number }> {
    const [totalRow] = await executor
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.aiKnowledgeDocument)
    const total = Number(totalRow?.total ?? 0)

    const { limit, offset } = toOffsetPagination(query)
    const items = await executor
      .select()
      .from(schema.aiKnowledgeDocument)
      .orderBy(desc(schema.aiKnowledgeDocument.updatedAt), desc(schema.aiKnowledgeDocument.id))
      .limit(limit)
      .offset(offset)
    return { items, total }
  }

  async updateDocument(
    id: string,
    patch: UpdateKnowledgeDocumentRecord,
    executor: DbExecutor = this.db,
  ): Promise<AiKnowledgeDocumentRow | null> {
    const [row] = await executor
      .update(schema.aiKnowledgeDocument)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(schema.aiKnowledgeDocument.id, id))
      .returning()
    return row ?? null
  }

  async deleteDocument(id: string): Promise<boolean> {
    const rows = await this.db
      .delete(schema.aiKnowledgeDocument)
      .where(eq(schema.aiKnowledgeDocument.id, id))
      .returning({ id: schema.aiKnowledgeDocument.id })
    return rows.length > 0
  }

  async deleteChunks(documentId: string, executor: DbExecutor = this.db): Promise<void> {
    await executor
      .delete(schema.aiKnowledgeChunk)
      .where(eq(schema.aiKnowledgeChunk.documentId, documentId))
  }

  async insertChunks(
    records: CreateKnowledgeChunkRecord[],
    executor: DbExecutor = this.db,
  ): Promise<void> {
    if (records.length === 0) return
    await executor.insert(schema.aiKnowledgeChunk).values(records)
  }

  /**
   * 余弦距离 Top-K 检索：仅命中 ready 文档，距离超阈值的分块被排除。
   * 查询向量通过参数绑定传入，禁止拼接 SQL 字符串。
   */
  async searchReadyChunks(
    queryVector: number[],
    options: { limit: number; maxDistance: number },
  ): Promise<KnowledgeSearchHit[]> {
    const vectorLiteral = JSON.stringify(queryVector)
    const distance = sql<number>`${schema.aiKnowledgeChunk.embedding} <=> ${vectorLiteral}::vector`
    const rows = await this.db
      .select({
        title: schema.aiKnowledgeDocument.title,
        content: schema.aiKnowledgeChunk.content,
        score: sql<number>`1 - (${distance})`,
      })
      .from(schema.aiKnowledgeChunk)
      .innerJoin(
        schema.aiKnowledgeDocument,
        eq(schema.aiKnowledgeChunk.documentId, schema.aiKnowledgeDocument.id),
      )
      .where(
        and(
          eq(schema.aiKnowledgeDocument.status, 'ready'),
          sql`${distance} <= ${options.maxDistance}`,
        ),
      )
      .orderBy(distance)
      .limit(options.limit)
    return rows.map((row) => ({
      title: row.title,
      content: row.content,
      score: Number(row.score),
    }))
  }
}
