import { Inject, Injectable } from '@nestjs/common'
import { type Database, schema } from '@repo/db'
import { TASK_IMAGE_OBJECT_KEY_PREFIX } from '@repo/shared'
import { like } from 'drizzle-orm'
import { DATABASE } from '../../database/database.constants.js'

@Injectable()
export class TaskImageCleanupRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async listDescriptions(): Promise<string[]> {
    const rows = await this.db
      .select({ description: schema.task.description })
      .from(schema.task)
      .where(like(schema.task.description, `%${TASK_IMAGE_OBJECT_KEY_PREFIX}/%`))
    return rows
      .map((row) => row.description)
      .filter((description): description is string => description !== null)
  }
}
