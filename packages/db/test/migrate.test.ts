import { mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { sql } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { createDatabase } from '../src/client.js'
import { isMainModule, runMigrations } from '../src/migrate.js'
import {
  dropTestDatabase,
  recreateTestDatabase,
  withDatabaseName,
} from './helpers/test-database.js'
import { getTestDatabaseUrl } from './helpers/test-env.js'

const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url))
const migrateDbUrl = withDatabaseName(getTestDatabaseUrl(), 'taskflow_migrate_test')

async function countAppliedMigrations(): Promise<number> {
  const { db, pool } = createDatabase(migrateDbUrl)
  try {
    const result = await db.execute(
      sql`SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations`,
    )
    const parsed = Array.isArray(result) ? result[0] : result
    return Number((parsed as unknown as { rows: Array<{ count: number }> }).rows[0]?.count ?? 0)
  } finally {
    await pool.end()
  }
}

describe('isMainModule', () => {
  it('识别经符号链接调用与直接调用的入口路径', () => {
    const dir = mkdtempSync(join(tmpdir(), 'taskflow-migrate-entry-'))
    try {
      const realFile = join(dir, 'migrate.js')
      writeFileSync(realFile, '')
      const linkFile = join(dir, 'migrate-link.js')
      symlinkSync(realFile, linkFile)
      const moduleUrl = pathToFileURL(realFile).href

      expect(isMainModule(linkFile, moduleUrl)).toBe(true)
      expect(isMainModule(realFile, moduleUrl)).toBe(true)
      expect(isMainModule(join(dir, 'other.js'), moduleUrl)).toBe(false)
      expect(isMainModule(undefined, moduleUrl)).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('runMigrations', () => {
  it('在新库执行全量迁移', async () => {
    await recreateTestDatabase(migrateDbUrl)
    await runMigrations({ connectionString: migrateDbUrl, migrationsFolder: migrationsFolder })

    const localCount = readdirSync(migrationsFolder, { withFileTypes: true }).filter((entry) =>
      entry.isDirectory(),
    ).length
    expect(await countAppliedMigrations()).toBe(localCount)

    const { db, pool } = createDatabase(migrateDbUrl)
    try {
      const result = await db.execute(sql`SELECT to_regclass('public."user"') AS table_name`)
      const parsed = Array.isArray(result) ? result[0] : result
      expect(
        (parsed as unknown as { rows: Array<{ table_name: string | null }> }).rows[0]?.table_name,
      ).toBe('"user"')
    } finally {
      await pool.end()
    }
  })

  it('重复执行不报错且不重复应用，保留已有数据', async () => {
    const before = await countAppliedMigrations()
    const { db, pool } = createDatabase(migrateDbUrl)
    try {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS migration_marker (id integer PRIMARY KEY)`)
      await db.execute(sql`INSERT INTO migration_marker (id) VALUES (1) ON CONFLICT DO NOTHING`)
    } finally {
      await pool.end()
    }

    await runMigrations({ connectionString: migrateDbUrl, migrationsFolder: migrationsFolder })
    expect(await countAppliedMigrations()).toBe(before)

    const { db: verifyDb, pool: verifyPool } = createDatabase(migrateDbUrl)
    try {
      const result = await verifyDb.execute(
        sql`SELECT count(*)::int AS count FROM migration_marker`,
      )
      const parsed = Array.isArray(result) ? result[0] : result
      expect((parsed as unknown as { rows: Array<{ count: number }> }).rows[0]?.count).toBe(1)
    } finally {
      await verifyPool.end()
    }
  })
})

afterAll(async () => {
  await dropTestDatabase(migrateDbUrl)
})
