import { z } from 'zod'
import { paginationQuerySchema } from './pagination.js'

export const COMMENT_CONTENT_MAX_LENGTH = 2000

export const commentSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  authorId: z.string(),
  authorName: z.string(),
  authorImageUrl: z.string().nullable(),
  content: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})

export const createCommentSchema = z.object({
  content: z.string().trim().min(1).max(COMMENT_CONTENT_MAX_LENGTH),
})

export const commentListQuerySchema = paginationQuerySchema

export type CommentDto = z.infer<typeof commentSchema>
export type CreateCommentInput = z.infer<typeof createCommentSchema>
export type CommentListQuery = z.infer<typeof commentListQuerySchema>
