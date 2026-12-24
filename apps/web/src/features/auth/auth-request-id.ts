/**
 * Better Auth 客户端返回的错误对象只带 status / message，不包含响应头，
 * 因此通过 fetchOptions.onResponse 捕获失败响应的 X-Request-Id，
 * 再由 toApiError 附加到 ApiError 上，便于用户反馈问题时按请求号查后端日志。
 *
 * 只记录失败响应、读取后即清空：认证类调用都是用户触发的单次操作，
 * 不会与其他请求的请求号混用。
 */
let lastErrorRequestId: string | undefined

export function captureAuthErrorRequestId(response: Response): void {
  if (response.status < 400) return
  const requestId = response.headers.get('x-request-id')
  if (requestId) lastErrorRequestId = requestId
}

export function takeAuthErrorRequestId(): string | undefined {
  const requestId = lastErrorRequestId
  lastErrorRequestId = undefined
  return requestId
}
