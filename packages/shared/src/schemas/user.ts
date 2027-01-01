import { z } from 'zod'

export const AVATAR_CONTENT_TYPES = ['image/webp', 'image/jpeg', 'image/png'] as const
export const avatarContentTypeSchema = z.enum(AVATAR_CONTENT_TYPES)
export type AvatarContentType = z.infer<typeof avatarContentTypeSchema>

export const AVATAR_MAX_BYTES = 512 * 1024
export const AVATAR_UPLOAD_URL_TTL_SECONDS = 300
export const AVATAR_OBJECT_KEY_PREFIX = 'avatars'
export const USER_NAME_MAX_LENGTH = 100

export const userProfileSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  imageUrl: z.string().nullable(),
  hasPassword: z.boolean(),
  isAdmin: z.boolean(),
})

export const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(USER_NAME_MAX_LENGTH),
})

export const avatarUploadRequestSchema = z.object({
  contentType: avatarContentTypeSchema,
})

export const avatarUploadUrlSchema = z.object({
  uploadUrl: z.url(),
  objectKey: z.string(),
  expiresIn: z.number().int().positive(),
})

export const confirmAvatarUploadSchema = z.object({
  objectKey: z.string().trim().min(1).max(200),
})

export const deleteAccountSchema = z.object({
  confirmEmail: z.string().trim().toLowerCase().pipe(z.email()),
})

// GET /users/batch 查询参数契约（query string 里的逗号分隔 id 列表，与 presenceQuerySchema 同构）
export const usersBatchQuerySchema = z.object({
  userIds: z.string().min(1).max(2000),
})

// 批量用户摘要：仅暴露展示所需字段，不含 email
export const userSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  imageUrl: z.string().nullable(),
})

export const userBatchDtoSchema = z.object({
  users: z.array(userSummarySchema).max(100),
})

export type UserProfileDto = z.infer<typeof userProfileSchema>
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>
export type AvatarUploadRequest = z.infer<typeof avatarUploadRequestSchema>
export type AvatarUploadUrlDto = z.infer<typeof avatarUploadUrlSchema>
export type ConfirmAvatarUploadInput = z.infer<typeof confirmAvatarUploadSchema>
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>
export type UserSummary = z.infer<typeof userSummarySchema>
export type UserBatchDto = z.infer<typeof userBatchDtoSchema>
