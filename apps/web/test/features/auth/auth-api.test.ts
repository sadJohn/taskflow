import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  changePassword,
  fetchSession,
  signIn,
  signInWithGithub,
  signOut,
} from '@/features/auth/auth-api'
import { ApiError } from '@/lib/api-error'

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

function readRequest(call: unknown[] | undefined): Request {
  if (!call) throw new Error('fetch 未被调用')
  const [input, init] = call as [RequestInfo | URL, RequestInit | undefined]
  return input instanceof Request ? input : new Request(String(input), init)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('auth-api', () => {
  it('fetchSession 请求 GET /api/me，401 返回 null', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse({
        code: 'SUCCESS',
        messageKey: 'common.ok',
        message: 'ok',
        timestamp: 1,
        data: {
          id: 'u1',
          email: 'a@b.com',
          name: 'Alice',
          imageUrl: null,
          hasPassword: true,
          isAdmin: false,
        },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchSession()).resolves.toEqual({
      id: 'u1',
      email: 'a@b.com',
      name: 'Alice',
      imageUrl: null,
      hasPassword: true,
      isAdmin: false,
    })
    expect(readRequest(fetchMock.mock.calls[0]).url).toBe('http://localhost:3000/api/me')

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        jsonResponse(
          {
            code: 'UNAUTHORIZED',
            messageKey: 'common.unauthorized',
            message: 'unauthorized',
            data: null,
            timestamp: 1,
          },
          401,
        ),
      ),
    )
    await expect(fetchSession()).resolves.toBeNull()
  })

  it('signIn / signOut 携带 credentials 与 Accept-Language，非包装错误解析为 ApiError', async () => {
    let receivedRequest: Request | undefined
    let receivedBody: unknown
    const fetchMock = vi
      .fn()
      .mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = input instanceof Request ? input : new Request(String(input), init)
        receivedRequest = request
        receivedBody = await request
          .clone()
          .json()
          .catch(() => null)
        return jsonResponse({ token: 't', user: { id: 'u1' } })
      })
    vi.stubGlobal('fetch', fetchMock)
    await signIn({ email: 'a@b.com', password: 'password123' })
    expect(receivedRequest?.url).toBe('http://localhost:3000/api/auth/sign-in/email')
    expect(receivedRequest?.method).toBe('POST')
    expect(receivedRequest?.credentials).toBe('include')
    expect(receivedRequest?.headers.get('accept-language')).toBeTruthy()
    expect(receivedBody).toEqual({
      email: 'a@b.com',
      password: 'password123',
    })

    const failMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { message: 'Invalid email or password', code: 'INVALID_EMAIL_OR_PASSWORD' },
          401,
          { 'x-request-id': 'req-auth-1' },
        ),
      )
    vi.stubGlobal('fetch', failMock)
    const failure = signIn({ email: 'a@b.com', password: 'wrong' })
    await expect(failure).rejects.toBeInstanceOf(ApiError)
    await expect(failure).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_EMAIL_OR_PASSWORD',
      messageKey: 'auth.error.invalidCredentials',
      // Better Auth 的错误对象不含响应头，请求号由 onResponse 截获后带回
      requestId: 'req-auth-1',
    })

    const outMock = vi.fn().mockResolvedValueOnce(jsonResponse({}, 200))
    vi.stubGlobal('fetch', outMock)
    await signOut()
    expect(readRequest(outMock.mock.calls[0]).url).toBe('http://localhost:3000/api/auth/sign-out')
  })

  it('changePassword 调用修改密码接口并映射错误', async () => {
    let receivedRequest: Request | undefined
    let receivedBody: unknown
    const fetchMock = vi
      .fn()
      .mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = input instanceof Request ? input : new Request(String(input), init)
        receivedRequest = request
        receivedBody = await request
          .clone()
          .json()
          .catch(() => null)
        return jsonResponse({ status: true })
      })
    vi.stubGlobal('fetch', fetchMock)

    await changePassword({ currentPassword: 'old-password', newPassword: 'newpassword' })
    expect(receivedRequest?.url).toBe('http://localhost:3000/api/auth/change-password')
    expect(receivedRequest?.method).toBe('POST')
    expect(receivedBody).toMatchObject({
      currentPassword: 'old-password',
      newPassword: 'newpassword',
      revokeOtherSessions: true,
    })

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ message: 'Invalid password', code: 'INVALID_PASSWORD' }, 400),
        ),
    )
    const invalidError = await changePassword({
      currentPassword: 'wrong',
      newPassword: 'newpassword',
    }).catch((error: unknown) => error)
    expect(invalidError).toBeInstanceOf(ApiError)
    expect(invalidError).toMatchObject({
      code: 'INVALID_PASSWORD',
      messageKey: 'settings.password.error.invalidCurrent',
    })

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { message: 'Credential account not found', code: 'CREDENTIAL_ACCOUNT_NOT_FOUND' },
            400,
          ),
        ),
    )
    const notSetError = await changePassword({
      currentPassword: 'old',
      newPassword: 'newpassword',
    }).catch((error: unknown) => error)
    expect(notSetError).toBeInstanceOf(ApiError)
    expect(notSetError).toMatchObject({
      code: 'CREDENTIAL_ACCOUNT_NOT_FOUND',
      messageKey: 'settings.password.error.notSet',
    })
  })

  it('signInWithGithub 调用社交登录接口并映射错误为 ApiError', async () => {
    let receivedRequest: Request | undefined
    let receivedBody: unknown
    const fetchMock = vi
      .fn()
      .mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = input instanceof Request ? input : new Request(String(input), init)
        receivedRequest = request
        receivedBody = await request
          .clone()
          .json()
          .catch(() => null)
        return jsonResponse({ url: 'https://github.com/login/oauth/authorize', redirect: false })
      })
    vi.stubGlobal('fetch', fetchMock)
    await signInWithGithub('/tasks')
    expect(receivedRequest?.url).toBe('http://localhost:3000/api/auth/sign-in/social')
    expect(receivedRequest?.method).toBe('POST')
    expect(receivedBody).toMatchObject({
      provider: 'github',
      callbackURL: `${window.location.origin}/tasks`,
      errorCallbackURL: `${window.location.origin}/login?error=oauth`,
    })

    const failMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ message: 'OAuth sign-in failed', code: 'UNKNOWN_PROVIDER' }, 400),
      )
    vi.stubGlobal('fetch', failMock)
    const failure = signInWithGithub('/tasks')
    await expect(failure).rejects.toBeInstanceOf(ApiError)
    await expect(failure).rejects.toMatchObject({
      status: 400,
      code: 'UNKNOWN_PROVIDER',
      messageKey: 'auth.error.failed',
    })
  })
})
