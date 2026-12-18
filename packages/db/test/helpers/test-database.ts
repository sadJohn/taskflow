import { Client } from 'pg'
import { resolveTestDatabaseUrl } from './test-env.js'

export function withDatabaseName(baseUrl: string, databaseName: string): string {
  const url = new URL(baseUrl)
  url.pathname = `/${databaseName}`
  return resolveTestDatabaseUrl(url.toString())
}

function getDatabaseName(connectionString: string): string {
  resolveTestDatabaseUrl(connectionString)
  return new URL(connectionString).pathname.replace(/^\//, '')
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

export async function dropTestDatabase(connectionString: string): Promise<void> {
  const name = getDatabaseName(connectionString)
  await withAdminClient(connectionString, (client) =>
    client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`),
  )
}

export async function recreateTestDatabase(connectionString: string): Promise<void> {
  const name = getDatabaseName(connectionString)
  await withAdminClient(connectionString, async (client) => {
    await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
    await client.query(`CREATE DATABASE "${name}"`)
  })
}
