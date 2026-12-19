/**
 * 国际化翻译 Key。后端据 Accept-Language 翻译为 message，前端可用同 Key 二次覆盖文案。
 */
export const MessageKey = {
  Success: 'common.ok',
  InternalError: 'common.internal_error',
  ValidationError: 'common.validation_error',
  Unauthorized: 'common.unauthorized',
  Forbidden: 'common.forbidden',
  NotFound: 'common.not_found',
  ServiceUnavailable: 'common.service_unavailable',
  TaskNotFound: 'task.error.not_found',
  InvalidTaskStatusTransition: 'task.error.invalid_status_transition',
  ProjectNotFound: 'project.error.not_found',
  ProjectUserNotFound: 'project.error.user_not_found',
  ProjectMemberNotFound: 'project.error.member_not_found',
  ProjectMemberExists: 'project.error.member_exists',
  ProjectOwnerCannotBeRemoved: 'project.error.owner_cannot_be_removed',
} as const

export type MessageKey = (typeof MessageKey)[keyof typeof MessageKey]
