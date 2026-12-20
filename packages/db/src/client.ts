import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'

export function createDatabase(connectionString: string) {
  const pool = new Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
  })

  const db = drizzle({ client: pool })

  return {
    db,
    pool,
  }
}

export type Database = ReturnType<typeof createDatabase>['db']
export type DbTransaction = Parameters<Parameters<Database['transaction']>[0]>[0]
export type DbExecutor = Database | DbTransaction
