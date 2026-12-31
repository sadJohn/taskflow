import { fileURLToPath } from 'node:url'
import { HttpStatus } from '@nestjs/common'
import { createDatabase, schema } from '@repo/db'
import { ErrorCode, MessageKey } from '@repo/shared'
import { eq, sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseTransactionService } from '../../src/modules/database/database-transaction.service.js'
import { IdempotencyRepository } from '../../src/modules/idempotency/idempotency.repository.js'
import { IdempotencyService } from '../../src/modules/idempotency/idempotency.service.js'
import { IdempotencyCleanupService } from '../../src/modules/schedules/idempotency-cleanup/idempotency-cleanup.service.js'
import {
  dropScopedTestDatabase,
  loadScopedTestDatabaseUrl,
  recreateScopedTestDatabase,
} from './helpers.js'

const databaseUrl = loadScopedTestDatabaseUrl('idempotency')
const { db, pool } = createDatabase(databaseUrl)
const repository = new IdempotencyRepository(db)
const service = new IdempotencyService(repository, new DatabaseTransactionService(db))
const cleanupService = new IdempotencyCleanupService(repository)

beforeAll(async () => {
  await recreateScopedTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE TABLE "idempotency_key", "activity", "comment", "task", "project_member", "project", "user" RESTART IDENTITY CASCADE`,
  )
  await db.insert(schema.user).values([
    { id: 'u1', name: 'User 1', email: 'u1@example.com' },
    { id: 'u2', name: 'User 2', email: 'u2@example.com' },
  ])
})

afterAll(async () => {
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('IdempotencyService 集成', () => {
  it('同 key 同请求只执行一次并重放结果', async () => {
    let calls = 0
    const run = async () => {
      calls += 1
      return { id: 'r1', createdAt: '2026-12-20T10:00:00.000Z' }
    }
    const params = {
      userId: 'u1',
      scope: 'task.create' as const,
      key: 'k1',
      request: { title: '任务', priority: 'medium' },
      run,
    }

    const first = await service.execute(params)
    const second = await service.execute(params)

    expect(first.replayed).toBe(false)
    expect(second.replayed).toBe(true)
    expect(calls).toBe(1)
    expect(second.value).toEqual(first.value)

    const rows = await db.select().from(schema.idempotencyKey)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.responseData).toEqual(first.value)
  })

  it('同 key 不同请求返回 409 且不执行', async () => {
    let calls = 0
    const run = async () => {
      calls += 1
      return { id: 'r1' }
    }
    await service.execute({
      userId: 'u1',
      scope: 'task.create',
      key: 'k1',
      request: { title: '任务', priority: 'medium' },
      run,
    })

    await expect(
      service.execute({
        userId: 'u1',
        scope: 'task.create',
        key: 'k1',
        request: { title: '不同' },
        run,
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.IdempotencyKeyConflict,
      messageKey: MessageKey.IdempotencyKeyConflict,
      status: HttpStatus.CONFLICT,
    })
    expect(calls).toBe(1)
  })

  it('同 key 并发提交只执行一次', async () => {
    let calls = 0
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const run = async () => {
      calls += 1
      await gate
      return { id: 'r1', createdAt: '2026-12-20T10:00:00.000Z' }
    }
    const params = {
      userId: 'u1',
      scope: 'task.create' as const,
      key: 'k1',
      request: { title: '任务' },
      run,
    }

    const first = service.execute(params)
    const second = service.execute(params)
    await vi.waitFor(() => expect(calls).toBe(1))
    release()
    const results = await Promise.all([first, second])

    expect(calls).toBe(1)
    expect(results[0]?.value).toEqual(results[1]?.value)
    expect([results[0]?.replayed, results[1]?.replayed].sort()).toEqual([false, true])
  })

  it('执行失败回滚后同 key 可重试', async () => {
    let calls = 0
    const failingRun = async () => {
      calls += 1
      throw new Error('业务执行失败')
    }
    await expect(
      service.execute({
        userId: 'u1',
        scope: 'task.create',
        key: 'k1',
        request: { title: '任务' },
        run: failingRun,
      }),
    ).rejects.toThrow('业务执行失败')
    expect(await db.select().from(schema.idempotencyKey)).toHaveLength(0)

    const result = await service.execute({
      userId: 'u1',
      scope: 'task.create',
      key: 'k1',
      request: { title: '任务' },
      run: async () => {
        calls += 1
        return { id: 'r2' }
      },
    })
    expect(result.replayed).toBe(false)
    expect(calls).toBe(2)
    expect(await db.select().from(schema.idempotencyKey)).toHaveLength(1)
  })

  it('不同用户与作用域互相隔离', async () => {
    let calls = 0
    const run = async () => {
      calls += 1
      return { id: `r${calls}` }
    }

    const a = await service.execute({
      userId: 'u1',
      scope: 'task.create',
      key: 'k1',
      request: { title: '任务' },
      run,
    })
    const b = await service.execute({
      userId: 'u2',
      scope: 'task.create',
      key: 'k1',
      request: { title: '任务' },
      run,
    })
    const c = await service.execute({
      userId: 'u1',
      scope: 'project.create',
      key: 'k1',
      request: { title: '任务' },
      run,
    })

    expect(calls).toBe(3)
    expect(a.replayed).toBe(false)
    expect(b.replayed).toBe(false)
    expect(c.replayed).toBe(false)
    expect(
      await db.select().from(schema.idempotencyKey).where(eq(schema.idempotencyKey.key, 'k1')),
    ).toHaveLength(3)
  })

  it('清理任务只删除超过 7 天的幂等记录', async () => {
    const now = new Date('2026-12-20T12:00:00.000Z')
    const oldCreatedAt = new Date(now.getTime() - 8 * 86_400_000)
    const recentCreatedAt = new Date(now.getTime() - 3 * 86_400_000)
    await db.insert(schema.idempotencyKey).values([
      {
        id: 'old-1',
        userId: 'u1',
        scope: 'task.create',
        key: 'old-key',
        requestHash: 'hash-old',
        createdAt: oldCreatedAt,
      },
      {
        id: 'recent-1',
        userId: 'u1',
        scope: 'task.create',
        key: 'recent-key',
        requestHash: 'hash-recent',
        createdAt: recentCreatedAt,
      },
    ])

    await expect(cleanupService.run(now)).resolves.toEqual({ deleted: 1 })
    const rows = await db.select().from(schema.idempotencyKey)
    expect(rows.map((row) => row.id)).toEqual(['recent-1'])
  })
})
