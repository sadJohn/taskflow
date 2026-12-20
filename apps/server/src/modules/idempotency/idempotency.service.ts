import { HttpStatus, Injectable } from '@nestjs/common'
import type { DbExecutor } from '@repo/db'
import { ErrorCode, MessageKey } from '@repo/shared'
import { uuidv7 } from 'uuidv7'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { DatabaseTransactionService } from '../database/database-transaction.service.js'
import { IdempotencyRepository } from './idempotency.repository.js'
import { hashIdempotencyRequest } from './request-hash.js'

export const IDEMPOTENCY_SCOPES = {
  TaskCreate: 'task.create',
  ProjectCreate: 'project.create',
} as const

export type IdempotencyScope = (typeof IDEMPOTENCY_SCOPES)[keyof typeof IDEMPOTENCY_SCOPES]

export interface IdempotencyExecuteParams<T> {
  userId: string
  scope: IdempotencyScope
  key: string
  request: unknown
  run: (tx: DbExecutor) => Promise<T>
}

export interface IdempotencyResult<T> {
  value: T
  replayed: boolean
}

@Injectable()
export class IdempotencyService {
  constructor(
    private readonly repository: IdempotencyRepository,
    private readonly transactions: DatabaseTransactionService,
  ) {}

  async execute<T>(params: IdempotencyExecuteParams<T>): Promise<IdempotencyResult<T>> {
    const requestHash = hashIdempotencyRequest(params.request)
    return this.transactions.run(async (tx) => {
      const id = uuidv7()
      const inserted = await this.repository.insertIfAbsent(
        {
          id,
          userId: params.userId,
          scope: params.scope,
          key: params.key,
          requestHash,
        },
        tx,
      )
      if (!inserted) {
        // 并发同键的 INSERT 会被唯一索引阻塞到首事务提交；此时读取到的是已提交结果
        const existing = await this.repository.findByKey(
          params.userId,
          params.scope,
          params.key,
          tx,
        )
        if (!existing) {
          throw new Error('幂等记录缺失')
        }
        if (existing.requestHash !== requestHash) {
          throw new BusinessException(
            ErrorCode.IdempotencyKeyConflict,
            MessageKey.IdempotencyKeyConflict,
            undefined,
            HttpStatus.CONFLICT,
          )
        }
        return { value: existing.responseData as T, replayed: true }
      }
      const value = await params.run(tx)
      await this.repository.saveResponse(id, value, tx)
      return { value, replayed: false }
    })
  }
}
