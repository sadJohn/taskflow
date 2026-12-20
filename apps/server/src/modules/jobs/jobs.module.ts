import { BullModule } from '@nestjs/bullmq'
import { type DynamicModule, Module } from '@nestjs/common'
import { env } from '../../config/env.js'
import { parseBullConnection } from './bull-connection.js'

/**
 * 全局队列核心配置：仅在配置 REDIS_URL 时注册 BullMQ 根连接。
 * 具体队列的注册、生产者与 Worker 处理器由各业务模块自行内聚，新增队列无需改动本模块。
 */
@Module({})
// biome-ignore lint/complexity/noStaticOnlyClass: NestJS 动态模块需通过类上的静态 register() 条件注册
export class JobsModule {
  static register(): DynamicModule {
    const redisUrl = env.REDIS_URL
    if (!redisUrl) {
      return { global: true, module: JobsModule }
    }

    return {
      global: true,
      module: JobsModule,
      imports: [BullModule.forRoot({ connection: parseBullConnection(redisUrl) })],
    }
  }
}
