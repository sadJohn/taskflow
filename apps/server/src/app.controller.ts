import { Controller, Get, HttpStatus, Inject, Logger } from '@nestjs/common'
import { ErrorCode, MessageKey } from '@repo/shared'
import { BusinessException } from './common/exceptions/business.exception.js'
import { DATABASE } from './database/database.constants.js'
import type { Database } from './database/database.module.js'

interface HealthResult {
  status: string
  result: number
}

@Controller('health')
export class AppController {
  private readonly logger = new Logger(AppController.name)

  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get()
  async check(): Promise<HealthResult> {
    try {
      const result = await this.db.execute('SELECT 1 AS result')
      const queryResult = Array.isArray(result) ? result[0] : result
      const value = queryResult?.rows[0]?.result

      return { status: 'ok', result: typeof value === 'number' ? value : Number(value ?? 0) }
    } catch (error) {
      this.logger.error(
        '健康检查数据库查询失败',
        error instanceof Error ? error.stack : String(error),
      )
      throw new BusinessException(
        ErrorCode.ServiceUnavailable,
        MessageKey.ServiceUnavailable,
        undefined,
        HttpStatus.SERVICE_UNAVAILABLE,
      )
    }
  }
}
