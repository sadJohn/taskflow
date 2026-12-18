import type { NestNodeApplication } from '@nestjs/platform-node'
import { AccessLogMiddleware } from './access-log.middleware.js'
import { RequestIdMiddleware } from './request-id.middleware.js'
import { SecurityHeadersMiddleware } from './security-headers.middleware.js'

/**
 * 在适配器层注册全局中间件，覆盖 /api/auth 等绕过 Nest 路由的处理器。
 * 注册顺序必须是 RequestId → SecurityHeaders → AccessLog，日志依赖 requestId 已生成。
 */
export function registerGlobalMiddleware(app: Pick<NestNodeApplication, 'use'>): void {
  const requestId = new RequestIdMiddleware()
  const securityHeaders = new SecurityHeadersMiddleware()
  const accessLog = new AccessLogMiddleware()

  app.use(requestId.use.bind(requestId))
  app.use(securityHeaders.use.bind(securityHeaders))
  app.use(accessLog.use.bind(accessLog))
}
