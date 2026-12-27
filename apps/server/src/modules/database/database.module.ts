import { Module } from '@nestjs/common'
import { db, pool } from './database.client.js'
import { DATABASE, DATABASE_POOL } from './database.constants.js'
import { DatabaseTransactionService } from './database-transaction.service.js'

@Module({
  providers: [
    { provide: DATABASE, useValue: db },
    { provide: DATABASE_POOL, useValue: pool },
    DatabaseTransactionService,
  ],
  exports: [DATABASE, DATABASE_POOL, DatabaseTransactionService],
})
export class DatabaseModule {}
