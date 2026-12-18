import { Logger, Module, type OnModuleDestroy } from '@nestjs/common'
import { pool } from './database.client.js'

@Module({})
export class DatabaseModule implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseModule.name)

  async onModuleDestroy(): Promise<void> {
    await pool.end()
    this.logger.log('数据库连接已关闭')
  }
}
