import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common'
import type { NodeRequest } from '@nestjs/platform-node'
import { ErrorCode } from '@repo/shared'
import { AuthService } from '../../modules/auth/auth.service.js'
import type { AuthenticatedRequest } from '../decorators/current-user.decorators.js'
import { BusinessException } from '../exceptions/business.exception.js'

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<NodeRequest>()
    const user = await this.authService.getSession(request.headers)

    if (!user) {
      throw new BusinessException(ErrorCode.Unauthorized)
    }

    ;(request as AuthenticatedRequest).user = user

    return true
  }
}
