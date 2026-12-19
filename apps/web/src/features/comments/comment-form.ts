import {
  COMMENT_CONTENT_MAX_LENGTH,
  type CreateCommentInput,
  createCommentSchema,
} from '@repo/shared'
import { z } from 'zod'

export const commentFormSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, 'comments.validation.contentRequired')
    .max(COMMENT_CONTENT_MAX_LENGTH, 'comments.validation.contentTooLong'),
})

export type CommentFormValues = z.infer<typeof commentFormSchema>

export const emptyCommentFormValues: CommentFormValues = { content: '' }

export function toCreateCommentInput(values: CommentFormValues): CreateCommentInput {
  return createCommentSchema.parse({ content: values.content })
}
