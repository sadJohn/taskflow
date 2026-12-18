import { Global, Inject, Logger, Module, type OnModuleDestroy } from '@nestjs/common'
import { createDatabase } from '@repo/db'
import { ConfigService } from '../config/config.service.js'
import { DATABASE_CLIENT, DATABASE } from './database.constants.js'



export type DatabaseClient = ReturnType<typeof createDatabase>
export type Database = DatabaseClient['db']

@Global()
@Module({
  providers: [
    {
      provide: DATABASE_CLIENT,
      useFactory: (configService: ConfigService) =>
        createDatabase(configService.get('DATABASE_URL')),
      inject: [ConfigService],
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
