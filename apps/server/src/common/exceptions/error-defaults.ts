import { HttpStatus } from '@nestjs/common'
import { ErrorCode, MessageKey } from '@repo/shared'

/**
 * 业务错误码到 HTTP 状态码的集中映射。
 *
 * Service 层只表达「发生了什么」，HTTP 语义统一在这里定义，避免每个调用点自己挑状态码；
 * 只登记非 400 的错误码，未登记的一律按 400 处理。极少数同一错误码需要不同状态的场景，
 * 可在 BusinessException 构造时显式覆盖。
 */
export const ERROR_CODE_HTTP_STATUS: Partial<Record<ErrorCode, HttpStatus>> = {
  [ErrorCode.InternalError]: HttpStatus.INTERNAL_SERVER_ERROR,
  [ErrorCode.Unauthorized]: HttpStatus.UNAUTHORIZED,
  [ErrorCode.Forbidden]: HttpStatus.FORBIDDEN,
  [ErrorCode.NotFound]: HttpStatus.NOT_FOUND,
  [ErrorCode.InvalidTaskStatusTransition]: HttpStatus.CONFLICT,
  [ErrorCode.ProjectMemberExists]: HttpStatus.CONFLICT,
  [ErrorCode.ProjectOwnerCannotBeRemoved]: HttpStatus.CONFLICT,
  [ErrorCode.OrganizationNotFound]: HttpStatus.NOT_FOUND,
  [ErrorCode.OrganizationMemberNotFound]: HttpStatus.NOT_FOUND,
  [ErrorCode.OrganizationOwnerCannotLeave]: HttpStatus.CONFLICT,
  [ErrorCode.OrganizationMemberOwnsProjects]: HttpStatus.CONFLICT,
  [ErrorCode.OrganizationHasProjects]: HttpStatus.CONFLICT,
  [ErrorCode.OrganizationLimitReached]: HttpStatus.CONFLICT,
  [ErrorCode.OrganizationInvitationInvalid]: HttpStatus.NOT_FOUND,
  [ErrorCode.ServiceUnavailable]: HttpStatus.SERVICE_UNAVAILABLE,
  [ErrorCode.TooManyRequests]: HttpStatus.TOO_MANY_REQUESTS,
  [ErrorCode.IdempotencyKeyConflict]: HttpStatus.CONFLICT,
  [ErrorCode.AvatarNotFound]: HttpStatus.NOT_FOUND,
  [ErrorCode.TaskImageNotFound]: HttpStatus.NOT_FOUND,
  [ErrorCode.TaskImageTooLarge]: HttpStatus.PAYLOAD_TOO_LARGE,
  [ErrorCode.TaskAttachmentNotFound]: HttpStatus.NOT_FOUND,
  [ErrorCode.TaskAttachmentTooLarge]: HttpStatus.PAYLOAD_TOO_LARGE,
  [ErrorCode.TaskAttachmentAlreadyBound]: HttpStatus.CONFLICT,
  [ErrorCode.TaskAttachmentDeleteForbidden]: HttpStatus.FORBIDDEN,
  [ErrorCode.StorageUnavailable]: HttpStatus.SERVICE_UNAVAILABLE,
  [ErrorCode.AiUnavailable]: HttpStatus.SERVICE_UNAVAILABLE,
  [ErrorCode.AiEmbeddingUnavailable]: HttpStatus.SERVICE_UNAVAILABLE,
  [ErrorCode.AiDocumentTooLarge]: HttpStatus.PAYLOAD_TOO_LARGE,
}

/**
 * 错误码与翻译 Key 一一对应时的默认值，调用方无需再重复传 key。
 * 一个错误码对应多种提示文案（如 NotFound、InvalidTaskAssignee）时不登记，必须显式传 key。
 */
