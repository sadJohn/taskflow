import { Injectable } from '@nestjs/common'
import { IdempotencyRepository } from '../../idempotency/idempotency.repository.js'
import { IDEMPOTENCY_RECORD_RETENTION_MS } from '../schedule.constants.js'

@Injectable()
export class IdempotencyCleanupService {
  constructor(private readonly repository: IdempotencyRepository) {}

  async run(now: Date): Promise<{ deleted: number }> {
    const cutoff = new Date(now.getTime() - IDEMPOTENCY_RECORD_RETENTION_MS)
    const deleted = await this.repository.deleteOlderThan(cutoff)
    return { deleted }
  }
}
