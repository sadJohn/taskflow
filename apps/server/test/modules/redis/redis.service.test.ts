import type { Redis } from 'ioredis'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConfigService } from '../../../src/config/config.service.js'
import { RedisService } from '../../../src/modules/redis/redis.service.js'

const { createRedisClientMock, closeRedisClientMock } = vi.hoisted(() => ({
  createRedisClientMock: vi.fn(),
  closeRedisClientMock: vi.fn(),
}))

vi.mock('../../../src/modules/redis/redis.client.js', () => ({
  createRedisClient: createRedisClientMock,
  closeRedisClient: closeRedisClientMock,
}))

function configWithRedisUrl(url: string | undefined): ConfigService {
  return {
    get: (key: string) => (key === 'REDIS_URL' ? url : undefined),
  } as unknown as ConfigService
}

describe('RedisService', () => {
  beforeEach(() => {
    createRedisClientMock.mockReset()
    closeRedisClientMock.mockReset()
  })

  it('配置 REDIS_URL 时创建客户端，并在销毁时关闭连接', async () => {
    const fakeClient = { status: 'ready' } as unknown as Redis
    createRedisClientMock.mockReturnValue(fakeClient)
    closeRedisClientMock.mockResolvedValue(undefined)

    const service = new RedisService(configWithRedisUrl('redis://localhost:6379'))

    expect(createRedisClientMock).toHaveBeenCalledWith('redis://localhost:6379')
    expect(service.enabled).toBe(true)
    expect(service.isReady).toBe(true)

    await service.onApplicationShutdown()
    expect(closeRedisClientMock).toHaveBeenCalledWith(fakeClient)
  })

  it('未配置 REDIS_URL 时禁用连接，销毁时不关闭客户端', async () => {
    const service = new RedisService(configWithRedisUrl(undefined))

    expect(createRedisClientMock).not.toHaveBeenCalled()
    expect(service.enabled).toBe(false)
    expect(service.isReady).toBe(false)

    await service.onApplicationShutdown()
    expect(closeRedisClientMock).not.toHaveBeenCalled()
  })

  it('未配置 REDIS_URL 时 ping 返回 false 且不调用客户端', async () => {
    const service = new RedisService(configWithRedisUrl(undefined))

    await expect(service.ping()).resolves.toBe(false)
    expect(createRedisClientMock).not.toHaveBeenCalled()
  })

  it('客户端 ping 返回 PONG 时判定为 true', async () => {
    const pingMock = vi.fn().mockResolvedValue('PONG')
    createRedisClientMock.mockReturnValue({
      status: 'ready',
      ping: pingMock,
    } as unknown as Redis)

    const service = new RedisService(configWithRedisUrl('redis://localhost:6379'))

    await expect(service.ping()).resolves.toBe(true)
    expect(pingMock).toHaveBeenCalledOnce()
  })

  it('客户端 ping 抛错时返回 false 而不向外抛', async () => {
    const pingMock = vi.fn().mockRejectedValue(new Error('connection lost'))
    createRedisClientMock.mockReturnValue({
      status: 'ready',
      ping: pingMock,
    } as unknown as Redis)

    const service = new RedisService(configWithRedisUrl('redis://localhost:6379'))

    await expect(service.ping()).resolves.toBe(false)
  })
})
