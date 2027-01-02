import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { eq, sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createDatabase } from '../src/client.js'
import { user } from '../src/schema/index.js'
import {
  dropTestDatabase,
  recreateTestDatabase,
  withDatabaseName,
} from './helpers/test-database.js'
import { getTestDatabaseUrl } from './helpers/test-env.js'

const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url))
// 测试库由 globalSetup 重建并迁移
const { db, pool } = createDatabase(getTestDatabaseUrl())

function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) {
    return (result[0] as { rows?: T[] } | undefined)?.rows ?? []
  }
  return (result as { rows: T[] }).rows
}

beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE TABLE "notification", "task", "user", "session", "account", "verification" RESTART IDENTITY CASCADE`,
  )
})

afterAll(async () => {
  await pool.end()
})

describe('createDatabase 连接池超时配置', () => {
  it('默认限制语句与事务空闲超时', async () => {
    const database = createDatabase(getTestDatabaseUrl())
    try {
      expect(database.pool.options.statement_timeout).toBe(5_000)
      expect(database.pool.options.idle_in_transaction_session_timeout).toBe(10_000)
    } finally {
      await database.pool.end()
    }
  })

  it('支持覆盖或关闭超时配置', async () => {
    const database = createDatabase(getTestDatabaseUrl(), {
      statementTimeoutMs: false,
      idleInTransactionTimeoutMs: 30_000,
    })
    try {
      expect(database.pool.options.statement_timeout).toBe(false)
      expect(database.pool.options.idle_in_transaction_session_timeout).toBe(30_000)
    } finally {
      await database.pool.end()
    }
  })
})

describe('PostgreSQL 基础能力', () => {
  it('连接数据库并执行基础查询', async () => {
    const result = await db.execute(sql`SELECT 1 AS result`)
    expect(Number(rowsOf<{ result: number }>(result)[0]?.result)).toBe(1)
  })

  it('插入并查询用户数据', async () => {
    await db.insert(user).values({ id: 'u1', name: 'Alice', email: 'alice@example.com' })
    const rows = await db.select().from(user).where(eq(user.id, 'u1'))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: 'u1', name: 'Alice', email: 'alice@example.com' })
  })

  it('唯一约束冲突时错误可被捕获', async () => {
    await db.insert(user).values({ id: 'u1', name: 'Alice', email: 'dup@example.com' })
    await expect(
      db.insert(user).values({ id: 'u2', name: 'Bob', email: 'dup@example.com' }),
    ).rejects.toMatchObject({ cause: { code: '23505' } })
  })

  it('事务回滚不保留数据，提交后数据可见', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.insert(user).values({ id: 'u-rb', name: 'Rollback', email: 'rb@example.com' })
        throw new Error('force rollback')
      }),
    ).rejects.toThrow('force rollback')
    expect(await db.select().from(user).where(eq(user.id, 'u-rb'))).toHaveLength(0)

    await db.transaction(async (tx) => {
      await tx.insert(user).values({ id: 'u-ok', name: 'Commit', email: 'ok@example.com' })
    })
    expect(await db.select().from(user).where(eq(user.id, 'u-ok'))).toHaveLength(1)
  })

  it('全新数据库通过迁移初始化出认证表与迁移记录', async () => {
    const tables = await db.execute(
      sql`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
    )
    expect(
      rowsOf<{ table_name: string }>(tables)
        .map((row) => String(row.table_name))
        .sort(),
    ).toEqual([
      'account',
      'activity',
      'ai_conversation',
      'ai_knowledge_chunk',
      'ai_knowledge_document',
      'ai_message',
      'comment',
      'idempotency_key',
      'notification',
      'notification_outbox',
      'organization',
      'organization_invitation',
      'organization_member',
      'project',
      'project_member',
      'session',
      'task',
      'task_attachment',
      'user',
      'verification',
    ])
    const tracking = await db.execute(
      sql`SELECT name FROM drizzle.__drizzle_migrations ORDER BY id`,
    )
    const migrationNames = rowsOf<{ name: string }>(tracking).map((row) => String(row.name))
    expect(migrationNames).toContain('20261218152023_easy_hydra')
    expect(migrationNames).toContain('20261219095304_cold_banshee')
    expect(migrationNames).toContain('20261219121156_true_impossible_man')
    expect(migrationNames).toContain('20261219123917_safe_captain_flint')
    expect(migrationNames).toContain('20261220043124_heavy_old_lace')
    expect(migrationNames).toContain('20261220062414_tense_blink')
    expect(migrationNames).toContain('20261220085717_overjoyed_risque')
    expect(migrationNames).toContain('20261220130722_fresh_gressill')
    expect(migrationNames).toContain('20261228025034_fancy_vance_astro')
    expect(migrationNames).toContain('20261228043341_ai_assistant')
    expect(migrationNames).toContain('20261229015223_notification_cursor_index')
    expect(migrationNames).toContain('20261229081912_task_search_trgm')
    expect(migrationNames).toContain('20270101020128_clammy_silver_sable')
    expect(migrationNames).toContain('20270101024655_activity_cursor_index')
    expect(migrationNames).toContain('20270101131328_faithful_johnny_storm')
    expect(migrationNames).toContain('20270102044919_task_completed_at')
    expect(migrationNames).toContain('20270102064005_organizations')
    expect(migrationNames).toContain('20270102070527_durable_creator_refs')
    expect(migrationNames).toContain('20270102124232_project_member_one_owner')
    expect(migrationNames).toContain('20270102143843_notification_membership_events')
    expect(migrationNames).toHaveLength(22)
  })

  it('重复执行迁移幂等且保留已有数据', async () => {
    await db.insert(user).values({ id: 'u-keep', name: 'Keep', email: 'keep@example.com' })
    await migrate(db, { migrationsFolder })
    expect(await db.select().from(user).where(eq(user.id, 'u-keep'))).toHaveLength(1)
  })

  it('已有数据库可增量应用新迁移并保留数据', async () => {
    const incrementalUrl = withDatabaseName(getTestDatabaseUrl(), 'taskflow_incremental_test')
    await recreateTestDatabase(incrementalUrl)
    const incremental = createDatabase(incrementalUrl)
    const tempFolder = mkdtempSync(join(tmpdir(), 'taskflow-migrations-'))
    try {
      await migrate(incremental.db, { migrationsFolder })
      await incremental.db
        .insert(user)
        .values({ id: 'u-inc', name: 'Inc', email: 'inc@example.com' })

      cpSync(migrationsFolder, tempFolder, { recursive: true })
      mkdirSync(join(tempFolder, '20990101000000_incremental_check'))
      writeFileSync(
        join(tempFolder, '20990101000000_incremental_check', 'migration.sql'),
        'CREATE INDEX "user_name_idx" ON "user" ("name");',
      )
      await migrate(incremental.db, { migrationsFolder: tempFolder })

      expect(await incremental.db.select().from(user).where(eq(user.id, 'u-inc'))).toHaveLength(1)
      const applied = await incremental.db.execute(
        sql`SELECT name FROM drizzle.__drizzle_migrations ORDER BY id`,
      )
      expect(rowsOf<{ name: string }>(applied).map((row) => String(row.name))).toContain(
        '20990101000000_incremental_check',
      )
      const indexes = await incremental.db.execute(
        sql`SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'user_name_idx'`,
      )
      expect(rowsOf(indexes)).toHaveLength(1)
    } finally {
      rmSync(tempFolder, { recursive: true, force: true })
      await incremental.pool.end()
      await dropTestDatabase(incrementalUrl)
    }
  })
})
