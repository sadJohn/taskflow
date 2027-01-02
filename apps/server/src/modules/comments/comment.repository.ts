import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import { and, desc, eq, lt, or } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export type CommentRow = typeof schema.comment.$inferSelect
export type CommentWithAuthorRow = CommentRow & {
  authorName: string | null
  authorImage: string | null
}

export interface CommentCursor {
  createdAt: Date
  id: string
}

export interface ListCommentsOptions {
  cursor: CommentCursor | null
  limit: number
}

export interface CreateCommentRecord {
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
      .leftJoin(schema.user, eq(schema.user.id, schema.comment.authorId))
      .where(eq(schema.comment.id, id))
      .limit(1)
    return row ?? null
  }

  async listByTask(
    taskId: string,
    options: ListCommentsOptions,
  ): Promise<{ items: CommentWithAuthorRow[]; hasMore: boolean }> {
    const where = eq(schema.comment.taskId, taskId)
    // keyset 分页：严格小于游标 (created_at, id)，避免新评论插入头部导致已加载页错位
    const cursorCondition = options.cursor
      ? or(
          lt(schema.comment.createdAt, options.cursor.createdAt),
          and(
            eq(schema.comment.createdAt, options.cursor.createdAt),
            lt(schema.comment.id, options.cursor.id),
          ),
        )
      : undefined
    const rows = await this.db
      .select(COMMENT_SELECTION)
      .from(schema.comment)
      .leftJoin(schema.user, eq(schema.user.id, schema.comment.authorId))
      .where(and(where, cursorCondition))
      .orderBy(desc(schema.comment.createdAt), desc(schema.comment.id))
      // 多取一条用于判断是否还有下一页，避免额外的 count 查询
      .limit(options.limit + 1)
    const hasMore = rows.length > options.limit
    return { items: hasMore ? rows.slice(0, options.limit) : rows, hasMore }
  }
}
