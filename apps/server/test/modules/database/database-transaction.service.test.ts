import { Logger } from '@nestjs/common'
import type { Database, DbTransaction } from '@repo/db'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseTransactionService } from '../../../src/modules/database/database-transaction.service.js'

const fakeTx = {} as DbTransaction

function createService(
  transactionImpl: (fn: (tx: DbTransaction) => Promise<unknown>) => Promise<unknown>,
) {
  const transaction = vi.fn(transactionImpl)
  return {
    transaction,
    service: new DatabaseTransactionService({ transaction } as unknown as Database),
  }
}

function errorWithCode(code: string): Error {
  return Object.assign(new Error(`database error ${code}`), { code })
}

describe('DatabaseTransactionService', () => {
  let warnSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    warnSpy = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('未传 retry 配置时保持默认行为，不重试', async () => {
    const error = errorWithCode('40001')
    const { service, transaction } = createService(async () => {
      throw error
    })

    await expect(service.run(async () => 'never')).rejects.toBe(error)
    expect(transaction).toHaveBeenCalledTimes(1)
    expect(warnSpy).not.toHaveBeenCalled()
  })

  it('启用 retry 后在可重试错误上重新执行事务并返回成功结果', async () => {
    let calls = 0
    const { service, transaction } = createService(async (fn) => {
      calls += 1
      if (calls === 1) throw errorWithCode('40P01')
      return fn(fakeTx)
    })
    const fn = vi.fn(async (tx: DbTransaction) => {
      expect(tx).toBe(fakeTx)
      return 'ok'
    })

    await expect(service.run(fn, { baseDelayMs: 0 })).resolves.toBe('ok')
    expect(transaction).toHaveBeenCalledTimes(2)
    expect(fn).toHaveBeenCalledTimes(1)
    expect(warnSpy).toHaveBeenCalledWith(
      expect.objectContaining({ attempt: 1, maxAttempts: 3 }),
      '事务执行失败，准备重试',
    )
  })

  it.each(['40001', '40P01', '08006', '57P03', 'ECONNRESET'])(
    '对可重试错误码 %s 进行重试',
    async (code) => {
      const error = errorWithCode(code)
      let calls = 0
      const { service, transaction } = createService(async (fn) => {
        calls += 1
        if (calls === 1) throw error
        return fn(fakeTx)
      })

      await expect(service.run(async () => 'ok', { baseDelayMs: 0 })).resolves.toBe('ok')
      expect(transaction).toHaveBeenCalledTimes(2)
    },
  )

  it.each(['23505', '42P01'])('对不可重试错误码 %s 直接抛出', async (code) => {
    const error = errorWithCode(code)
    const { service, transaction } = createService(async () => {
      throw error
    })

    await expect(service.run(async () => 'never', { baseDelayMs: 0 })).rejects.toBe(error)
    expect(transaction).toHaveBeenCalledTimes(1)
    expect(warnSpy).not.toHaveBeenCalled()
  })

  it('对无错误码的普通业务错误不重试', async () => {
    const error = new Error('余额不足')
    const { service, transaction } = createService(async () => {
      throw error
    })

    await expect(service.run(async () => 'never', { baseDelayMs: 0 })).rejects.toBe(error)
    expect(transaction).toHaveBeenCalledTimes(1)
  })

  it('识别错误 cause 链上包装的可重试错误码', async () => {
    const wrapped = Object.assign(new Error('Failed query'), { cause: errorWithCode('40001') })
    let calls = 0
    const { service, transaction } = createService(async (fn) => {
      calls += 1
      if (calls === 1) throw wrapped
      return fn(fakeTx)
    })

    await expect(service.run(async () => 'ok', { baseDelayMs: 0 })).resolves.toBe('ok')
    expect(transaction).toHaveBeenCalledTimes(2)
  })

  it('达到 maxAttempts 后抛出最后一次错误，且每次重试记录 warn', async () => {
    const errors = [errorWithCode('40001'), errorWithCode('40P01'), errorWithCode('40001')]
    let calls = 0
    const { service, transaction } = createService(async () => {
      const error = errors[calls]
      calls += 1
      throw error
    })

    await expect(service.run(async () => 'never', { maxAttempts: 3, baseDelayMs: 0 })).rejects.toBe(
      errors[2],
    )
    expect(transaction).toHaveBeenCalledTimes(3)
    expect(warnSpy).toHaveBeenCalledTimes(2)
  })

  it('超出 maxElapsedMs 后不再发起新的尝试', async () => {
    const error = errorWithCode('40001')
    const { service, transaction } = createService(async () => {
      throw error
    })

    await expect(
      service.run(async () => 'never', { maxAttempts: 3, baseDelayMs: 1000, maxElapsedMs: 10 }),
    ).rejects.toBe(error)
    expect(transaction).toHaveBeenCalledTimes(1)
    expect(warnSpy).not.toHaveBeenCalled()
  })
})
