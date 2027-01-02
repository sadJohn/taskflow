import { describe, expect, it } from 'vitest'
import { DASHBOARD_DEFAULT_TREND_DAYS, dashboardQuerySchema } from '../../src/schemas/dashboard.js'
import { isValidTimeZone } from '../../src/utils/timezone.js'

describe('isValidTimeZone', () => {
  it('接受合法 IANA 时区与 UTC，拒绝非法时区', () => {
    expect(isValidTimeZone('Asia/Shanghai')).toBe(true)
    expect(isValidTimeZone('UTC')).toBe(true)
    expect(isValidTimeZone('Mars/Base')).toBe(false)
    expect(isValidTimeZone('')).toBe(false)
  })
})

describe('dashboardQuerySchema', () => {
  it('空查询默认 UTC 与 7 天趋势', () => {
    expect(dashboardQuerySchema.parse({})).toEqual({
      timezone: 'UTC',
      trendDays: DASHBOARD_DEFAULT_TREND_DAYS,
    })
  })

  it('query string 中的 trendDays 转为数字，并裁剪时区空白', () => {
    expect(dashboardQuerySchema.parse({ timezone: ' Asia/Shanghai ', trendDays: '30' })).toEqual({
      timezone: 'Asia/Shanghai',
      trendDays: 30,
    })
  })

  it('拒绝非法时区与越界 trendDays', () => {
    expect(dashboardQuerySchema.safeParse({ timezone: 'Not/AZone' }).success).toBe(false)
    expect(dashboardQuerySchema.safeParse({ trendDays: '6' }).success).toBe(false)
    expect(dashboardQuerySchema.safeParse({ trendDays: '31' }).success).toBe(false)
    expect(dashboardQuerySchema.safeParse({ trendDays: '7.5' }).success).toBe(false)
  })
})
