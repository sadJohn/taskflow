import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { IdempotencyRepository } from '../../../src/modules/idempotency/idempotency.repository.js'
import { IdempotencyCleanupService } from '../../../src/modules/schedules/idempotency-cleanup/idempotency-cleanup.service.js'
import { IDEMPOTENCY_RECORD_RETENTION_MS } from '../../../src/modules/schedules/schedule.constants.js'

const { deleteOlderThanMock } = vi.hoisted(() => ({
  deleteOlderThanMock: vi.fn(),
}))

const service = new IdempotencyCleanupService({
  deleteOlderThan: deleteOlderThanMock,
} as unknown as IdempotencyRepository)

beforeEach(() => {
  deleteOlderThanMock.mockReset()
  deleteOlderThanMock.mockResolvedValue(0)
})

describe('IdempotencyCleanupService.run', () => {
  it('以 7 天前为截止时间删除过期幂等记录', async () => {
    deleteOlderThanMock.mockResolvedValue(3)
    const now = new Date('2026-12-20T03:00:00.000Z')

    await expect(service.run(now)).resolves.toEqual({ deleted: 3 })
    expect(deleteOlderThanMock).toHaveBeenCalledWith(
      new Date(now.getTime() - IDEMPOTENCY_RECORD_RETENTION_MS),
    )
  })
})
