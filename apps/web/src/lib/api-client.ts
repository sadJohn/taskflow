import ky, { isHTTPError, type Options } from 'ky'
import { getCurrentLanguage, translateKey } from '@/i18n'
import { ApiError } from './api-error'
import { env } from './env'

/** 后端统一响应包装，与 packages/shared 的 ApiResponse 结构保持一致。 */
export interface ApiEnvelope<T> {
  code: string
  messageKey: string
  message: string
  data: T
  timestamp: number
}

/** 全局前缀 /api 在实例上统一拼接，后端地址由环境变量校验后注入。 */
const REQUEST_TIMEOUT_MS = 15_000
const REQUEST_ID_HEADER = 'x-request-id'

export const api = ky.create({
  baseUrl: env.apiBaseUrl,
  prefix: 'api',
  // Better Auth 会话走 Cookie，跨端口开发时也需要带上凭证
  credentials: 'include',
  timeout: REQUEST_TIMEOUT_MS,
  hooks: {
    beforeRequest: [
      ({ request }) => {
        // 后端按该头翻译 message 与字段级校验错误
        request.headers.set('Accept-Language', getCurrentLanguage())
      },
    ],
    beforeError: [({ error }) => toApiError(error)],
  },
})

/** 按后端统一响应结构构造 ApiError，供 ky 错误钩子与流式请求 transport 共用。 */
export function createApiErrorFromResponse(
  status: number,
  body: unknown,
  requestId?: string,
): ApiError {
  const envelope =
    typeof body === 'object' && body !== null ? (body as Partial<ApiEnvelope<unknown>>) : undefined

  const messageKey = envelope?.messageKey
  // 后端已按 Accept-Language 翻译好 message，缺失时才用本地语言包兜底
  const message =
    envelope?.message || (messageKey ? translateKey(messageKey) : '') || fallbackMessage(status)

  return new ApiError({
    code: envelope?.code ?? `HTTP_${status}`,
    messageKey,
    message,
    status,
    data: envelope?.data,
    requestId,
  })
}

/** 把 ky 的 HTTPError 转换为带业务码的 ApiError，网络/超时错误原样抛出。 */
function toApiError(error: Error): Error {
  if (!isHTTPError(error)) return error

  return createApiErrorFromResponse(
    error.response.status,
    error.data,
    error.response.headers.get(REQUEST_ID_HEADER) ?? undefined,
  )
}

function fallbackMessage(status: number): string {
  if (status === 401) return translateKey('common.unauthorized')
  if (status === 403) return translateKey('common.forbidden')
  if (status === 404) return translateKey('common.not_found')
  if (status === 429) return translateKey('common.too_many_requests')
  return translateKey('common.internal_error')
}

/** 发起请求并直接返回 data，调用方无需重复解包响应结构。 */
export async function request<T>(input: string, options?: Options): Promise<T> {
  const envelope = await api<ApiEnvelope<T>>(input, options).json()
  return envelope.data
}
