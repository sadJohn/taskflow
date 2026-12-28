import type { Queue } from 'bullmq'
import type { Pool } from 'pg'
import { describe, expect, it, vi } from 'vitest'
import { ShutdownService } from '../../../src/common/lifecycle/shutdown.service.js'
import type { RedisService } from '../../../src/modules/redis/redis.service.js'

function createDeps() {
  const calls: string[] = []
  const notificationQueue = {
    close: vi.fn(async () => {
      calls.push('notification-queue')
    }),
  } as unknown as Queue
  const scheduleQueue = {
    close: vi.fn(async () => {
      calls.push('schedule-queue')
    }),
  } as unknown as Queue
  const knowledgeQueue = {
    close: vi.fn(async () => {
      calls.push('knowledge-queue')
    }),
  } as unknown as Queue
  const redisService = {
    close: vi.fn(async () => {
      calls.push('redis')
    }),
  } as unknown as RedisService
  const pool = {
    end: vi.fn(async () => {
      calls.push('db')
    }),
  } as unknown as Pool

  return { calls, notificationQueue, scheduleQueue, knowledgeQueue, redisService, pool }
}

describe('ShutdownService', () => {
  it('在应用关闭阶段按队列生产者 → Redis → 数据库的显式顺序释放资源', async () => {
    const { calls, notificationQueue, scheduleQueue, knowledgeQueue, redisService, pool } =
      createDeps()
    const service = new ShutdownService(
      notificationQueue,
      scheduleQueue,
      knowledgeQueue,
      redisService,
      pool,
    )

    expect((service as unknown as { onModuleDestroy?: unknown }).onModuleDestroy).toBeUndefined()

    await service.onApplicationShutdown()
    expect(calls).toEqual([
      'notification-queue',
      'schedule-queue',
      'knowledge-queue',
      'redis',
      'db',
    ])
  })

  it('未注册生产者队列时跳过队列关闭，仍按序关闭 Redis 与数据库', async () => {
    const { calls, redisService, pool } = createDeps()
    const service = new ShutdownService(undefined, undefined, undefined, redisService, pool)

    await service.onApplicationShutdown()
    expect(calls).toEqual(['redis', 'db'])
  })
})
