import {
  ErrorCode,
  TASK_ATTACHMENT_EXTENSION_BY_CONTENT_TYPE,
  TASK_ATTACHMENT_MAX_BYTES,
  TASK_ATTACHMENT_OBJECT_KEY_PREFIX,
  type TaskAttachmentContentType,
  type TaskAttachmentExtension,
} from '@repo/shared'

const TASK_ATTACHMENT_ERROR_CODES = {
  invalidType: ErrorCode.InvalidTaskAttachmentType,
  notFound: ErrorCode.TaskAttachmentNotFound,
  tooLarge: ErrorCode.TaskAttachmentTooLarge,
} as const

export type TaskAttachmentValidationErrorCode =
  (typeof TASK_ATTACHMENT_ERROR_CODES)[keyof typeof TASK_ATTACHMENT_ERROR_CODES]

export type TaskAttachmentMetadataValidation =
  | { ok: true; contentType: TaskAttachmentContentType; sizeBytes: number }
  | { ok: false; code: TaskAttachmentValidationErrorCode }

const CONTENT_TYPE_BY_EXTENSION = new Map<TaskAttachmentExtension, TaskAttachmentContentType>(
  Object.entries(TASK_ATTACHMENT_EXTENSION_BY_CONTENT_TYPE).map(([contentType, extension]) => [
    extension,
    contentType as TaskAttachmentContentType,
  ]),
)

const TASK_ATTACHMENT_FILE_NAME_PATTERN = /^[A-Za-z0-9-]+\.(pdf|txt|md|csv|docx|xlsx|pptx|zip)$/

/**
 * 附件对象 key：task-attachments/{taskId}/{uploaderId}/{uuidv7}.{ext}
 * 原始文件名不进入 key，扩展名由规范 MIME 映射得到。
 */
export function buildTaskAttachmentObjectKey(
  taskId: string,
  uploaderId: string,
  id: string,
  contentType: TaskAttachmentContentType,
): string {
  const extension = TASK_ATTACHMENT_EXTENSION_BY_CONTENT_TYPE[contentType]
  return `${TASK_ATTACHMENT_OBJECT_KEY_PREFIX}/${taskId}/${uploaderId}/${id}.${extension}`
}

/**
 * 仅允许指定任务、指定上传者目录下的白名单后缀 key，防止伪造或跨目录确认对象。
 */
export function isOwnedTaskAttachmentKey(
  taskId: string,
  uploaderId: string,
  objectKey: string,
): boolean {
  const segments = objectKey.split('/')
  if (segments.length !== 4) return false
  const [prefix, keyTaskId, keyUploaderId, fileName] = segments
  return (
    prefix === TASK_ATTACHMENT_OBJECT_KEY_PREFIX &&
    keyTaskId === taskId &&
    keyUploaderId === uploaderId &&
    TASK_ATTACHMENT_FILE_NAME_PATTERN.test(fileName ?? '')
  )
}

function resolveContentTypeFromKey(objectKey: string): TaskAttachmentContentType | null {
  const fileName = objectKey.split('/').pop() ?? ''
  const lastDot = fileName.lastIndexOf('.')
  if (lastDot <= 0 || lastDot === fileName.length - 1) return null
  const extension = fileName.slice(lastDot + 1).toLowerCase() as TaskAttachmentExtension
  return CONTENT_TYPE_BY_EXTENSION.get(extension) ?? null
}

/**
 * 校验对象 key 后缀与存储层元数据一致，且大小位于 (0, 20MB]。
 */
export function validateTaskAttachmentMetadata(
  objectKey: string,
  metadata: { contentLength?: number; contentType?: string },
): TaskAttachmentMetadataValidation {
  const expectedContentType = resolveContentTypeFromKey(objectKey)
  if (!expectedContentType || metadata.contentType !== expectedContentType) {
    return { ok: false, code: TASK_ATTACHMENT_ERROR_CODES.invalidType }
  }
  if (metadata.contentLength === undefined || metadata.contentLength <= 0) {
    return { ok: false, code: TASK_ATTACHMENT_ERROR_CODES.notFound }
  }
  if (metadata.contentLength > TASK_ATTACHMENT_MAX_BYTES) {
    return { ok: false, code: TASK_ATTACHMENT_ERROR_CODES.tooLarge }
  }
  return { ok: true, contentType: expectedContentType, sizeBytes: metadata.contentLength }
}

function encodeRFC5987(value: string): string {
  return encodeURIComponent(value)
    .replace(/'/g, '%27')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/\*/g, '%2A')
}

/**
 * 附件一律强制下载，文件名按 RFC 5987 编码，避免中文、括号与空格在响应头中失效。
 */
export function buildTaskAttachmentContentDisposition(fileName: string): string {
  return `attachment; filename*=UTF-8''${encodeRFC5987(fileName)}`
}
