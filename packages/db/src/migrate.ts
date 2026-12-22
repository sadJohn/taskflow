import { fileURLToPath, pathToFileURL } from 'node:url'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { createDatabase } from './client.js'

export interface RunMigrationsOptions {
  connectionString: string
  migrationsFolder: string
}

export async function runMigrations(options: RunMigrationsOptions): Promise<void> {
  const { db, pool } = createDatabase(options.connectionString)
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
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}
