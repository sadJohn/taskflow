import type { NotificationDto } from '@repo/shared'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { ConfigService } from '../../src/config/config.service.js'
import { closeRedisClient, createRedisClient } from '../../src/modules/redis/redis.client.js'
import type { RedisService } from '../../src/modules/redis/redis.service.js'
import { SseEvents } from '../../src/modules/sse/sse-events.js'
import {
  NOTIFICATION_CHANNEL,
  PRESENCE_CHANNEL,
  SsePubSubService,
} from '../../src/modules/sse/sse-pubsub.service.js'
import { loadTestRedisUrl } from './helpers.js'

const redisUrl = loadTestRedisUrl(15)
const config = { get: () => redisUrl } as unknown as ConfigService

const notification: NotificationDto = {
  id: 'n-cross-instance',
  type: 'task_assigned',
  taskId: 't1',
  data: { taskId: 't1', title: '任务', actorId: 'u1' },
  readAt: null,
  createdAt: '2026-12-20T10:00:00.000Z',
}

function createInstance() {
  const client = createRedisClient(redisUrl)
  const redisService = {
    enabled: true,
    isReady: true,
    getClient: () => client,
  } as unknown as RedisService
  const events = new SseEvents()
  return {
    client,
    events,
    pubsub: new SsePubSubService(redisService, config, events),
  }
}

const instanceA = createInstance()
const instanceB = createInstance()

beforeAll(async () => {
  instanceA.pubsub.onModuleInit()
  instanceB.pubsub.onModuleInit()
  // Redis pub/sub 是全局频道：等待两个实例的 subscriber 均完成订阅再开始断言
  await vi.waitFor(async () => {
    const nums = (await instanceA.client.pubsub(
      'NUMSUB',
      PRESENCE_CHANNEL,
      NOTIFICATION_CHANNEL,
    )) as [string, number, string, number]
    // 其他进程/测试实例也可能订阅同频道，只要求本测试两个实例均已就绪
    expect(nums[1]).toBeGreaterThanOrEqual(2)
    expect(nums[3]).toBeGreaterThanOrEqual(2)
  })
})

afterAll(async () => {
  await Promise.all([
    instanceA.pubsub.onModuleDestroy(),
    instanceB.pubsub.onModuleDestroy(),
    closeRedisClient(instanceA.client),
    closeRedisClient(instanceB.client),
  ])
})

describe('SsePubSubService 跨实例扇出（真实 Redis）', () => {
  it('实例 A 发布通知：A 本地直投一次，B 经 Redis pub/sub 收到一次', async () => {
    const deliveredA = vi.fn()
    const deliveredB = vi.fn()
    instanceA.events.on('notification.deliver', deliveredA)
    instanceB.events.on('notification.deliver', deliveredB)

    instanceA.events.emit('notification.publish', { userId: 'u2', notification })

    await vi.waitFor(() => {
      expect(deliveredB).toHaveBeenCalledTimes(1)
    })
    expect(deliveredA).toHaveBeenCalledTimes(1)
    expect(deliveredA).toHaveBeenCalledWith({ userId: 'u2', notification })
    expect(deliveredB).toHaveBeenCalledWith({ userId: 'u2', notification })
  })

  it('实例 A 发布在线变更：B 经 Redis pub/sub 收到同一 watchers 与 change', async () => {
    const deliveredB = vi.fn()
    instanceB.events.on('presence.deliver', deliveredB)

    instanceA.events.emit('presence.publish', {
      watchers: ['u2', 'u3'],
      change: { userId: 'u1', online: true },
    })

    await vi.waitFor(() => {
      expect(deliveredB).toHaveBeenCalledTimes(1)
    })
    expect(deliveredB).toHaveBeenCalledWith({
      watchers: ['u2', 'u3'],
      change: { userId: 'u1', online: true },
    })
  })
})
