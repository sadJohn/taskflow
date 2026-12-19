import { Inject, Injectable } from '@nestjs/common'
import { type Database, schema } from '@repo/db'
import type { TaskPriority, TaskStatus } from '@repo/shared'
import { DATABASE } from '../database/database.constants.js'

export type TaskRow = typeof schema.task.$inferSelect

export interface CreateTaskRecord {
  id: string
  userId: string
  title: string
  description: string | null
  status: TaskStatus
  priority: TaskPriority
  dueAt: Date | null
}

@Injectable()
export class TaskRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async create(input: CreateTaskRecord): Promise<TaskRow> {
    const [row] = await this.db.insert(schema.task).values(input).returning()
    if (!row) {
      throw new Error('任务创建未返回记录')
    }
    return row
  }
}
