import { Inject, Injectable } from '@nestjs/common'
import type { Database, DbTransaction } from '@repo/db'
import { DATABASE } from './database.constants.js'

@Injectable()
export class DatabaseTransactionService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  run<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T> {
    return this.db.transaction(fn)
  }
}