export const ERROR_CODE_MESSAGE_KEY: Partial<Record<ErrorCode, MessageKey>> = {
  [ErrorCode.InternalError]: MessageKey.InternalError,
  [ErrorCode.ValidationError]: MessageKey.ValidationError,
  [ErrorCode.Unauthorized]: MessageKey.Unauthorized,
  [ErrorCode.Forbidden]: MessageKey.Forbidden,
  [ErrorCode.NotFound]: MessageKey.NotFound,
  [ErrorCode.InvalidTaskStatusTransition]: MessageKey.InvalidTaskStatusTransition,
  [ErrorCode.ProjectMemberExists]: MessageKey.ProjectMemberExists,
  [ErrorCode.ProjectOwnerCannotBeRemoved]: MessageKey.ProjectOwnerCannotBeRemoved,
  [ErrorCode.OrganizationNotFound]: MessageKey.OrganizationNotFound,
  [ErrorCode.OrganizationMemberNotFound]: MessageKey.OrganizationMemberNotFound,
  [ErrorCode.OrganizationOwnerCannotLeave]: MessageKey.OrganizationOwnerCannotLeave,
  [ErrorCode.OrganizationMemberOwnsProjects]: MessageKey.OrganizationMemberOwnsProjects,
  [ErrorCode.OrganizationHasProjects]: MessageKey.OrganizationHasProjects,
  [ErrorCode.OrganizationLimitReached]: MessageKey.OrganizationLimitReached,
  [ErrorCode.OrganizationInvitationInvalid]: MessageKey.OrganizationInvitationInvalid,
  [ErrorCode.ProjectMemberMustBeOrgMember]: MessageKey.ProjectMemberMustBeOrgMember,
  [ErrorCode.ServiceUnavailable]: MessageKey.ServiceUnavailable,
  [ErrorCode.TooManyRequests]: MessageKey.TooManyRequests,
  [ErrorCode.IdempotencyKeyConflict]: MessageKey.IdempotencyKeyConflict,
  [ErrorCode.InvalidAvatarType]: MessageKey.InvalidAvatarType,
  [ErrorCode.AvatarTooLarge]: MessageKey.AvatarTooLarge,
  [ErrorCode.AvatarNotFound]: MessageKey.AvatarNotFound,
  [ErrorCode.InvalidAvatarKey]: MessageKey.InvalidAvatarKey,
  [ErrorCode.InvalidTaskImageType]: MessageKey.InvalidTaskImageType,
  [ErrorCode.TaskImageTooLarge]: MessageKey.TaskImageTooLarge,
  [ErrorCode.TaskImageNotFound]: MessageKey.TaskImageNotFound,
  [ErrorCode.InvalidTaskImageKey]: MessageKey.InvalidTaskImageKey,
  [ErrorCode.TooManyTaskImages]: MessageKey.TooManyTaskImages,
  [ErrorCode.InvalidTaskAttachmentType]: MessageKey.InvalidTaskAttachmentType,
  [ErrorCode.TaskAttachmentTooLarge]: MessageKey.TaskAttachmentTooLarge,
  [ErrorCode.TaskAttachmentNotFound]: MessageKey.TaskAttachmentNotFound,
  [ErrorCode.InvalidTaskAttachmentKey]: MessageKey.InvalidTaskAttachmentKey,
  [ErrorCode.TooManyTaskAttachments]: MessageKey.TooManyTaskAttachments,
  [ErrorCode.TaskAttachmentTotalTooLarge]: MessageKey.TaskAttachmentTotalTooLarge,
  [ErrorCode.TaskAttachmentAlreadyBound]: MessageKey.TaskAttachmentAlreadyBound,
  [ErrorCode.TaskAttachmentDeleteForbidden]: MessageKey.TaskAttachmentDeleteForbidden,
  [ErrorCode.StorageUnavailable]: MessageKey.StorageUnavailable,
  [ErrorCode.ConfirmationMismatch]: MessageKey.ConfirmationMismatch,
  [ErrorCode.AiUnavailable]: MessageKey.AiUnavailable,
  [ErrorCode.AiEmbeddingUnavailable]: MessageKey.AiEmbeddingUnavailable,
  [ErrorCode.AiUnsupportedFileType]: MessageKey.AiUnsupportedFileType,
  [ErrorCode.AiDocumentTooLarge]: MessageKey.AiDocumentTooLarge,
  [ErrorCode.AiDocumentEmptyText]: MessageKey.AiDocumentEmptyText,
  [ErrorCode.AiDocumentTextTooLong]: MessageKey.AiDocumentTextTooLong,
}
