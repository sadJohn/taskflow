import type { UserProfileDto } from '@repo/shared'
import { translateKey } from '@/i18n'
import { request } from '@/lib/api-client'
import { ApiError, isApiErrorStatus } from '@/lib/api-error'
import { authClient } from './auth-client'
import { getAuthErrorMessageKey } from './auth-errors'
import { takeAuthErrorRequestId } from './auth-request-id'

export interface SignInInput {
  email: string
  password: string
}

export interface SignUpInput {
  name: string
  email: string
  password: string
}

export interface ChangePasswordInput {
  currentPassword: string
  newPassword: string
}

interface AuthClientError {
  code?: string
  message?: string
  status?: number
}

function toApiError(error: AuthClientError): ApiError {
  const status = error.status ?? 500
  const code = typeof error.code === 'string' ? error.code : `HTTP_${status}`
  const messageKey = getAuthErrorMessageKey(code)
  return new ApiError({
    code,
    messageKey,
    message: error.message || translateKey(messageKey),
    status,
    requestId: takeAuthErrorRequestId(),
  })
}

export async function fetchSession(): Promise<UserProfileDto | null> {
  try {
    return await request<UserProfileDto>('me')
  } catch (error) {
    if (isApiErrorStatus(error, 401)) return null
    throw error
  }
}

export async function signIn(input: SignInInput): Promise<void> {
  const { error } = await authClient.signIn.email(input)
  if (error) throw toApiError(error)
}

export async function signUp(input: SignUpInput): Promise<void> {
  const { error } = await authClient.signUp.email(input)
  if (error) throw toApiError(error)
}

export async function signOut(): Promise<void> {
  const { error } = await authClient.signOut()
  if (error) throw toApiError(error)
}

export async function changePassword(input: ChangePasswordInput): Promise<void> {
  const { error } = await authClient.changePassword({ ...input, revokeOtherSessions: true })
  if (error) throw toApiError(error)
}

export async function signInWithGithub(callbackURL: string): Promise<void> {
  // Better Auth 直接用回调地址作为 302 Location，相对路径会被解析到后端源站，必须转成前端绝对地址
  const origin = window.location.origin
  const { error } = await authClient.signIn.social({
    provider: 'github',
    callbackURL: new URL(callbackURL, origin).toString(),
    errorCallbackURL: new URL('/login?error=oauth', origin).toString(),
  })
  if (error) throw toApiError(error)
}
