import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { createDatabase } from './client.js'

// pnpm deploy 后 @repo/db 在 node_modules 中是符号链接，Node 对 import.meta.url 取 realpath
// 而 process.argv[1] 保留符号链接路径，需两侧都取 realpath 再比较，否则入口不会被识别
export function isMainModule(entry: string | undefined, moduleUrl: string): boolean {
  if (entry === undefined) {
    return false
  }
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(moduleUrl))
  } catch {
    return false
  }
}

export interface RunMigrationsOptions {
  connectionString: string
  migrationsFolder: string
}

export async function runMigrations(options: RunMigrationsOptions): Promise<void> {
  // 迁移包含建索引等 DDL，耗时可能超过业务默认的 5s 语句超时，迁移连接不做语句与事务空闲超时限制
  const { db, pool } = createDatabase(options.connectionString, {
    statementTimeoutMs: false,
    idleInTransactionTimeoutMs: false,
  })
  try {
    await migrate(db, { migrationsFolder: options.migrationsFolder })
  } finally {
    await pool.end()
  }
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error('缺少 DATABASE_URL，无法执行数据库迁移')
  }
  const migrationsFolder =
    process.env.MIGRATIONS_FOLDER ?? fileURLToPath(new URL('../drizzle', import.meta.url))
  await runMigrations({ connectionString, migrationsFolder })
  process.stdout.write(`[migrate] 迁移完成: ${migrationsFolder}\n`)
}

const entry = process.argv[1]
if (isMainModule(entry, import.meta.url)) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}
