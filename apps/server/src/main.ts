import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { type NestNodeApplication, NodeAdapter } from '@nestjs/platform-node'
import { AI_CONVERSATION_ID_HEADER, IDEMPOTENCY_KEY_HEADER } from '@repo/shared'
import { toNodeHandler } from 'better-auth/node'
import { Logger } from 'nestjs-pino'
import { AppModule } from './app.module.js'
import { registerGlobalMiddleware } from './common/middleware/register-global-middleware.js'
import { REQUEST_ID_HEADER } from './common/middleware/request-id.middleware.js'
import { resolveAllowedCorsOrigin } from './config/cors.js'
import { env } from './config/env.js'
import { auth } from './modules/auth/auth.js'

async function bootstrap(): Promise<void> {
  // Nest v12.3+ 推荐 NodeAdapter：直接跑在 node:http 上，请求/响应仍兼容 Express 风格 API
  // trustProxy 限定为本机回环与容器私有网段（Caddy 反代），使 req.ip 取 X-Forwarded-For 中的真实客户端 IP
  const adapter = new NodeAdapter({ trustProxy: ['loopback', 'linklocal', 'uniquelocal'] })
  const app = await NestFactory.create<NestNodeApplication>(AppModule, adapter, {
    bodyParser: false,
    bufferLogs: true,
  })
  app.useLogger(app.get(Logger))
  app.flushLogs()

  app.setGlobalPrefix('api')
  // 必须早于 enableCors 注册：CORS 预检 OPTIONS 直接响应，不会继续进入后续中间件
  registerGlobalMiddleware(app)
  // 跨域来源来自 CORS_ORIGINS；留空时开发放行所有、生产默认关闭
  app.enableCors({
    origin: resolveAllowedCorsOrigin({ corsOrigins: env.CORS_ORIGINS, nodeEnv: env.NODE_ENV }),
    credentials: true,
    exposedHeaders: [
      REQUEST_ID_HEADER,
      'Retry-After',
      'RateLimit-Limit',
      'RateLimit-Remaining',
      'RateLimit-Reset',
      AI_CONVERSATION_ID_HEADER,
    ],
    allowedHeaders: ['Content-Type', 'Authorization', REQUEST_ID_HEADER, IDEMPOTENCY_KEY_HEADER],
  })
  app.enableShutdownHooks()

  app.use('/api/auth', toNodeHandler(auth))
  app.useBodyParser('json')
  app.useBodyParser('urlencoded', { extended: true })

  // 显式监听所有网卡：容器内需接受来自反向代理和其它容器的连接
  await app.listen(env.PORT, '0.0.0.0')
}

void bootstrap()
