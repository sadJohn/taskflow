import { z } from 'zod'
import { decodeCursor } from '../utils/pagination.js'
import { cursorPaginationQuerySchema } from './pagination.js'

export const COMMENT_CONTENT_MAX_LENGTH = 2000

export const commentSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  authorId: z.string().nullable(),
  authorName: z.string().nullable(),
  authorImageUrl: z.string().nullable(),
  content: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})

export const createCommentSchema = z.object({
  content: z.string().trim().min(1).max(COMMENT_CONTENT_MAX_LENGTH),
})

// 评论只追加且按时间倒序展示，用 (createdAt, id) 游标定位下一页，避免新评论插入头部导致分页错位
export const commentListQuerySchema = cursorPaginationQuerySchema.extend({
  // 游标必须可解码为合法的 (createdAt, id)，非法游标按校验失败返回 400
  cursor: z
    .string()
    .min(1)
    .refine((value) => decodeCursor(value) !== null)
    .optional(),
})

export type CommentDto = z.infer<typeof commentSchema>
export type CreateCommentInput = z.infer<typeof createCommentSchema>
export type CommentListQuery = z.infer<typeof commentListQuerySchema>
