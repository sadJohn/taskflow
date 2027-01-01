import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import type { TaskAttachmentContentType } from '@repo/shared'
import { and, asc, eq, sql } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export type TaskAttachmentRow = typeof schema.taskAttachment.$inferSelect

export interface CreateTaskAttachmentRecord {
  taskId: string
  uploaderId: string
  objectKey: string
  originalName: string
  contentType: TaskAttachmentContentType
  sizeBytes: number
}

@Injectable()
export class TaskAttachmentRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async create(
    input: CreateTaskAttachmentRecord,
    executor: DbExecutor = this.db,
  ): Promise<TaskAttachmentRow> {
    const [row] = await executor.insert(schema.taskAttachment).values(input).returning()
    if (!row) {
      throw new Error('附件创建未返回记录')
    }
    return row
  }

  async listByTask(taskId: string): Promise<TaskAttachmentRow[]> {
    return this.db
      .select()
      .from(schema.taskAttachment)
      .where(eq(schema.taskAttachment.taskId, taskId))
      .orderBy(asc(schema.taskAttachment.createdAt), asc(schema.taskAttachment.id))
  }

  async findByIdInTask(
    taskId: string,
    id: string,
    executor: DbExecutor = this.db,
  ): Promise<TaskAttachmentRow | null> {
    const [row] = await executor
      .select()
      .from(schema.taskAttachment)
      .where(and(eq(schema.taskAttachment.taskId, taskId), eq(schema.taskAttachment.id, id)))
      .limit(1)
    return row ?? null
  }

  async findByObjectKey(
    objectKey: string,
    executor: DbExecutor = this.db,
  ): Promise<TaskAttachmentRow | null> {
    const [row] = await executor
      .select()
      .from(schema.taskAttachment)
      .where(eq(schema.taskAttachment.objectKey, objectKey))
      .limit(1)
    return row ?? null
  }

  async getTaskUsage(
    taskId: string,
    executor: DbExecutor = this.db,
  ): Promise<{ count: number; totalBytes: number }> {
    const [row] = await executor
      .select({
        count: sql<number>`count(*)::int`,
        totalBytes: sql<string>`coalesce(sum(${schema.taskAttachment.sizeBytes}), 0)::bigint`,
      })
      .from(schema.taskAttachment)
      .where(eq(schema.taskAttachment.taskId, taskId))
    return {
      count: Number(row?.count ?? 0),
      totalBytes: Number(row?.totalBytes ?? 0),
    }
  }

  async deleteByIdInTask(
    taskId: string,
    id: string,
    executor: DbExecutor = this.db,
  ): Promise<boolean> {
    const rows = await executor
      .delete(schema.taskAttachment)
      .where(and(eq(schema.taskAttachment.taskId, taskId), eq(schema.taskAttachment.id, id)))
      .returning({ id: schema.taskAttachment.id })
    return rows.length > 0
  }

  async listObjectKeysByTask(taskId: string, executor: DbExecutor = this.db): Promise<string[]> {
    const rows = await executor
      .select({ objectKey: schema.taskAttachment.objectKey })
      .from(schema.taskAttachment)
      .where(eq(schema.taskAttachment.taskId, taskId))
      .orderBy(asc(schema.taskAttachment.createdAt), asc(schema.taskAttachment.id))
    return rows.map((row) => row.objectKey)
  }
}
