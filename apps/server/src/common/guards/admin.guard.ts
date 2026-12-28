import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common'
import { ErrorCode } from '@repo/shared'
import type { AuthenticatedRequest } from '../decorators/current-user.decorators.js'
import { BusinessException } from '../exceptions/business.exception.js'

/** 管理员守卫：需配合 AuthGuard 使用，依赖 AuthGuard 写入的 request.user。 */
@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Partial<AuthenticatedRequest>>()
    if (!request.user?.isAdmin) {
      throw new BusinessException(ErrorCode.Forbidden)
    }
    return true
  }
}
