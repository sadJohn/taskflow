import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Client } from 'pg'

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

export function resolveTasksTestDatabaseUrl(rawUrl: string | undefined): string {
  return resolveScopedTestDatabaseUrl(rawUrl, 'tasks')
}

function loadTestDatabaseUrl(scope: string): string {
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath)
  }
  return resolveScopedTestDatabaseUrl(process.env.TEST_DATABASE_URL, scope)
}

export function loadTasksTestDatabaseUrl(): string {
  return loadTestDatabaseUrl('tasks')
}

export function loadProjectsTestDatabaseUrl(): string {
  return loadTestDatabaseUrl('projects')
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

export async function dropTasksTestDatabase(connectionString: string): Promise<void> {
  await dropTestDatabase(connectionString)
}

export async function recreateTasksTestDatabase(connectionString: string): Promise<void> {
  await recreateTestDatabase(connectionString)
}

export async function dropProjectsTestDatabase(connectionString: string): Promise<void> {
  await dropTestDatabase(connectionString)
}

export async function recreateProjectsTestDatabase(connectionString: string): Promise<void> {
  await recreateTestDatabase(connectionString)
}
