import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common'
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core'
import { AppController } from './app.controller.js'
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js'
import { AuthGuard } from './common/guards/auth.guard.js'
import { ResponseInterceptor } from './common/interceptors/response.interceptor.js'
import { AccessLogMiddleware } from './common/middleware/access-log.middleware.js'
import { RequestIdMiddleware } from './common/middleware/request-id.middleware.js'
import { SecurityHeadersMiddleware } from './common/middleware/security-headers.middleware.js'
import { ConfigModule } from './config/config.module.js'
import { AuthModule } from './modules/auth/auth.module.js'
import { DatabaseModule } from './modules/database/database.module.js'
import { MeController } from './modules/me/me.controller.js'

@Module({
  imports: [ConfigModule, DatabaseModule, AuthModule],
  controllers: [AppController, MeController],
  providers: [
    AuthGuard,
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(RequestIdMiddleware, SecurityHeadersMiddleware, AccessLogMiddleware)
      .forRoutes('*')
  }
}
