import { describe, expect, it } from 'vitest'
import {
  DASHBOARD_DEFAULT_TREND_DAYS,
  dashboardSummaryQuerySchema,
  dashboardTrendQuerySchema,
} from '../../src/schemas/dashboard.js'
import { isValidTimeZone } from '../../src/utils/timezone.js'

describe('isValidTimeZone', () => {
  it('接受合法 IANA 时区与 UTC，拒绝非法时区', () => {
    expect(isValidTimeZone('Asia/Shanghai')).toBe(true)
    expect(isValidTimeZone('UTC')).toBe(true)
    expect(isValidTimeZone('Mars/Base')).toBe(false)
    expect(isValidTimeZone('')).toBe(false)
  })
})

describe('dashboardSummaryQuerySchema', () => {
  it('空查询默认 UTC，并裁剪时区空白', () => {
    expect(dashboardSummaryQuerySchema.parse({})).toEqual({ timezone: 'UTC' })
    expect(dashboardSummaryQuerySchema.parse({ timezone: ' Asia/Shanghai ' })).toEqual({
      timezone: 'Asia/Shanghai',
    })
  })

  it('拒绝非法时区', () => {
    expect(dashboardSummaryQuerySchema.safeParse({ timezone: 'Not/AZone' }).success).toBe(false)
  })
})

describe('dashboardTrendQuerySchema', () => {
  it('空查询默认 UTC 与 7 天趋势', () => {
    expect(dashboardTrendQuerySchema.parse({})).toEqual({
      timezone: 'UTC',
      trendDays: DASHBOARD_DEFAULT_TREND_DAYS,
    })
  })

  it('query string 中的 trendDays 转为数字，并裁剪时区空白', () => {
    expect(
      dashboardTrendQuerySchema.parse({ timezone: ' Asia/Shanghai ', trendDays: '30' }),
    ).toEqual({
      timezone: 'Asia/Shanghai',
      trendDays: 30,
    })
  })

  it('拒绝非法时区与越界 trendDays', () => {
    expect(dashboardTrendQuerySchema.safeParse({ timezone: 'Not/AZone' }).success).toBe(false)
    expect(dashboardTrendQuerySchema.safeParse({ trendDays: '6' }).success).toBe(false)
    expect(dashboardTrendQuerySchema.safeParse({ trendDays: '31' }).success).toBe(false)
    expect(dashboardTrendQuerySchema.safeParse({ trendDays: '7.5' }).success).toBe(false)
  })
})
