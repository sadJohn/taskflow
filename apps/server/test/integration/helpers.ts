import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Redis } from 'ioredis'
import { Client } from 'pg'
import type { DashboardCacheService } from '../../src/modules/cache/dashboard-cache.service.js'

const envPath = fileURLToPath(new URL('../../../../.env', import.meta.url))

function assertTestDatabaseName(name: string): void {
  if (!/^[a-z0-9_]+_test$/.test(name)) {
    throw new Error(`拒绝使用非测试数据库 "${name}"：TEST_DATABASE_URL 的数据库名必须以 _test 结尾`)
  }
}

export function resolveScopedTestDatabaseUrl(rawUrl: string | undefined, scope: string): string {
  if (!rawUrl) {
    throw new Error('缺少 TEST_DATABASE_URL，请配置独立测试数据库（数据库名需以 _test 结尾）')
  }

  const url = new URL(rawUrl)
  const baseName = url.pathname.replace(/^\//, '')
  assertTestDatabaseName(baseName)
  url.pathname = `/${baseName.slice(0, -'_test'.length)}_${scope}_test`
  return url.toString()
}

export function resolveScopedTestRedisUrl(rawUrl: string | undefined, dbIndex: number): string {
  if (!rawUrl) {
    throw new Error(
      '缺少 REDIS_URL，请先启动本地 Redis（docker compose -f docker-compose.dev.yml up -d redis）',
    )
  }
  if (!Number.isInteger(dbIndex) || dbIndex < 1 || dbIndex > 15) {
    throw new Error(`测试 Redis DB 必须为 1-15，收到 ${dbIndex}`)
  }
  const url = new URL(rawUrl)
  url.pathname = `/${dbIndex}`
  return url.toString()
}

export function loadTestRedisUrl(dbIndex: number): string {
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath)
  }
  return resolveScopedTestRedisUrl(process.env.REDIS_URL, dbIndex)
}

export async function clearRedisPrefix(client: Redis, prefix: string): Promise<void> {
  let cursor = '0'
  do {
    const [nextCursor, keys] = await client.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100)
    if (keys.length > 0) {
      await client.del(...keys)
    }
    cursor = nextCursor
  } while (cursor !== '0')
}

export function resolveTasksTestDatabaseUrl(rawUrl: string | undefined): string {
  return resolveScopedTestDatabaseUrl(rawUrl, 'tasks')
}

export function loadScopedTestDatabaseUrl(scope: string): string {
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath)
  }
  return resolveScopedTestDatabaseUrl(process.env.TEST_DATABASE_URL, scope)
}

export function loadTasksTestDatabaseUrl(): string {
  return loadScopedTestDatabaseUrl('tasks')
}

export function loadProjectsTestDatabaseUrl(): string {
  return loadScopedTestDatabaseUrl('projects')
}

export function loadPresenceTestDatabaseUrl(): string {
  return loadScopedTestDatabaseUrl('presence')
}

async function withAdminClient<T>(
  connectionString: string,
  run: (client: Client) => Promise<T>,
): Promise<T> {
  const adminUrl = new URL(connectionString)
  adminUrl.pathname = '/postgres'
  const client = new Client({ connectionString: adminUrl.toString() })
  await client.connect()
  try {
    return await run(client)
  } finally {
    await client.end()
  }
}

function getDatabaseName(connectionString: string): string {
  const name = new URL(connectionString).pathname.replace(/^\//, '')
  assertTestDatabaseName(name)
  return name
}

async function dropTestDatabase(connectionString: string): Promise<void> {
  const name = getDatabaseName(connectionString)
  await withAdminClient(connectionString, (client) =>
    client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`),
  )
}

async function recreateTestDatabase(connectionString: string): Promise<void> {
  const name = getDatabaseName(connectionString)
  await withAdminClient(connectionString, async (client) => {
    await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
    await client.query(`CREATE DATABASE "${name}"`)
  })
}

export async function dropScopedTestDatabase(connectionString: string): Promise<void> {
  await dropTestDatabase(connectionString)
}

export async function recreateScopedTestDatabase(connectionString: string): Promise<void> {
  await recreateTestDatabase(connectionString)
}

export async function dropTasksTestDatabase(connectionString: string): Promise<void> {
  await dropScopedTestDatabase(connectionString)
}

export async function recreateTasksTestDatabase(connectionString: string): Promise<void> {
  await recreateScopedTestDatabase(connectionString)
}

export async function dropProjectsTestDatabase(connectionString: string): Promise<void> {
  await dropScopedTestDatabase(connectionString)
}

export async function recreateProjectsTestDatabase(connectionString: string): Promise<void> {
  await recreateScopedTestDatabase(connectionString)
}

export async function dropPresenceTestDatabase(connectionString: string): Promise<void> {
  await dropScopedTestDatabase(connectionString)
}

export async function recreatePresenceTestDatabase(connectionString: string): Promise<void> {
  await recreateScopedTestDatabase(connectionString)
}

/** 集成测试中透传读写的仪表盘缓存替身：不访问 Redis，直接执行 loader */
export function createDashboardCacheStub(): DashboardCacheService {
  return {
    getOrSet: async <T>(
      _userId: string,
      _scope: string,
      _suffix: string,
      loader: () => Promise<T>,
    ) => loader(),
    invalidateUsers: async () => undefined,
  } as unknown as DashboardCacheService
}
