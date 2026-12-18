import { Controller, Get, HttpStatus, Req } from '@nestjs/common'
import type { NodeRequest } from '@nestjs/platform-node'
import { ErrorCode, MessageKey } from '@repo/shared'
import { fromNodeHeaders } from 'better-auth/node'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { auth } from '../auth/auth.js'

@Controller('me')
export class MeController {
  @Get()
  async getMe(@Req() request: NodeRequest) {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
    })

    if (!session) {
      throw new BusinessException(
        ErrorCode.Unauthorized,
        MessageKey.Unauthorized,
        undefined,
        HttpStatus.UNAUTHORIZED,
      )
    }

    return session
  }
}
