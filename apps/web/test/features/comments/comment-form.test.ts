import { expect, it } from 'vitest'
import { commentFormSchema, toCreateCommentInput } from '@/features/comments/comment-form'

it('评论内容必填、裁剪并限制 2000 字', () => {
  expect(commentFormSchema.safeParse({ content: '  ' }).success).toBe(false)
  expect(commentFormSchema.safeParse({ content: 'a'.repeat(2001) }).success).toBe(false)
  expect(toCreateCommentInput({ content: '  你好  ' })).toEqual({ content: '你好' })
})
