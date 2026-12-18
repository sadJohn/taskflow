import { describe, expect, it } from 'vitest'
import {
  resolveDefaultCookieAttributes,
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
