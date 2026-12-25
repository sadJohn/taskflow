import { Controller, Get, Logger } from '@nestjs/common'
import { ErrorCode } from '@repo/shared'
import { BusinessException } from './common/exceptions/business.exception.js'
import { db } from './modules/database/database.client.js'
import { RedisService } from './modules/redis/redis.service.js'

export interface LivenessResult {
  status: 'ok'
}

export interface ReadinessResult {
  status: 'ok'
  database: 'ok'
  redis: 'ok' | 'disabled'
}

@Controller('health')
export class AppController {
  private readonly logger = new Logger(AppController.name)

  constructor(private readonly redis: RedisService) {}

  // 存活探针不访问任何依赖：数据库/Redis 故障时进程本身仍存活，不应触发容器重启
  @Get('live')
  live(): LivenessResult {
    return { status: 'ok' }
  }

  @Get('ready')
  async ready(): Promise<ReadinessResult> {
    try {
      await db.execute('SELECT 1 AS result')
    } catch (error) {
      this.logger.error(
        { database: 'error', err: error instanceof Error ? error : new Error(String(error)) },
        '健康检查数据库查询失败',
      )
      throw new BusinessException(ErrorCode.ServiceUnavailable)
    }

    const redisStatus = this.redis.enabled
      ? (await this.redis.ping())
        ? 'ok'
        : 'down'
      : 'disabled'
    if (redisStatus === 'down') {
      this.logger.error({ redis: redisStatus }, '健康检查 Redis 连接失败')
      throw new BusinessException(ErrorCode.ServiceUnavailable)
    }

    return {
      status: 'ok',
      database: 'ok',
      redis: redisStatus,
    }
  }
}
