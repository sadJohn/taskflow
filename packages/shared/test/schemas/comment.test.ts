import { describe, expect, it } from 'vitest'
import { commentListQuerySchema, createCommentSchema } from '../../src/schemas/comment.js'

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
