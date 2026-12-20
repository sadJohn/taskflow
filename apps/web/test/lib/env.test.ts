import { describe, expect, it } from 'vitest'
import { resolveApiBaseUrl, resolveGithubAuthEnabled } from '@/lib/env'

describe('resolveApiBaseUrl', () => {
  it('缺省时回退到 http://localhost:3000 并去除末尾斜杠', () => {
    expect(resolveApiBaseUrl(undefined)).toBe('http://localhost:3000')
    expect(resolveApiBaseUrl('http://localhost:4000/')).toBe('http://localhost:4000')
  })

  it('拒绝非法 URL', () => {
    expect(() => resolveApiBaseUrl('not-a-url')).toThrow()
  })
})

describe('resolveGithubAuthEnabled', () => {
  it('仅字符串 true 视为启用', () => {
    expect(resolveGithubAuthEnabled('true')).toBe(true)
    expect(resolveGithubAuthEnabled('false')).toBe(false)
    expect(resolveGithubAuthEnabled(undefined)).toBe(false)
  })
})
