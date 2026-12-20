import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import { type PaginationQuery, toOffsetPagination } from '@repo/shared'
import { desc, eq, sql } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export type CommentRow = typeof schema.comment.$inferSelect
export type CommentWithAuthorRow = CommentRow & {
  authorName: string
  authorImage: string | null
}

export interface CreateCommentRecord {
  id: string
  taskId: string
  authorId: string
  content: string
}

const COMMENT_SELECTION = {
  id: schema.comment.id,
  taskId: schema.comment.taskId,
  authorId: schema.comment.authorId,
  content: schema.comment.content,
  createdAt: schema.comment.createdAt,
  updatedAt: schema.comment.updatedAt,
  authorName: schema.user.name,
  authorImage: schema.user.image,
}

@Injectable()
export class CommentRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async create(input: CreateCommentRecord, executor: DbExecutor = this.db): Promise<CommentRow> {
    const [row] = await executor.insert(schema.comment).values(input).returning()
    if (!row) {
      throw new Error('评论创建未返回记录')
    }
    return row
  }

  async findWithAuthorById(
    id: string,
    executor: DbExecutor = this.db,
  ): Promise<CommentWithAuthorRow | null> {
    const [row] = await executor
      .select(COMMENT_SELECTION)
      .from(schema.comment)
      .innerJoin(schema.user, eq(schema.user.id, schema.comment.authorId))
      .where(eq(schema.comment.id, id))
      .limit(1)
    return row ?? null
  }

  async listByTask(
    taskId: string,
    query: PaginationQuery,
  ): Promise<{ items: CommentWithAuthorRow[]; total: number }> {
    const where = eq(schema.comment.taskId, taskId)
    const [totalRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(schema.comment)
      .where(where)
    const total = Number(totalRow?.total ?? 0)

    const { limit, offset } = toOffsetPagination(query)
    const items = await this.db
      .select(COMMENT_SELECTION)
      .from(schema.comment)
      .innerJoin(schema.user, eq(schema.user.id, schema.comment.authorId))
      .where(where)
      .orderBy(desc(schema.comment.createdAt), desc(schema.comment.id))
      .limit(limit)
      .offset(offset)

    return { items, total }
  }
}
