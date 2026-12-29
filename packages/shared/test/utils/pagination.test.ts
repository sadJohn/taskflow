import { describe, expect, it } from 'vitest'
import {
  type CursorPayload,
  decodeCursor,
  encodeCursor,
  paginate,
  toOffsetPagination,
} from '../../src/utils/pagination.js'

const cursorPayload = { createdAt: '2026-12-20T10:00:00.000Z', id: 'n1' }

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

describe('cursor 编解码', () => {
  it('编码结果可无损解码且只包含 URL 安全字符', () => {
    const encoded = encodeCursor(cursorPayload)
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(decodeCursor(encoded)).toEqual(cursorPayload)
  })

  it('拒绝非法 base64 或非 JSON 内容', () => {
    expect(decodeCursor('not*a*cursor')).toBeNull()
    expect(decodeCursor('aGVsbG8')).toBeNull()
  })

  it('拒绝字段缺失或 createdAt 非 ISO 时间的游标', () => {
    const encodeRaw = (value: unknown) => encodeCursor(value as CursorPayload)
    expect(decodeCursor(encodeRaw({ createdAt: cursorPayload.createdAt }))).toBeNull()
    expect(decodeCursor(encodeRaw({ createdAt: '2026-12-20', id: 'n1' }))).toBeNull()
  })
})
