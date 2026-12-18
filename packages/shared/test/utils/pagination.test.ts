import { describe, expect, it } from 'vitest'
import { paginate, toOffsetPagination } from '../../src/utils/pagination.js'

describe('toOffsetPagination', () => {
  it('把 1-based 页码转换为 SQL limit/offset', () => {
    expect(toOffsetPagination({ page: 1, pageSize: 20 })).toEqual({ limit: 20, offset: 0 })
    expect(toOffsetPagination({ page: 3, pageSize: 15 })).toEqual({ limit: 15, offset: 30 })
  })
})

describe('paginate', () => {
  it('组装标准分页响应体', () => {
    const items = [{ id: 1 }, { id: 2 }]

    expect(paginate(items, 10, { page: 2, pageSize: 2 })).toEqual({
      items,
      total: 10,
      page: 2,
      pageSize: 2,
    })
  })

  it('空列表保持原样', () => {
    expect(paginate([], 0, { page: 1, pageSize: 20 })).toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    })
  })
})
