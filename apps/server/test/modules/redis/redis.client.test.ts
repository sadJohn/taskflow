import type { Redis } from 'ioredis'
import { describe, expect, it, vi } from 'vitest'
import { closeRedisClient, createRedisClient } from '../../../src/modules/redis/redis.client.js'

describe('createRedisClient', () => {
  it('Redis 不可达时命令快速失败且不产生未处理的 error 事件', async () => {
    const client = createRedisClient('redis://127.0.0.1:1')
    const startedAt = Date.now()

    await expect(client.get('key')).rejects.toThrow()
    expect(Date.now() - startedAt).toBeLessThan(1000)

    await closeRedisClient(client)
    await vi.waitFor(() => expect(client.status).toBe('end'))
  })
})

describe('closeRedisClient', () => {
  it('未配置 Redis（null）时安全返回', async () => {
    await expect(closeRedisClient(null)).resolves.toBeUndefined()
  })

  it('已就绪时先 quit，quit 失败则降级 disconnect', async () => {
    const quit = vi.fn().mockRejectedValueOnce(new Error('quit failed'))
    const disconnect = vi.fn()
    const fake = { status: 'ready', quit, disconnect } as unknown as Redis

    await closeRedisClient(fake)

    expect(quit).toHaveBeenCalledOnce()
    expect(disconnect).toHaveBeenCalledOnce()
  })

  it('未就绪时直接 disconnect 而不调用 quit', async () => {
    const quit = vi.fn()
    const disconnect = vi.fn()
    const fake = { status: 'reconnecting', quit, disconnect } as unknown as Redis

    await closeRedisClient(fake)

    expect(quit).not.toHaveBeenCalled()
    expect(disconnect).toHaveBeenCalledOnce()
  })
})
