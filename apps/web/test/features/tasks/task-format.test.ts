import { describe, expect, it } from 'vitest'
import { formatDateTime, formatDueDate, hasDescription } from '@/features/tasks/task-format'

describe('task-format', () => {
  it('空截止时间返回 null，有效时间返回非空本地化文本', () => {
    expect(formatDueDate(null, 'zh-CN')).toBeNull()
    expect(formatDueDate('2026-12-19T12:00:00.000Z', 'zh-CN')).toBeTruthy()
    expect(formatDateTime('2026-12-19T12:00:00.000Z', 'en-US')).toBeTruthy()
  })

  it('hasDescription 仅对含非空白字符的字符串返回 true', () => {
    expect(hasDescription(null)).toBe(false)
    expect(hasDescription(undefined)).toBe(false)
    expect(hasDescription('')).toBe(false)
    expect(hasDescription('  \n\t ')).toBe(false)
    expect(hasDescription('**内容**')).toBe(true)
  })
})
