import { createDatabase } from '@repo/db'
import { env } from '../config/env.js'

export const databaseClient = createDatabase(env.DATABASE_URL)

export type DatabaseClient = typeof databaseClient
export type Database = DatabaseClient['db']
