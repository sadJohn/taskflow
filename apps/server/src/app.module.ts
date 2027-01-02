import { Module } from '@nestjs/common'
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core'
import { LoggerModule } from 'nestjs-pino'
import { AppController } from './app.controller.js'
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js'
import { AuthGuard } from './common/guards/auth.guard.js'
import { ResponseInterceptor } from './common/interceptors/response.interceptor.js'
import { ShutdownService } from './common/lifecycle/shutdown.service.js'
import { resolvePinoHttpOptions } from './common/logging/pino.config.js'
import { RateLimitModule } from './common/rate-limit/rate-limit.module.js'
import { ConfigModule } from './config/config.module.js'
import { env } from './config/env.js'
import { AiModule } from './modules/ai/ai.module.js'
import { AiModelModule } from './modules/ai/ai-model.module.js'
import { KnowledgeQueueModule } from './modules/ai/knowledge/queue/knowledge-queue.module.js'
import { AuthModule } from './modules/auth/auth.module.js'
import { CommentModule } from './modules/comments/comment.module.js'
import { DashboardModule } from './modules/dashboard/dashboard.module.js'
import { DatabaseModule } from './modules/database/database.module.js'
import { JobsModule } from './modules/jobs/jobs.module.js'
import { MeModule } from './modules/me/me.module.js'
import { NotificationsModule } from './modules/notifications/notifications.module.js'
import { NotificationQueueModule } from './modules/notifications/queue/notification-queue.module.js'
import { OrganizationModule } from './modules/organizations/organization.module.js'
import { ProjectModule } from './modules/projects/project.module.js'
import { RedisModule } from './modules/redis/redis.module.js'
import { ScheduleQueueModule } from './modules/schedules/schedule-queue.module.js'
import { SseModule } from './modules/sse/sse.module.js'
import { StorageModule } from './modules/storage/storage.module.js'
import { TaskModule } from './modules/tasks/task.module.js'

@Module({
  imports: [
    LoggerModule.forRoot({ pinoHttp: resolvePinoHttpOptions(env.NODE_ENV) }),
    ConfigModule,
    DatabaseModule,
    RedisModule,
    RateLimitModule,
    JobsModule.register(),
    NotificationQueueModule.register(),
    ScheduleQueueModule.register(),
    KnowledgeQueueModule.register(),
    AiModelModule,
    AiModule,
    AuthModule,
    DashboardModule,
    TaskModule,
    OrganizationModule,
    ProjectModule,
    CommentModule,
    NotificationsModule,
    SseModule,
    StorageModule,
    MeModule,
  ],
  controllers: [AppController],
  providers: [
    ShutdownService,
    AuthGuard,
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
