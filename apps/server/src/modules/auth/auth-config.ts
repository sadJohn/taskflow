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
