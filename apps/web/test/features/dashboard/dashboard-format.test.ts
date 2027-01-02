import { describe, expect, it } from 'vitest'
import {
  formatTrendDateFull,
  formatTrendDateShort,
  getDueUrgency,
  resolveBrowserTimezone,
} from '@/features/dashboard/dashboard-format'

describe('formatTrendDate', () => {
  it('按 UTC 解析日历日期，不因浏览器时区产生偏移', () => {
    expect(formatTrendDateShort('2027-01-02', 'zh-CN')).toBe('1月2日')
    expect(formatTrendDateShort('2027-01-02', 'en-US')).toBe('Jan 2')
    expect(formatTrendDateFull('2027-01-02', 'zh-CN')).toBe('2027年1月2日')
    expect(formatTrendDateFull('2027-01-02', 'en-US')).toBe('Jan 2, 2027')
  })
})

describe('resolveBrowserTimezone', () => {
  it('始终返回非空时区字符串', () => {
    expect(typeof resolveBrowserTimezone()).toBe('string')
    expect(resolveBrowserTimezone().length).toBeGreaterThan(0)
  })
})

describe('getDueUrgency', () => {
  const now = new Date(2027, 0, 2, 12, 0, 0)

  it('早于当前时间判为逾期并给出自然日差', () => {
    expect(getDueUrgency(new Date(2027, 0, 2, 9, 0, 0).toISOString(), now)).toEqual({
      kind: 'overdue',
      days: 0,
    })
    expect(getDueUrgency(new Date(2026, 11, 30, 18, 0, 0).toISOString(), now)).toEqual({
      kind: 'overdue',
      days: 3,
    })
  })

  it('当天稍后判为今天到期，未来按自然日差给出剩余天数', () => {
    expect(getDueUrgency(new Date(2027, 0, 2, 23, 0, 0).toISOString(), now)).toEqual({
      kind: 'today',
      days: 0,
    })
    expect(getDueUrgency(new Date(2027, 0, 3, 9, 0, 0).toISOString(), now)).toEqual({
      kind: 'upcoming',
      days: 1,
    })
    expect(getDueUrgency(new Date(2027, 0, 9, 9, 0, 0).toISOString(), now)).toEqual({
      kind: 'upcoming',
      days: 7,
    })
  })
})
