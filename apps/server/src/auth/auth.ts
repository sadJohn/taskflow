import { schema } from '@repo/db'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { env } from '../config/env.js'
import { databaseClient } from '../database/database.client.js'

export const auth = betterAuth({
  database: drizzleAdapter(databaseClient.db, {
    provider: 'pg',
    schema,
  }),
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
})
