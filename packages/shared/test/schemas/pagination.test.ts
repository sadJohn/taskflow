import { describe, expect, it } from 'vitest'
import {
  cursorPaginationQuerySchema,
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  paginationQuerySchema,
  sortOrderSchema,
} from '../../src/schemas/pagination.js'

describe('paginationQuerySchema', () => {
  it('缺省时使用默认分页参数', () => {
    expect(paginationQuerySchema.parse({})).toEqual({
      page: DEFAULT_PAGE,
      pageSize: DEFAULT_PAGE_SIZE,
    })
  })

  it('把 query 字符串强制转换为数字', () => {
    expect(paginationQuerySchema.parse({ page: '2', pageSize: '50' })).toEqual({
      page: 2,
      pageSize: 50,
    })
  })

  it('拒绝越界或非法值', () => {
    expect(paginationQuerySchema.safeParse({ page: 0 }).success).toBe(false)
    expect(paginationQuerySchema.safeParse({ page: 1.5 }).success).toBe(false)
    expect(paginationQuerySchema.safeParse({ pageSize: 0 }).success).toBe(false)
    expect(paginationQuerySchema.safeParse({ pageSize: MAX_PAGE_SIZE + 1 }).success).toBe(false)
    expect(paginationQuerySchema.safeParse({ pageSize: 'abc' }).success).toBe(false)
  })

  it('允许 pageSize 等于上限', () => {
    expect(paginationQuerySchema.parse({ pageSize: MAX_PAGE_SIZE }).pageSize).toBe(MAX_PAGE_SIZE)
  })
})

describe('cursorPaginationQuerySchema', () => {
  it('缺省时不带游标并使用默认 pageSize', () => {
    expect(cursorPaginationQuerySchema.parse({})).toEqual({
      pageSize: DEFAULT_PAGE_SIZE,
    })
  })

  it('解析游标与 pageSize 并拒绝越界值', () => {
    expect(cursorPaginationQuerySchema.parse({ cursor: 'abc', pageSize: '10' })).toEqual({
      cursor: 'abc',
      pageSize: 10,
    })
    expect(cursorPaginationQuerySchema.safeParse({ cursor: '' }).success).toBe(false)
    expect(cursorPaginationQuerySchema.safeParse({ pageSize: 0 }).success).toBe(false)
    expect(cursorPaginationQuerySchema.safeParse({ pageSize: MAX_PAGE_SIZE + 1 }).success).toBe(
      false,
    )
  })
})

describe('sortOrderSchema', () => {
  it('仅接受 asc 与 desc', () => {
    expect(sortOrderSchema.parse('asc')).toBe('asc')
    expect(sortOrderSchema.parse('desc')).toBe('desc')
    expect(sortOrderSchema.safeParse('up').success).toBe(false)
  })
})
