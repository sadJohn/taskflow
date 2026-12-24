import { Logger, Module, type OnApplicationShutdown } from '@nestjs/common'
import { db, pool } from './database.client.js'
import { DATABASE } from './database.constants.js'
import { DatabaseTransactionService } from './database-transaction.service.js'

@Module({
  providers: [{ provide: DATABASE, useValue: db }, DatabaseTransactionService],
  exports: [DATABASE, DatabaseTransactionService],
})
export class DatabaseModule implements OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseModule.name)

  // 连接池必须晚于 HTTP 排空关闭：onModuleDestroy 早于 httpServer.close()，
  // 此时在途请求仍会查询数据库，提前关池会让它们报错或挂起
  async onApplicationShutdown(): Promise<void> {
    await pool.end()
    this.logger.log('数据库连接已关闭')
  }
}
