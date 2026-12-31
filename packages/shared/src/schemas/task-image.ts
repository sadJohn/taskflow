import { z } from 'zod'

export const TASK_IMAGE_CONTENT_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
export const taskImageContentTypeSchema = z.enum(TASK_IMAGE_CONTENT_TYPES)
export type TaskImageContentType = z.infer<typeof taskImageContentTypeSchema>

export const TASK_IMAGE_MAX_BYTES = 5 * 1024 * 1024
export const TASK_IMAGE_UPLOAD_URL_TTL_SECONDS = 300
export const TASK_IMAGE_OBJECT_KEY_PREFIX = 'task-images'
export const TASK_IMAGE_MAX_COUNT = 10

export const taskImageUploadRequestSchema = z.object({
  contentType: taskImageContentTypeSchema,
})

export const taskImageUploadUrlSchema = z.object({
  uploadUrl: z.url(),
  objectKey: z.string(),
  expiresIn: z.number().int().positive(),
})

export const confirmTaskImageUploadSchema = z.object({
  objectKey: z.string().trim().min(1).max(200),
})

export const confirmedTaskImageSchema = z.object({
  url: z.url(),
})

export type TaskImageUploadRequest = z.infer<typeof taskImageUploadRequestSchema>
export type TaskImageUploadUrlDto = z.infer<typeof taskImageUploadUrlSchema>
export type ConfirmTaskImageUploadInput = z.infer<typeof confirmTaskImageUploadSchema>
export type ConfirmedTaskImageDto = z.infer<typeof confirmedTaskImageSchema>
