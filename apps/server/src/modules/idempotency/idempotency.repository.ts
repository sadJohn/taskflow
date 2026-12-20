import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import { and, eq, lt } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export type IdempotencyKeyRow = typeof schema.idempotencyKey.$inferSelect

export interface CreateIdempotencyRecord {
  id: string
  userId: string
  scope: string
  key: string
  requestHash: string
}

@Injectable()
export class IdempotencyRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async insertIfAbsent(
    input: CreateIdempotencyRecord,
    executor: DbExecutor = this.db,
  ): Promise<boolean> {
    const rows = await executor
      .insert(schema.idempotencyKey)
      .values(input)
      .onConflictDoNothing()
      .returning({ id: schema.idempotencyKey.id })
    return rows.length > 0
  }

  async findByKey(
    userId: string,
    scope: string,
    key: string,
    executor: DbExecutor = this.db,
  ): Promise<IdempotencyKeyRow | null> {
    const [row] = await executor
      .select()
      .from(schema.idempotencyKey)
      .where(
        and(
          eq(schema.idempotencyKey.userId, userId),
          eq(schema.idempotencyKey.scope, scope),
          eq(schema.idempotencyKey.key, key),
        ),
      )
      .limit(1)
    return row ?? null
  }

  async saveResponse(
    id: string,
    responseData: unknown,
    executor: DbExecutor = this.db,
  ): Promise<void> {
    const [row] = await executor
      .update(schema.idempotencyKey)
      .set({ responseData })
      .where(eq(schema.idempotencyKey.id, id))
      .returning({ id: schema.idempotencyKey.id })
    if (!row) {
      throw new Error('幂等记录保存响应未返回记录')
    }
  }

  async deleteOlderThan(cutoff: Date, executor: DbExecutor = this.db): Promise<number> {
    const rows = await executor
      .delete(schema.idempotencyKey)
      .where(lt(schema.idempotencyKey.createdAt, cutoff))
      .returning({ id: schema.idempotencyKey.id })
    return rows.length
  }
}
