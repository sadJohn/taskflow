import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common'
import type { NodeRequest } from '@nestjs/platform-node'
import { ErrorCode, MessageKey } from '@repo/shared'
// biome-ignore lint/style/useImportType: emitDecoratorMetadata 依赖运行时引用供 NestJS 注入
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
      throw new BusinessException(
        ErrorCode.Unauthorized,
        MessageKey.Unauthorized,
        undefined,
        HttpStatus.UNAUTHORIZED,
      )
    }

    ;(request as AuthenticatedRequest).user = user

    return true
  }
}
