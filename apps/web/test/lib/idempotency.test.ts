import { describe, expect, it } from 'vitest'
import { resolveIdempotencyKey } from '@/lib/idempotency'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

describe('resolveIdempotencyKey', () => {
  it('相同 fingerprint 复用同一个 key', () => {
    const first = resolveIdempotencyKey(null, '{"title":"a"}')
    expect(first.key).toMatch(UUID_PATTERN)
    expect(first.fingerprint).toBe('{"title":"a"}')

    const second = resolveIdempotencyKey(first, '{"title":"a"}')
    expect(second).toBe(first)
  })

  it('不同 fingerprint 生成新的 UUID', () => {
    const first = resolveIdempotencyKey(null, '{"title":"a"}')
    const second = resolveIdempotencyKey(first, '{"title":"b"}')
    expect(second.fingerprint).toBe('{"title":"b"}')
    expect(second.key).toMatch(UUID_PATTERN)
    expect(second.key).not.toBe(first.key)
  })
})
