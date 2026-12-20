import type { UserProfileDto } from '@repo/shared'
import { translateKey } from '@/i18n'
import { request } from '@/lib/api-client'
import { ApiError, isApiErrorStatus } from '@/lib/api-error'
import { authClient } from './auth-client'
import { getAuthErrorMessageKey } from './auth-errors'

export interface SignInInput {
  email: string
  password: string
}

export interface SignUpInput {
  name: string
  email: string
  password: string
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
