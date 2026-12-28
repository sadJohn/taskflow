import type { IncomingHttpHeaders } from 'node:http'
import { Injectable } from '@nestjs/common'
import { fromNodeHeaders } from 'better-auth/node'
import { isAdminEmail } from '../../config/admin-emails.js'
import { ConfigService } from '../../config/config.service.js'
import { auth } from './auth.js'

export interface SessionUser {
  id: string
  email: string
  isAdmin: boolean
}

@Injectable()
export class AuthService {
  constructor(private readonly config: ConfigService) {}

  /** 读取当前请求的会话；未登录或会话过期一律返回 null，由调用方决定如何处理。 */
  async getSession(headers: IncomingHttpHeaders): Promise<SessionUser | null> {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(headers) })
    if (!session) {
      return null
    }

    return {
      id: session.user.id,
      email: session.user.email,
      isAdmin: isAdminEmail(session.user.email, this.config.get('ADMIN_EMAILS')),
    }
  }
}
