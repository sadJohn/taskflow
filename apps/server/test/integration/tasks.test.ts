import { fileURLToPath } from 'node:url'
import { createDatabase, schema } from '@repo/db'
import { createTaskSchema } from '@repo/shared'
import { sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { TaskRepository } from '../../src/modules/tasks/task.repository.js'
import { TaskService } from '../../src/modules/tasks/task.service.js'
import {
  dropTasksTestDatabase,
  loadTasksTestDatabaseUrl,
  recreateTasksTestDatabase,
} from './helpers.js'

const databaseUrl = loadTasksTestDatabaseUrl()
const { db, pool } = createDatabase(databaseUrl)
const service = new TaskService(new TaskRepository(db))

beforeAll(async () => {
  await recreateTasksTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

beforeEach(async () => {
  await db.execute(sql`TRUNCATE TABLE "task", "user" RESTART IDENTITY CASCADE`)
  await db.insert(schema.user).values([
    { id: 'u1', name: 'User 1', email: 'u1@example.com' },
    { id: 'u2', name: 'User 2', email: 'u2@example.com' },
  ])
})

afterAll(async () => {
  await pool.end()
  await dropTasksTestDatabase(databaseUrl)
})

describe('TaskService 集成', () => {
  it('按认证用户写入任务并把偏移时间归一化为 UTC 字符串', async () => {
    const input = createTaskSchema.parse({
      title: '  写 P2 计划  ',
      description: undefined,
      status: 'todo',
      priority: 'high',
      dueAt: '2026-12-19T20:00:00+08:00',
    })
    const dto = await service.create('u1', input)

    expect(dto).toMatchObject({
      userId: 'u1',
      title: '写 P2 计划',
      description: null,
      status: 'todo',
      priority: 'high',
      dueAt: '2026-12-19T12:00:00.000Z',
    })
    expect(dto.id).toMatch(/^[0-9a-f-]{36}$/)

    const rows = await db.select().from(schema.task)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.userId).toBe('u1')
  })

  it('description 传 null 或省略均落库为 null，归属由传入的 userId 决定', async () => {
    const withNull = await service.create('u1', {
      title: '任务 A',
      description: null,
      status: 'todo',
      priority: 'medium',
    })
    const omitted = await service.create('u2', {
      title: '任务 B',
      status: 'todo',
      priority: 'medium',
    })

    expect(withNull).toMatchObject({ userId: 'u1', description: null, dueAt: null })
    expect(omitted).toMatchObject({ userId: 'u2', description: null, dueAt: null })

    const rows = await db.select().from(schema.task)
    expect(rows.map((row) => row.userId).sort()).toEqual(['u1', 'u2'])
  })
})
