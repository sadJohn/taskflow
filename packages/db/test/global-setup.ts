import { fileURLToPath } from 'node:url'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { createDatabase } from '../src/client.js'
import { recreateTestDatabase } from './helpers/test-database.js'
import { getTestDatabaseUrl } from './helpers/test-env.js'

export default async function setup(): Promise<void> {
  const testUrl = getTestDatabaseUrl()
  await recreateTestDatabase(testUrl)

  const { db, pool } = createDatabase(testUrl)
  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)),
    })
  } finally {
    await pool.end()
  }
}
