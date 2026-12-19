import { describe, expect, it } from 'vitest'
import { formatDateTime, formatDueDate } from '@/features/tasks/task-format'

describe('task-format', () => {
  it('空截止时间返回 null，有效时间返回非空本地化文本', () => {
    expect(formatDueDate(null, 'zh-CN')).toBeNull()
    expect(formatDueDate('2026-12-19T12:00:00.000Z', 'zh-CN')).toBeTruthy()
    expect(formatDateTime('2026-12-19T12:00:00.000Z', 'en-US')).toBeTruthy()
  })
})
