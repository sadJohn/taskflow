import { Logger, Module, type OnModuleDestroy } from '@nestjs/common'
import { db, pool } from './database.client.js'
import { DATABASE } from './database.constants.js'
import { DatabaseTransactionService } from './database-transaction.service.js'

@Module({
  providers: [{ provide: DATABASE, useValue: db }, DatabaseTransactionService],
  exports: [DATABASE, DatabaseTransactionService],
})
export class DatabaseModule implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseModule.name)

  async onModuleDestroy(): Promise<void> {
    await pool.end()
    this.logger.log('数据库连接已关闭')
  }
}
