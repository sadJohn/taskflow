import { translateKey } from '@/i18n'
import { ApiError } from '@/lib/api-error'
import { authClient } from './auth-client'
import { getAuthErrorMessageKey } from './auth-errors'

export interface SessionUser {
  id: string
  email: string
}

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

export async function fetchSession(): Promise<SessionUser | null> {
  const { data, error } = await authClient.getSession()
  if (error) {
    if (error.status === 401) return null
    throw toApiError(error)
  }
  if (!data?.user) return null
  return { id: data.user.id, email: data.user.email }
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
