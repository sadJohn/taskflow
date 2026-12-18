import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Client } from 'pg'

export interface LocalMigration {
  name: string
  hash: string
}

export interface AppliedMigration {
  name: string | null
  hash: string
  appliedAt: Date | null
}

export interface MigrationStatus {
  local: LocalMigration[]
  applied: AppliedMigration[]
  pending: string[]
  missing: string[]
  drifted: string[]
}

interface AppliedRow {
  name: string | null
  hash: string
  applied_at: Date | null
}

export function compareMigrationStatus(
  local: readonly LocalMigration[],
  applied: readonly AppliedMigration[],
): MigrationStatus {
  const appliedByName = new Map<string, AppliedMigration>()
  for (const migration of applied) {
    if (migration.name) {
      appliedByName.set(migration.name, migration)
    }
  }
  const localNames = new Set(local.map((migration) => migration.name))

  return {
    local: [...local],
    applied: [...applied],
    pending: local
      .filter((migration) => !appliedByName.has(migration.name))
      .map((migration) => migration.name),
    missing: applied
      .filter((migration) => migration.name !== null && !localNames.has(migration.name))
      .map((migration) => migration.name as string),
    drifted: local
      .filter((migration) => {
        const appliedMigration = appliedByName.get(migration.name)
        return appliedMigration !== undefined && appliedMigration.hash !== migration.hash
      })
      .map((migration) => migration.name),
  }
}

function readLocalMigrations(migrationsFolder: string): LocalMigration[] {
  const names = readdirSync(migrationsFolder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()

  const migrations: LocalMigration[] = []
  for (const name of names) {
    const migrationPath = join(migrationsFolder, name, 'migration.sql')
    if (!existsSync(migrationPath)) {
      continue
    }
    const sql = readFileSync(migrationPath, 'utf8')
    migrations.push({
      name,
      hash: createHash('sha256').update(sql).digest('hex'),
    })
  }
  return migrations
}

function isMissingMigrationTableError(error: unknown): boolean {
  const code = (error as { code?: unknown }).code
  return code === '42P01' || code === '3F000'
}

export async function getMigrationStatus(
  connectionString: string,
  migrationsFolder: string,
): Promise<MigrationStatus> {
  const local = readLocalMigrations(migrationsFolder)
  const client = new Client({ connectionString })
  await client.connect()
  let applied: AppliedMigration[] = []
  try {
    try {
      const result = await client.query<AppliedRow>(
        'SELECT name, hash, applied_at FROM drizzle.__drizzle_migrations ORDER BY id',
      )
      applied = result.rows.map((row) => ({
        name: row.name,
        hash: row.hash,
        appliedAt: row.applied_at,
      }))
    } catch (error) {
      if (!isMissingMigrationTableError(error)) {
        throw error
      }
    }
  } finally {
    await client.end()
  }
  return compareMigrationStatus(local, applied)
}

function printStatus(status: MigrationStatus): void {
  const appliedByName = new Map<string, AppliedMigration>()
  for (const migration of status.applied) {
    if (migration.name) {
      appliedByName.set(migration.name, migration)
    }
  }

  for (const migration of status.local) {
    const appliedMigration = appliedByName.get(migration.name)
    if (appliedMigration) {
      const appliedAt = appliedMigration.appliedAt?.toISOString() ?? '-'
      process.stdout.write(`[x] ${migration.name} 已应用 (${appliedAt})\n`)
    } else {
      process.stdout.write(`[ ] ${migration.name} 待执行\n`)
    }
  }
  for (const name of status.missing) {
    process.stdout.write(`[!] ${name} 数据库存在但本地缺失\n`)
  }
  for (const name of status.drifted) {
    process.stdout.write(`[!] ${name} 已应用但 migration.sql 内容已变化\n`)
  }
  process.stdout.write(
    `本地 ${status.local.length} 个，已应用 ${status.applied.length} 个，待执行 ${status.pending.length} 个\n`,
  )

  if (status.pending.length > 0 || status.missing.length > 0 || status.drifted.length > 0) {
    process.exitCode = 1
  }
}

async function main(): Promise<void> {
  const envPath = fileURLToPath(new URL('../../../.env', import.meta.url))
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath)
  }
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error('缺少 DATABASE_URL，请在环境变量中配置数据库连接地址。')
  }
  const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url))
  const status = await getMigrationStatus(connectionString, migrationsFolder)
  printStatus(status)
}

const entry = process.argv[1]
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}
