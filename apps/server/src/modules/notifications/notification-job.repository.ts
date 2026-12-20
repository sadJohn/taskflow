import { Inject, Injectable } from '@nestjs/common'
import { type Database, schema } from '@repo/db'
import type { TaskStatus } from '@repo/shared'
import { eq } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export interface NotificationTaskState {
  id: string
  userId: string
  assigneeId: string | null
  status: TaskStatus
  dueAt: Date | null
}

@Injectable()
export class NotificationJobRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async findTaskState(taskId: string): Promise<NotificationTaskState | null> {
    const [row] = await this.db
      .select({
        id: schema.task.id,
        userId: schema.task.userId,
        assigneeId: schema.task.assigneeId,
        status: schema.task.status,
        dueAt: schema.task.dueAt,
      })
      .from(schema.task)
      .where(eq(schema.task.id, taskId))
      .limit(1)
    return row ?? null
  }
}
