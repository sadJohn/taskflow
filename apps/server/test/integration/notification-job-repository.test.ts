import { fileURLToPath } from 'node:url'
import { createDatabase, schema } from '@repo/db'
import { sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { NotificationJobRepository } from '../../src/modules/notifications/notification-job.repository.js'
import {
  dropScopedTestDatabase,
  loadScopedTestDatabaseUrl,
  recreateScopedTestDatabase,
} from './helpers.js'

const databaseUrl = loadScopedTestDatabaseUrl('notificationjob')
const { db, pool } = createDatabase(databaseUrl)
const repository = new NotificationJobRepository(db)
const now = new Date('2027-01-02T00:00:00.000Z')

beforeAll(async () => {
  await recreateScopedTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE TABLE "task", "project_member", "project", "user" RESTART IDENTITY CASCADE`,
  )
  await db.insert(schema.user).values([
    { id: 'u1', name: 'User 1', email: 'u1@example.com' },
    { id: 'u2', name: 'User 2', email: 'u2@example.com' },
    { id: 'u3', name: 'User 3', email: 'u3@example.com' },
  ])
  await db.insert(schema.project).values({ id: 'p1', ownerId: 'u1', name: '项目' })
})

afterAll(async () => {
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('NotificationJobRepository.listUserOpenTaskSummaries', () => {
  it('创建者已注销（userId 为 null）时负责人仍计入待办摘要，且负责人与创建者相同时不重复计数', async () => {
    await db.insert(schema.task).values([
      // 创建者已注销，仅负责人 u2 可收通知：应计入 u2 待办
      {
        id: 't1',
        userId: null,
        projectId: 'p1',
        assigneeId: 'u2',
        title: '无主任务',
        status: 'todo',
        dueAt: new Date('2027-01-01T00:00:00.000Z'),
      },
      // 负责人与创建者相同：只计入 u1 一次，不因 assignee 重复计数
      {
        id: 't2',
        userId: 'u1',
        projectId: 'p1',
        assigneeId: 'u1',
        title: '自己负责',
        status: 'todo',
      },
      // 负责人与创建者不同：创建者 u3 与负责人 u2 各自计入
      {
        id: 't3',
        userId: 'u3',
        projectId: 'p1',
        assigneeId: 'u2',
        title: '协作任务',
        status: 'in_progress',
      },
      // 已完成任务不计入
      {
        id: 't4',
        userId: null,
        projectId: 'p1',
        assigneeId: 'u2',
        title: '已完成',
        status: 'completed',
      },
    ])

    await expect(repository.listUserOpenTaskSummaries(now)).resolves.toEqual([
      { userId: 'u1', todo: 1, inProgress: 0, overdue: 0 },
      { userId: 'u2', todo: 1, inProgress: 1, overdue: 1 },
      { userId: 'u3', todo: 0, inProgress: 1, overdue: 0 },
    ])
  })
})
