import { describe, expect, it } from 'vitest'
import {
  commentListQuerySchema,
  commentSchema,
  createCommentSchema,
} from '../../src/schemas/comment.js'
import { encodeCursor } from '../../src/utils/pagination.js'

describe('commentSchema', () => {
  it('输出 authorImageUrl', () => {
    const parsed = commentSchema.parse({
      id: 'c1',
      taskId: 't1',
      authorId: 'u1',
      authorName: 'Alice',
      authorImageUrl: null,
      content: 'hi',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    })
    expect(parsed.authorImageUrl).toBeNull()
  })

  it('authorId 与 authorName 可空，作者注销后评论仍可解析', () => {
    const parsed = commentSchema.safeParse({
      id: 'c1',
      taskId: 't1',
      authorId: null,
      authorName: null,
      authorImageUrl: null,
      content: 'hi',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    })
    expect(parsed.success).toBe(true)
    expect(parsed.success && parsed.data.authorId).toBeNull()
    expect(parsed.success && parsed.data.authorName).toBeNull()
  })
})

describe('createCommentSchema', () => {
  it('裁剪内容并拒绝空/超长', () => {
    expect(createCommentSchema.parse({ content: '  你好  ' })).toEqual({ content: '你好' })
    expect(createCommentSchema.safeParse({ content: '   ' }).success).toBe(false)
    expect(createCommentSchema.safeParse({ content: 'a'.repeat(2001) }).success).toBe(false)
  })
})

describe('commentListQuerySchema', () => {
  it('缺省时不带游标并返回默认 pageSize', () => {
    expect(commentListQuerySchema.parse({})).toEqual({ pageSize: 20 })
  })

  it('接受合法游标并转换 pageSize', () => {
    const cursor = encodeCursor({ createdAt: '2026-12-19T12:00:00.000Z', id: 'c1' })
    expect(commentListQuerySchema.parse({ cursor, pageSize: '10' })).toEqual({
      cursor,
      pageSize: 10,
    })
  })

  it('拒绝非法游标与越界 pageSize', () => {
    expect(commentListQuerySchema.safeParse({ cursor: 'not-a-cursor' }).success).toBe(false)
    expect(commentListQuerySchema.safeParse({ cursor: '' }).success).toBe(false)
    expect(commentListQuerySchema.safeParse({ pageSize: 0 }).success).toBe(false)
    expect(commentListQuerySchema.safeParse({ pageSize: 101 }).success).toBe(false)
  })
})
