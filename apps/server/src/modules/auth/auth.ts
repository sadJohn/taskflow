import { schema } from '@repo/db'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { env } from '../../config/env.js'
import { db } from '../database/database.client.js'
import {
  resolveAuthRateLimitOptions,
  resolveDefaultCookieAttributes,
  resolveGithubProvider,
  resolveTrustedOrigins,
} from './auth-config.js'

const socialProviders = resolveGithubProvider(env)

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema,
  }),
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  trustedOrigins: resolveTrustedOrigins(env.BETTER_AUTH_URL, env.CORS_ORIGINS),
  emailAndPassword: {
    enabled: true,
  },
  ...(socialProviders ? { socialProviders } : {}),
  rateLimit: resolveAuthRateLimitOptions(),
  advanced: {
    defaultCookieAttributes: resolveDefaultCookieAttributes(env.BETTER_AUTH_URL),
  },
})
