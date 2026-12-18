import { type ExecutionContext, HttpStatus } from '@nestjs/common'
import { ErrorCode, MessageKey } from '@repo/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../../../src/common/exceptions/business.exception.js'
import { AuthGuard } from '../../../src/common/guards/auth.guard.js'
import type { AuthService } from '../../../src/modules/auth/auth.service.js'

const { getSessionMock } = vi.hoisted(() => ({ getSessionMock: vi.fn() }))

// 屏蔽真实 AuthService 对 env / database 的模块级副作用
vi.mock('../../../src/modules/auth/auth.service.js', () => ({
  AuthService: class {
    getSession = getSessionMock
  },
}))

function createContext(request: {
  headers: Record<string, string>
  user?: unknown
}): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext
}

describe('AuthGuard', () => {
  const guard = new AuthGuard({ getSession: getSessionMock } as unknown as AuthService)

  beforeEach(() => {
    getSessionMock.mockReset()
  })

  it('会话有效时把用户写入 request 并放行', async () => {
    const headers = { cookie: 'better-auth.session_token=abc' }
    const request: { headers: Record<string, string>; user?: unknown } = { headers }
    getSessionMock.mockResolvedValue({ id: 'user-1', email: 'alice@example.com' })

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true)

    expect(getSessionMock).toHaveBeenCalledWith(headers)
    expect(request.user).toEqual({ id: 'user-1', email: 'alice@example.com' })
  })

  it('未登录或会话过期时抛出 401 BusinessException', async () => {
    const request: { headers: Record<string, string>; user?: unknown } = {
      headers: { cookie: '' },
    }
    getSessionMock.mockResolvedValue(null)

    try {
      await guard.canActivate(createContext(request))
      expect.unreachable('应当抛出 401 异常')
    } catch (error) {
      expect(error).toBeInstanceOf(BusinessException)
      const exception = error as BusinessException
      expect(exception.code).toBe(ErrorCode.Unauthorized)
      expect(exception.messageKey).toBe(MessageKey.Unauthorized)
      expect(exception.getStatus()).toBe(HttpStatus.UNAUTHORIZED)
    }

    expect(request.user).toBeUndefined()
  })
})
