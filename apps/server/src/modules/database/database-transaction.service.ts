import { setTimeout as sleep } from 'node:timers/promises'
import { Inject, Injectable, Logger } from '@nestjs/common'
import type { Database, DbTransaction } from '@repo/db'
import { DATABASE } from './database.constants.js'

export interface TransactionRetryOptions {
  /** 最大尝试次数（含首次执行），默认 3 */
  maxAttempts?: number
  /** 首次退避基数（毫秒），按 2 的幂次递增并叠加 50%~100% 抖动，默认 50 */
  baseDelayMs?: number
  /** 重试总时限（毫秒），超出后不再发起新的尝试，默认 2000 */
  maxElapsedMs?: number
}

const DEFAULT_MAX_ATTEMPTS = 3
const DEFAULT_BASE_DELAY_MS = 50
const DEFAULT_MAX_ELAPSED_MS = 2_000
const MAX_CAUSE_DEPTH = 5

// 仅重试瞬时故障：序列化失败、死锁、数据库连接异常（SQLSTATE 08 类）、实例启停（57Pxx）与 Node 网络错误
const RETRYABLE_ERROR_CODES = new Set([
  '40001',
  '40P01',
  '08001',
  '08003',
  '08004',
  '08006',
  '57P01',
  '57P02',
  '57P03',
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'EPIPE',
  'ETIMEDOUT',
])

interface ErrorWithCode {
  code?: unknown
  cause?: unknown
}

function findErrorCode(error: unknown, predicate: (code: string) => boolean): boolean {
  let current: unknown = error
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
    if (current === null || typeof current !== 'object') return false
    const { code, cause } = current as ErrorWithCode
    if (typeof code === 'string' && predicate(code)) return true
    current = cause
  }
  return false
}

function isRetryableError(error: unknown): boolean {
  return findErrorCode(error, (code) => RETRYABLE_ERROR_CODES.has(code))
}

function computeBackoffDelay(attempt: number, baseDelayMs: number): number {
  const exponential = baseDelayMs * 2 ** (attempt - 1)
  return Math.round(exponential * (0.5 + Math.random() * 0.5))
}

@Injectable()
export class DatabaseTransactionService {
  private readonly logger = new Logger(DatabaseTransactionService.name)

  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /**
   * 执行事务。默认不重试；仅当调用方显式传入 retry 配置时启用。
   * 启用重试要求 fn 内不存在不可重放的外部副作用（缓存失效、队列入队、推送等应放在事务提交之后）。
   */
  async run<T>(fn: (tx: DbTransaction) => Promise<T>, retry?: TransactionRetryOptions): Promise<T> {
    if (!retry) return this.db.transaction(fn)

    const maxAttempts = Math.max(1, Math.floor(retry.maxAttempts ?? DEFAULT_MAX_ATTEMPTS))
    const baseDelayMs = Math.max(0, retry.baseDelayMs ?? DEFAULT_BASE_DELAY_MS)
    const maxElapsedMs = Math.max(0, retry.maxElapsedMs ?? DEFAULT_MAX_ELAPSED_MS)
    const deadline = Date.now() + maxElapsedMs

    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.db.transaction(fn)
      } catch (error) {
        if (attempt >= maxAttempts || !isRetryableError(error)) throw error
        const delayMs = computeBackoffDelay(attempt, baseDelayMs)
        if (Date.now() + delayMs >= deadline) throw error
        this.logger.warn({ attempt, maxAttempts, delayMs, err: error }, '事务执行失败，准备重试')
        await sleep(delayMs)
      }
    }
  }
}
