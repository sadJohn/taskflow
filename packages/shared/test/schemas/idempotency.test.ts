import { describe, expect, it } from 'vitest'
import { IDEMPOTENCY_KEY_MAX_LENGTH, idempotencyKeySchema } from '../../src/schemas/idempotency.js'

describe('idempotencyKeySchema', () => {
  it('接受 UUID 并去除首尾空白', () => {
    expect(idempotencyKeySchema.parse('  550e8400-e29b-41d4-a716-446655440000  ')).toBe(
      '550e8400-e29b-41d4-a716-446655440000',
    )
  })

  it('拒绝空值、超长与非可见 ASCII', () => {
    expect(idempotencyKeySchema.safeParse('').success).toBe(false)
    expect(idempotencyKeySchema.safeParse('   ').success).toBe(false)
    expect(idempotencyKeySchema.safeParse('a'.repeat(IDEMPOTENCY_KEY_MAX_LENGTH + 1)).success).toBe(
      false,
    )
    expect(idempotencyKeySchema.safeParse('a b').success).toBe(false)
    expect(idempotencyKeySchema.safeParse('a\nb').success).toBe(false)
  })
})
