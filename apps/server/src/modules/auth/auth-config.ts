import type { BetterAuthRateLimitOptions } from 'better-auth'

export const AUTH_SIGN_IN_RATE_LIMIT = { window: 60, max: 5 } as const
export const AUTH_SIGN_UP_RATE_LIMIT = { window: 60, max: 3 } as const
export const AUTH_CHANGE_PASSWORD_RATE_LIMIT = { window: 60, max: 5 } as const
export const AUTH_SOCIAL_SIGN_IN_RATE_LIMIT = { window: 60, max: 10 } as const

export function resolveAuthRateLimitOptions(): BetterAuthRateLimitOptions {
  return {
    // 显式启用：Better Auth 默认仅在生产环境开启限流
    enabled: true,
    // 单实例内存计数；多实例共享限流状态时再引入 secondaryStorage / Redis
    storage: 'memory',
    window: 10,
    max: 100,
    customRules: {
      '/sign-in/email': { ...AUTH_SIGN_IN_RATE_LIMIT },
      '/sign-up/email': { ...AUTH_SIGN_UP_RATE_LIMIT },
      '/change-password': { ...AUTH_CHANGE_PASSWORD_RATE_LIMIT },
      '/sign-in/social': { ...AUTH_SOCIAL_SIGN_IN_RATE_LIMIT },
    },
  }
}

export interface AuthCookieAttributes {
  httpOnly: true
  sameSite: 'lax'
  secure: boolean
  path: '/'
}

/**
 * 可信来源 = Better Auth 自身来源 + CORS_ORIGINS 允许的前端来源。
 * 统一转成 origin 并去重，避免尾斜杠或重复配置导致 Origin 校验失败。
 */
export function resolveTrustedOrigins(baseUrl: string, corsOrigins: readonly string[]): string[] {
  const origins = [baseUrl, ...corsOrigins].map((value) => new URL(value).origin)
  return [...new Set(origins)]
}

/** Cookie 安全属性：始终 httpOnly + sameSite=lax，secure 跟随 BETTER_AUTH_URL 是否 HTTPS，与 __Secure- 前缀保持一致。 */
export function resolveDefaultCookieAttributes(baseUrl: string): AuthCookieAttributes {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: new URL(baseUrl).protocol === 'https:',
    path: '/',
  }
}

export interface GithubProviderEnv {
  GITHUB_CLIENT_ID?: string
  GITHUB_CLIENT_SECRET?: string
}

export function resolveGithubProvider(
  env: GithubProviderEnv,
): { github: { clientId: string; clientSecret: string } } | undefined {
  const { GITHUB_CLIENT_ID: clientId, GITHUB_CLIENT_SECRET: clientSecret } = env
  if (!clientId || !clientSecret) return undefined
  return { github: { clientId, clientSecret } }
}

export function resolveSessionCookieName(baseUrl: string): string {
  return resolveDefaultCookieAttributes(baseUrl).secure
    ? '__Secure-better-auth.session_token'
    : 'better-auth.session_token'
}

export function buildExpiredSessionCookie(baseUrl: string): string {
  const cookie = `${resolveSessionCookieName(baseUrl)}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax`
  return resolveDefaultCookieAttributes(baseUrl).secure ? `${cookie}; Secure` : cookie
}
