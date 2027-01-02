import { z } from 'zod'

export const TASK_ATTACHMENT_CONTENT_TYPES = [
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip',
] as const
export const taskAttachmentContentTypeSchema = z.enum(TASK_ATTACHMENT_CONTENT_TYPES)
export type TaskAttachmentContentType = z.infer<typeof taskAttachmentContentTypeSchema>

export const TASK_ATTACHMENT_EXTENSIONS = [
  'pdf',
  'txt',
  'md',
  'csv',
  'docx',
  'xlsx',
  'pptx',
  'zip',
] as const
export type TaskAttachmentExtension = (typeof TASK_ATTACHMENT_EXTENSIONS)[number]

export const TASK_ATTACHMENT_EXTENSION_BY_CONTENT_TYPE: Record<
  TaskAttachmentContentType,
  TaskAttachmentExtension
> = {
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/markdown': 'md',
  'text/csv': 'csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/zip': 'zip',
}

export const TASK_ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024
export const TASK_ATTACHMENT_MAX_COUNT = 10
export const TASK_ATTACHMENT_MAX_TOTAL_BYTES = 100 * 1024 * 1024
export const TASK_ATTACHMENT_UPLOAD_URL_TTL_SECONDS = 300
export const TASK_ATTACHMENT_DOWNLOAD_URL_TTL_SECONDS = 300
export const TASK_ATTACHMENT_OBJECT_KEY_PREFIX = 'task-attachments'
export const TASK_ATTACHMENT_FILENAME_MAX_LENGTH = 255

export const taskAttachmentUploadRequestSchema = z.object({
  contentType: taskAttachmentContentTypeSchema,
  sizeBytes: z.number().int().min(1).max(TASK_ATTACHMENT_MAX_BYTES),
})

export const taskAttachmentUploadUrlSchema = z.object({
  uploadUrl: z.url(),
  objectKey: z.string(),
  expiresIn: z.number().int().positive(),
})

export const confirmTaskAttachmentUploadSchema = z.object({
  objectKey: z.string().trim().min(1).max(300),
  originalName: z.string().trim().min(1).max(TASK_ATTACHMENT_FILENAME_MAX_LENGTH),
})

export const taskAttachmentSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  uploaderId: z.string().nullable(),
  originalName: z.string(),
  contentType: taskAttachmentContentTypeSchema,
  sizeBytes: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  canDelete: z.boolean(),
})

export const taskAttachmentDownloadUrlSchema = z.object({
  url: z.url(),
  expiresIn: z.number().int().positive(),
})

export type TaskAttachmentUploadRequest = z.infer<typeof taskAttachmentUploadRequestSchema>
export type TaskAttachmentUploadUrlDto = z.infer<typeof taskAttachmentUploadUrlSchema>
export type ConfirmTaskAttachmentUploadInput = z.infer<typeof confirmTaskAttachmentUploadSchema>
export type TaskAttachmentDto = z.infer<typeof taskAttachmentSchema>
export type TaskAttachmentDownloadUrlDto = z.infer<typeof taskAttachmentDownloadUrlSchema>
