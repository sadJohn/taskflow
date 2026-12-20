import { describe, expect, it } from 'vitest'
import {
  commentListQuerySchema,
  commentSchema,
  createCommentSchema,
} from '../../src/schemas/comment.js'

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
})

describe('createCommentSchema', () => {
  it('裁剪内容并拒绝空/超长', () => {
    expect(createCommentSchema.parse({ content: '  你好  ' })).toEqual({ content: '你好' })
    expect(createCommentSchema.safeParse({ content: '   ' }).success).toBe(false)
    expect(createCommentSchema.safeParse({ content: 'a'.repeat(2001) }).success).toBe(false)
  })
})

describe('commentListQuerySchema', () => {
  it('使用通用分页默认值', () => {
    expect(commentListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 })
    expect(commentListQuerySchema.parse({ page: '2', pageSize: '10' })).toEqual({
      page: 2,
      pageSize: 10,
    })
    expect(commentListQuerySchema.safeParse({ page: '0' }).success).toBe(false)
  })
})
