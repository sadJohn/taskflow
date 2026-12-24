import { createAuthClient } from 'better-auth/react'
import { getCurrentLanguage } from '@/i18n'
import { env } from '@/lib/env'
import { captureAuthErrorRequestId } from './auth-request-id'

export const authClient = createAuthClient({
  baseURL: env.apiBaseUrl,
  basePath: '/api/auth',
  fetchOptions: {
    credentials: 'include',
    // 运行时再取全局 fetch，避免 Better Auth 在模块加载时固化引用，便于测试替换
    customFetchImpl: (input, init) => fetch(input, init),
    onRequest(context) {
      context.headers.set('Accept-Language', getCurrentLanguage())
    },
    // 错误对象不带响应头，先截获失败响应的 X-Request-Id 供 toApiError 使用
    onResponse(context) {
      captureAuthErrorRequestId(context.response)
    },
  },
})
