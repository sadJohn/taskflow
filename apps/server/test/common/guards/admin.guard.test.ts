import { type ExecutionContext, HttpStatus } from '@nestjs/common'
import { ErrorCode, MessageKey } from '@repo/shared'
import { describe, expect, it } from 'vitest'
import type { AuthenticatedRequest } from '../../../src/common/decorators/current-user.decorators.js'
import { BusinessException } from '../../../src/common/exceptions/business.exception.js'
import { AdminGuard } from '../../../src/common/guards/admin.guard.js'

function contextFor(user: unknown): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) as Partial<AuthenticatedRequest> }),
  } as unknown as ExecutionContext
}

describe('AdminGuard', () => {
  const guard = new AdminGuard()

  it('管理员放行', () => {
    expect(
      guard.canActivate(contextFor({ id: 'u1', email: 'admin@example.com', isAdmin: true })),
    ).toBe(true)
  })

  it('非管理员抛出 403 Forbidden', () => {
    expect(() =>
      guard.canActivate(contextFor({ id: 'u2', email: 'u@example.com', isAdmin: false })),
    ).toThrow(BusinessException)
    try {
      guard.canActivate(contextFor({ id: 'u2', email: 'u@example.com', isAdmin: false }))
    } catch (error) {
      expect((error as BusinessException).code).toBe(ErrorCode.Forbidden)
      expect((error as BusinessException).messageKey).toBe(MessageKey.Forbidden)
      expect((error as BusinessException).getStatus()).toBe(HttpStatus.FORBIDDEN)
    }
  })

  it('request 上没有用户时同样拒绝', () => {
    expect(() => guard.canActivate(contextFor(undefined))).toThrow(BusinessException)
  })
})
