import { describe, expect, it } from 'vitest'
import { hashIdempotencyRequest } from '../../../src/modules/idempotency/request-hash.js'

describe('hashIdempotencyRequest', () => {
  it('对象键序不同但语义相同得到一致哈希', () => {
    expect(hashIdempotencyRequest({ a: 1, b: 2 })).toBe(hashIdempotencyRequest({ b: 2, a: 1 }))
  })

  it('嵌套对象或数组值变化产生不同哈希', () => {
    const base = hashIdempotencyRequest({ nested: { x: 1 }, list: [1, 2] })
    expect(hashIdempotencyRequest({ nested: { x: 2 }, list: [1, 2] })).not.toBe(base)
    expect(hashIdempotencyRequest({ nested: { x: 1 }, list: [1, 3] })).not.toBe(base)
    expect(hashIdempotencyRequest({ nested: { x: 1 }, list: [2, 1] })).not.toBe(base)
  })

  it('忽略 undefined 属性', () => {
    expect(hashIdempotencyRequest({ a: 1, b: undefined })).toBe(hashIdempotencyRequest({ a: 1 }))
  })
})
