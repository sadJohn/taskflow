import { Controller, Get, HttpStatus, Logger } from '@nestjs/common'
import { ErrorCode, MessageKey } from '@repo/shared'
import { BusinessException } from './common/exceptions/business.exception.js'
import { db } from './modules/database/database.client.js'

interface HealthResult {
  status: string
  result: number
}

@Controller('health')
export class AppController {
  private readonly logger = new Logger(AppController.name)

  @Get()
  async check(): Promise<HealthResult> {
    try {
      const result = await db.execute('SELECT 1 AS result')
      const queryResult = Array.isArray(result) ? result[0] : result
      const value = queryResult?.rows[0]?.result

      return {
        status: 'ok',
        result: typeof value === 'number' ? value : Number(value ?? 0),
      }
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
