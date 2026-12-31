import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'

export interface DatabasePoolOptions {
  max?: number
  min?: number
  /** 单条语句超时（毫秒），false 表示不限制，默认 5000 */
  statementTimeoutMs?: number | false
  /** 事务内空闲超时（毫秒），false 表示不限制，默认 10000 */
  idleInTransactionTimeoutMs?: number | false
}

export function createDatabase(connectionString: string, options: DatabasePoolOptions = {}) {
  const idleInTransactionTimeoutMs = options.idleInTransactionTimeoutMs ?? 10_000
  const pool = new Pool({
    connectionString,
    max: options.max ?? 10,
    min: options.min ?? 0,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: options.statementTimeoutMs ?? 5_000,
    // @types/pg 未声明 idle_in_transaction_session_timeout 支持 false，false 时不传，pg 默认即关闭该超时
    ...(idleInTransactionTimeoutMs === false
      ? {}
      : { idle_in_transaction_session_timeout: idleInTransactionTimeoutMs }),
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
