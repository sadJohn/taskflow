interface ApiErrorParams {
  code: string
  message: string
  messageKey?: string
  status: number
  data?: unknown
  requestId?: string
}

/**
 * 后端统一响应结构对应的错误，code / messageKey 与 ApiResponse 保持一致，
 * 便于上层按业务错误码分支处理，或配合 toast 直接展示 message。
 */
export class ApiError extends Error {
  readonly code: string
  readonly messageKey?: string
  readonly status: number
  readonly data?: unknown
  readonly requestId?: string

  constructor(params: ApiErrorParams) {
    super(params.message)
    this.name = 'ApiError'
    this.code = params.code
    this.messageKey = params.messageKey
    this.status = params.status
    this.data = params.data
    this.requestId = params.requestId
  }
}

export function isApiErrorStatus(error: unknown, status: number): error is ApiError {
  return error instanceof ApiError && error.status === status
}
