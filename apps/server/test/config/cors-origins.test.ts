import { describe, expect, it } from 'vitest'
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
