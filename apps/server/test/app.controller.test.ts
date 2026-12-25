import { ErrorCode } from '@repo/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppController } from '../src/app.controller.js'
import { BusinessException } from '../src/common/exceptions/business.exception.js'
import type { RedisService } from '../src/modules/redis/redis.service.js'

const { executeMock } = vi.hoisted(() => ({
  executeMock: vi.fn(),
}))

vi.mock('../src/modules/database/database.client.js', () => ({
  db: { execute: executeMock },
}))

function redisStub(overrides: Partial<Pick<RedisService, 'enabled' | 'ping'>>): RedisService {
  return {
    enabled: overrides.enabled ?? false,
    ping: overrides.ping ?? vi.fn().mockResolvedValue(false),
  } as unknown as RedisService
}

describe('AppController', () => {
  beforeEach(() => {
    executeMock.mockReset()
  })

  describe('live', () => {
    it('存活探针不检查任何外部依赖', () => {
      const ping = vi.fn()
      const controller = new AppController(redisStub({ enabled: true, ping }))

      expect(controller.live()).toEqual({ status: 'ok' })
      expect(executeMock).not.toHaveBeenCalled()
      expect(ping).not.toHaveBeenCalled()
    })
  })

  describe('ready', () => {
    it('Redis 未配置时视为就绪，返回 disabled 且不调用 ping', async () => {
      executeMock.mockResolvedValue({ rows: [{ result: 1 }] })
      const ping = vi.fn()
      const controller = new AppController(redisStub({ enabled: false, ping }))

      await expect(controller.ready()).resolves.toEqual({
        status: 'ok',
        database: 'ok',
        redis: 'disabled',
      })
      expect(ping).not.toHaveBeenCalled()
    })

    it('数据库与 Redis 均正常时就绪', async () => {
      executeMock.mockResolvedValue({ rows: [{ result: 1 }] })
      const controller = new AppController(
        redisStub({ enabled: true, ping: vi.fn().mockResolvedValue(true) }),
      )

      await expect(controller.ready()).resolves.toEqual({
        status: 'ok',
        database: 'ok',
        redis: 'ok',
      })
    })

    it('Redis ping 失败时抛 503 未就绪', async () => {
      executeMock.mockResolvedValue({ rows: [{ result: 1 }] })
      const controller = new AppController(
        redisStub({ enabled: true, ping: vi.fn().mockResolvedValue(false) }),
      )

      const error = await controller.ready().catch((caught: unknown) => caught)
      expect(error).toBeInstanceOf(BusinessException)
      expect((error as BusinessException).code).toBe(ErrorCode.ServiceUnavailable)
      expect((error as BusinessException).getStatus()).toBe(503)
    })

    it('数据库失败时抛 503 未就绪且不再检查 Redis', async () => {
      executeMock.mockRejectedValue(new Error('db down'))
      const ping = vi.fn().mockResolvedValue(true)
      const controller = new AppController(redisStub({ enabled: true, ping }))

      const error = await controller.ready().catch((caught: unknown) => caught)
      expect(error).toBeInstanceOf(BusinessException)
      expect((error as BusinessException).code).toBe(ErrorCode.ServiceUnavailable)
      expect((error as BusinessException).getStatus()).toBe(503)
      expect(ping).not.toHaveBeenCalled()
    })
  })
})
