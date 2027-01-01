import { Inject, Injectable } from '@nestjs/common'
import { type Database, schema } from '@repo/db'
import { DATABASE } from '../../database/database.constants.js'

@Injectable()
export class TaskAttachmentCleanupRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async listObjectKeys(): Promise<string[]> {
    const rows = await this.db
      .select({ objectKey: schema.taskAttachment.objectKey })
      .from(schema.taskAttachment)
    return rows.map((row) => row.objectKey)
  }
}
