import { describe, expect, it } from 'vitest'
import { getAuthErrorMessageKey } from '@/features/auth/auth-errors'

describe('getAuthErrorMessageKey', () => {
  it('按 Better Auth 业务错误码映射到本地 i18n Key，未知或缺失错误码回退通用文案', () => {
    expect(getAuthErrorMessageKey('INVALID_EMAIL_OR_PASSWORD')).toBe(
      'auth.error.invalidCredentials',
    )
    expect(getAuthErrorMessageKey('USER_ALREADY_EXISTS')).toBe('auth.error.emailExists')
    expect(getAuthErrorMessageKey('USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL')).toBe(
      'auth.error.emailExists',
    )
    expect(getAuthErrorMessageKey('PASSWORD_TOO_SHORT')).toBe('auth.error.passwordTooShort')
    expect(getAuthErrorMessageKey('HTTP_429')).toBe('auth.error.tooManyRequests')
    expect(getAuthErrorMessageKey('INVALID_PASSWORD')).toBe(
      'settings.password.error.invalidCurrent',
    )
    expect(getAuthErrorMessageKey('CREDENTIAL_ACCOUNT_NOT_FOUND')).toBe(
      'settings.password.error.notSet',
    )
    expect(getAuthErrorMessageKey('OTHER')).toBe('auth.error.failed')
    expect(getAuthErrorMessageKey(undefined)).toBe('auth.error.failed')
  })
})
