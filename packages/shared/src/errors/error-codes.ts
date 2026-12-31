/**
 * 业务状态码。使用字符串常量而非数字，便于前端 i18n 映射与日志检索。
 */
export const ErrorCode = {
  Success: 'SUCCESS',
  InternalError: 'INTERNAL_ERROR',
  ValidationError: 'VALIDATION_ERROR',
  Unauthorized: 'UNAUTHORIZED',
  Forbidden: 'FORBIDDEN',
  NotFound: 'NOT_FOUND',
  InvalidTaskStatusTransition: 'INVALID_TASK_STATUS_TRANSITION',
  InvalidTaskAssignee: 'INVALID_TASK_ASSIGNEE',
  ProjectMemberExists: 'PROJECT_MEMBER_EXISTS',
  ProjectOwnerCannotBeRemoved: 'PROJECT_OWNER_CANNOT_BE_REMOVED',
  ServiceUnavailable: 'SERVICE_UNAVAILABLE',
  TooManyRequests: 'TOO_MANY_REQUESTS',
  IdempotencyKeyConflict: 'IDEMPOTENCY_KEY_CONFLICT',
  InvalidAvatarType: 'INVALID_AVATAR_TYPE',
  AvatarTooLarge: 'AVATAR_TOO_LARGE',
  AvatarNotFound: 'AVATAR_NOT_FOUND',
  InvalidAvatarKey: 'INVALID_AVATAR_KEY',
  InvalidTaskImageType: 'INVALID_TASK_IMAGE_TYPE',
  TaskImageTooLarge: 'TASK_IMAGE_TOO_LARGE',
  TaskImageNotFound: 'TASK_IMAGE_NOT_FOUND',
  InvalidTaskImageKey: 'INVALID_TASK_IMAGE_KEY',
  TooManyTaskImages: 'TOO_MANY_TASK_IMAGES',
  StorageUnavailable: 'STORAGE_UNAVAILABLE',
  ConfirmationMismatch: 'CONFIRMATION_MISMATCH',
  AiUnavailable: 'AI_UNAVAILABLE',
  AiEmbeddingUnavailable: 'AI_EMBEDDING_UNAVAILABLE',
  AiUnsupportedFileType: 'AI_UNSUPPORTED_FILE_TYPE',
  AiDocumentTooLarge: 'AI_DOCUMENT_TOO_LARGE',
  AiDocumentEmptyText: 'AI_DOCUMENT_EMPTY_TEXT',
  AiDocumentTextTooLong: 'AI_DOCUMENT_TEXT_TOO_LONG',
} as const

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode]
