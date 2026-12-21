const AUTH_ERROR_KEYS: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'auth.error.invalidCredentials',
  INVALID_EMAIL: 'auth.error.invalidEmail',
  EMAIL_NOT_VERIFIED: 'auth.error.emailNotVerified',
  USER_ALREADY_EXISTS: 'auth.error.emailExists',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'auth.error.emailExists',
  PASSWORD_TOO_SHORT: 'auth.error.passwordTooShort',
  PASSWORD_TOO_LONG: 'auth.error.passwordTooLong',
  TOO_MANY_REQUESTS: 'auth.error.tooManyRequests',
  INVALID_PASSWORD: 'settings.password.error.invalidCurrent',
  CREDENTIAL_ACCOUNT_NOT_FOUND: 'settings.password.error.notSet',
  // Better Auth 限流响应体不含 code，toApiError 会回退为 HTTP_429
  HTTP_429: 'auth.error.tooManyRequests',
}

export function getAuthErrorMessageKey(code: string | undefined): string {
  return (code && AUTH_ERROR_KEYS[code]) || 'auth.error.failed'
}
