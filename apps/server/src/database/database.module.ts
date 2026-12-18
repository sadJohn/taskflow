import { Global, Inject, Logger, Module, type OnModuleDestroy } from '@nestjs/common'
import { type DatabaseClient, databaseClient } from './database.client.js'
import { DATABASE, DATABASE_CLIENT } from './database.constants.js'

export type { Database, DatabaseClient } from './database.client.js'

@Global()
@Module({
  providers: [
    {
      provide: DATABASE_CLIENT,
      useValue: databaseClient,
    },
    {
      provide: DATABASE,
      useFactory: (client: DatabaseClient) => client.db,
      inject: [DATABASE_CLIENT],
    },
  ],
  exports: [DATABASE],
})
export class DatabaseModule implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseModule.name)

  constructor(@Inject(DATABASE_CLIENT) private readonly databaseClient: DatabaseClient) {}

  async onModuleDestroy(): Promise<void> {
    await this.databaseClient.pool.end()
    this.logger.log('数据库连接已关闭')
  }
}
