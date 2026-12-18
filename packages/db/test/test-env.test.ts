import { describe, expect, it } from 'vitest'
import { resolveTestDatabaseUrl } from './helpers/test-env.js'

describe('resolveTestDatabaseUrl', () => {
  it('缺少 TEST_DATABASE_URL 时抛出明确错误', () => {
    expect(() => resolveTestDatabaseUrl(undefined)).toThrow(/缺少 TEST_DATABASE_URL/)
  })

  it('数据库名不以 _test 结尾或含非法字符时拒绝', () => {
    expect(() => resolveTestDatabaseUrl('postgresql://u:p@localhost:5432/taskflow')).toThrow(
      /以 _test 结尾/,
    )
    expect(() => resolveTestDatabaseUrl('postgresql://u:p@localhost:5432/bad-name_test')).toThrow(
      /以 _test 结尾/,
    )
  })

  it('合法测试库 URL 原样返回', () => {
    const url = 'postgresql://u:p@localhost:5432/taskflow_test'
    expect(resolveTestDatabaseUrl(url)).toBe(url)
  })
})
