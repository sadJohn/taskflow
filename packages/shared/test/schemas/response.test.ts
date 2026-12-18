import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { apiResponseSchema, paginatedSchema } from '../../src/schemas/response.js'

describe('apiResponseSchema', () => {
  const schema = apiResponseSchema(z.object({ id: z.string() }))

  it('接受符合统一响应结构的对象', () => {
    const result = schema.safeParse({
      code: 'SUCCESS',
      messageKey: 'common.ok',
      message: '操作成功',
      data: { id: 'user-1' },
      timestamp: 1700000000000,
    })

    expect(result.success).toBe(true)
  })

  it('拒绝缺少字段或 timestamp 非法的响应', () => {
    expect(
      schema.safeParse({
        code: 'SUCCESS',
        messageKey: 'common.ok',
        message: '操作成功',
        timestamp: 1,
      }).success,
    ).toBe(false)
    expect(
      schema.safeParse({
        code: 'SUCCESS',
        messageKey: 'common.ok',
        message: '操作成功',
        data: { id: 'user-1' },
        timestamp: -1,
      }).success,
    ).toBe(false)
  })
})

describe('paginatedSchema', () => {
  const schema = paginatedSchema(z.object({ id: z.number() }))

  it('接受标准分页数据体', () => {
    expect(schema.safeParse({ items: [{ id: 1 }], total: 1, page: 1, pageSize: 20 }).success).toBe(
      true,
    )
  })

  it('拒绝 total 为负或 page 非正', () => {
    expect(schema.safeParse({ items: [], total: -1, page: 1, pageSize: 20 }).success).toBe(false)
    expect(schema.safeParse({ items: [], total: 0, page: 0, pageSize: 20 }).success).toBe(false)
  })
})
