import { beforeEach, describe, expect, it, vi } from 'vitest'

const { poolEndMock } = vi.hoisted(() => ({
  poolEndMock: vi.fn(),
}))

vi.mock('../../../src/modules/database/database.client.js', () => ({
  db: {},
  pool: { end: poolEndMock },
}))

import { DatabaseModule } from '../../../src/modules/database/database.module.js'

describe('DatabaseModule', () => {
  beforeEach(() => {
    poolEndMock.mockReset()
    poolEndMock.mockResolvedValue(undefined)
  })

  it('在应用关闭阶段关闭连接池，而非模块销毁阶段', async () => {
    const module = new DatabaseModule()

    expect((module as unknown as { onModuleDestroy?: unknown }).onModuleDestroy).toBeUndefined()

    await module.onApplicationShutdown()
    expect(poolEndMock).toHaveBeenCalledOnce()
  })
})
