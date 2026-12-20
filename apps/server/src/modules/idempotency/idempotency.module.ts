import { Module } from '@nestjs/common'
import { DatabaseModule } from '../database/database.module.js'
import { IdempotencyRepository } from './idempotency.repository.js'
import { IdempotencyService } from './idempotency.service.js'

@Module({
  imports: [DatabaseModule],
  providers: [IdempotencyRepository, IdempotencyService],
  exports: [IdempotencyRepository, IdempotencyService],
})
export class IdempotencyModule {}
