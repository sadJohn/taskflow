import { describe, expect, it } from 'vitest'
import {
  AUTH_CHANGE_PASSWORD_RATE_LIMIT,
  AUTH_SIGN_IN_RATE_LIMIT,
  AUTH_SIGN_UP_RATE_LIMIT,
  AUTH_SOCIAL_SIGN_IN_RATE_LIMIT,
  buildExpiredSessionCookie,
  resolveAuthRateLimitOptions,
  resolveDefaultCookieAttributes,
  resolveGithubProvider,
  resolveTrustedOrigins,
} from '../../../src/modules/auth/auth-config.js'

describe('resolveTrustedOrigins', () => {
  it('包含 baseURL 来源并追加 CORS_ORIGINS 来源', () => {
    expect(resolveTrustedOrigins('http://localhost:3000', ['http://localhost:5173'])).toEqual([
      'http://localhost:3000',
      'http://localhost:5173',
    ])
  })

  it('规范化尾斜杠并去重，保持首次出现顺序', () => {
    expect(
      resolveTrustedOrigins('http://localhost:3000/', [
        'http://localhost:3000',
        'http://localhost:5173/',
        'http://localhost:5173',
      ]),
    ).toEqual(['http://localhost:3000', 'http://localhost:5173'])
  })

  it('未配置 CORS_ORIGINS 时仅信任 baseURL 来源', () => {
    expect(resolveTrustedOrigins('http://localhost:3000', [])).toEqual(['http://localhost:3000'])
  })
})

describe('resolveDefaultCookieAttributes', () => {
  it('非 HTTPS 来源关闭 secure，统一 httpOnly + sameSite=lax', () => {
    expect(resolveDefaultCookieAttributes('http://localhost:3000')).toEqual({
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      path: '/',
    })
  })

  it('HTTPS 来源开启 secure', () => {
    expect(resolveDefaultCookieAttributes('https://api.example.com')).toEqual({
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      path: '/',
    })
  })
})

describe('buildExpiredSessionCookie', () => {
  it('生成过期会话 Cookie，HTTPS 使用 __Secure- 前缀', () => {
    expect(buildExpiredSessionCookie('http://localhost:3000')).toBe(
      'better-auth.session_token=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax',
    )
    expect(buildExpiredSessionCookie('https://app.example.com')).toBe(
      '__Secure-better-auth.session_token=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure',
    )
  })
})

describe('resolveAuthRateLimitOptions', () => {
  it('显式启用内存限流并配置默认窗口', () => {
    const options = resolveAuthRateLimitOptions()
    expect(options.enabled).toBe(true)
    expect(options.storage).toBe('memory')
    expect(options.window).toBe(10)
    expect(options.max).toBe(100)
  })

  it('为登录与注册接口配置更严格的自定义规则', () => {
    const options = resolveAuthRateLimitOptions()
    expect(options.customRules).toEqual({
      '/sign-in/email': { window: 60, max: 5 },
      '/sign-up/email': { window: 60, max: 3 },
      '/change-password': { window: 60, max: 5 },
      '/sign-in/social': { window: 60, max: 10 },
    })
    expect(AUTH_SIGN_IN_RATE_LIMIT).toEqual({ window: 60, max: 5 })
    expect(AUTH_SIGN_UP_RATE_LIMIT).toEqual({ window: 60, max: 3 })
    expect(AUTH_CHANGE_PASSWORD_RATE_LIMIT).toEqual({ window: 60, max: 5 })
    expect(AUTH_SOCIAL_SIGN_IN_RATE_LIMIT).toEqual({ window: 60, max: 10 })
  })

  it('每次调用返回独立对象，避免调用方修改污染后续配置', () => {
    const first = resolveAuthRateLimitOptions()
    const second = resolveAuthRateLimitOptions()
    expect(first).not.toBe(second)
    expect(first.customRules).not.toBe(second.customRules)
  })
})

describe('resolveGithubProvider', () => {
  it('同时配置 clientId 与 clientSecret 时返回 github provider', () => {
    expect(
      resolveGithubProvider({ GITHUB_CLIENT_ID: 'id', GITHUB_CLIENT_SECRET: 'secret' }),
    ).toEqual({
      github: { clientId: 'id', clientSecret: 'secret' },
    })
  })

  it('缺少任一配置时返回 undefined', () => {
    expect(resolveGithubProvider({ GITHUB_CLIENT_ID: 'id' })).toBeUndefined()
    expect(resolveGithubProvider({ GITHUB_CLIENT_SECRET: 'secret' })).toBeUndefined()
    expect(resolveGithubProvider({})).toBeUndefined()
  })
})
