import { describe, expect, it } from 'vitest'
import {
  encodePresenceUserIds,
  parsePresenceUserIds,
  presenceChangeSchema,
} from '../../src/schemas/presence.js'

describe('presence contract', () => {
  it('encodePresenceUserIds 去重、过滤空串并截断到 100 个', () => {
    const ids = Array.from({ length: 120 }, (_, i) => `u${i}`)
    const encoded = encodePresenceUserIds(['u1', '', 'u1', ...ids])
    expect(parsePresenceUserIds(encoded)).toHaveLength(100)
    expect(encoded.split(',')).not.toContain('')
  })
  it('encode 空输入返回空串，parse 空串返回空数组', () => {
    expect(encodePresenceUserIds([])).toBe('')
    expect(parsePresenceUserIds('')).toEqual([])
    expect(parsePresenceUserIds(', ,')).toEqual([])
  })
  it('presenceChangeSchema 拒绝缺字段或类型错误的载荷', () => {
    expect(presenceChangeSchema.safeParse({ userId: 'u1', online: true }).success).toBe(true)
    expect(presenceChangeSchema.safeParse({ userId: 'u1' }).success).toBe(false)
    expect(presenceChangeSchema.safeParse({ userId: 'u1', online: 'yes' }).success).toBe(false)
    expect(presenceChangeSchema.safeParse({ userId: '', online: true }).success).toBe(false)
  })
})
