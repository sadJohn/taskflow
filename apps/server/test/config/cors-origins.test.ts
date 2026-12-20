import { describe, expect, it } from 'vitest'
import { resolveAllowedCorsOrigin } from '../../src/config/cors.js'
import { normalizeCorsOrigins } from '../../src/config/cors-origins.js'

describe('normalizeCorsOrigins', () => {
  it('拆分、去空白、规范化 origin 并去重', () => {
    expect(
      normalizeCorsOrigins(
        ' http://localhost:5173/ , https://app.example.com , http://localhost:5173 ',
      ),
    ).toEqual(['http://localhost:5173', 'https://app.example.com'])
  })

  it('空字符串返回空数组', () => {
    expect(normalizeCorsOrigins('  ')).toEqual([])
  })

  it('拒绝非法来源', () => {
    expect(() => normalizeCorsOrigins('localhost:5173')).toThrow(/CORS_ORIGINS/)
    expect(() => normalizeCorsOrigins('ftp://example.com')).toThrow(/CORS_ORIGINS/)
  })
})

describe('resolveAllowedCorsOrigin', () => {
  it('配置了 CORS_ORIGINS 白名单时返回规范化来源列表', () => {
    expect(
      resolveAllowedCorsOrigin({
        corsOrigins: ['http://localhost:5173'],
        nodeEnv: 'production',
      }),
    ).toEqual(['http://localhost:5173'])
  })

  it('白名单为空时开发 / 测试放行所有，生产环境默认关闭', () => {
    expect(resolveAllowedCorsOrigin({ corsOrigins: [], nodeEnv: 'development' })).toBe(true)
    expect(resolveAllowedCorsOrigin({ corsOrigins: [], nodeEnv: 'test' })).toBe(true)
    expect(resolveAllowedCorsOrigin({ corsOrigins: [], nodeEnv: 'production' })).toBe(false)
  })
})
