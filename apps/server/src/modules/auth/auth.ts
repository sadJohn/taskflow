import { schema } from '@repo/db'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
// 已通过 drizzleAdapter 提供完整适配器，使用 minimal 入口避免加载时初始化 Kysely
import { betterAuth } from 'better-auth/minimal'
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
