import { createDatabase } from '@repo/db'
import { env } from '../../config/env.js'

export const { db, pool } = createDatabase(env.DATABASE_URL, {
  max: env.DB_POOL_MAX,
  min: env.DB_POOL_MIN,
})
