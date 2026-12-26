import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'

export interface DatabasePoolOptions {
  max?: number
  min?: number
}

export function createDatabase(connectionString: string, options: DatabasePoolOptions = {}) {
  const pool = new Pool({
    connectionString,
    max: options.max ?? 10,
    min: options.min ?? 0,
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
