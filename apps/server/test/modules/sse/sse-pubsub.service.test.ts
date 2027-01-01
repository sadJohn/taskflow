import { Logger } from '@nestjs/common'
import type { NotificationDto } from '@repo/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConfigService } from '../../../src/config/config.service.js'
import type { RedisService } from '../../../src/modules/redis/redis.service.js'
import { SseEvents } from '../../../src/modules/sse/sse-events.js'
import {
  NOTIFICATION_CHANNEL,
  PRESENCE_CHANNEL,
  SsePubSubService,
} from '../../../src/modules/sse/sse-pubsub.service.js'

interface FakeSubscriber {
  status: string
  on: ReturnType<typeof vi.fn>
  subscribe: ReturnType<typeof vi.fn>
  quit: ReturnType<typeof vi.fn>
  disconnect: ReturnType<typeof vi.fn>
  emitMessage: (channel: string, raw: string) => void
}

const { subscriberInstances } = vi.hoisted(() => ({
  subscriberInstances: [] as FakeSubscriber[],
}))

vi.mock('ioredis', () => ({
  Redis: class {
    status = 'ready'
    on = vi.fn((event: string, handler: (channel: string, raw: string) => void) => {
      this.handlers.set(event, handler)
    })
    subscribe = vi.fn(async () => 2)
    quit = vi.fn(async () => 'OK')
    disconnect = vi.fn()
    private readonly handlers = new Map<string, (channel: string, raw: string) => void>()
    constructor() {
      subscriberInstances.push(this as unknown as FakeSubscriber)
    }
    emitMessage(channel: string, raw: string) {
      this.handlers.get('message')?.(channel, raw)
    }
  },
}))

const notification: NotificationDto = {
  id: 'n1',
  type: 'task_assigned',
  taskId: 't1',
  data: { taskId: 't1', title: '任务', actorId: 'u1' },
  readAt: null,
  createdAt: '2026-12-20T10:00:00.000Z',
}

function createFakeClient(publishImpl: ReturnType<typeof vi.fn> = vi.fn(() => Promise.resolve(1))) {
  return { publish: publishImpl }
}

function createFakeRedisService(client: ReturnType<typeof createFakeClient> | null) {
  return {
    enabled: client !== null,
    isReady: client !== null,
    getClient: () => client,
  } as unknown as RedisService
}

const fakeConfig = {
  get: () => 'redis://localhost:6379/0',
} as unknown as ConfigService

const nullUrlConfig = {
  get: () => null,
} as unknown as ConfigService

function createService(
  client: ReturnType<typeof createFakeClient> | null,
  sseEvents = new SseEvents(),
  config: ConfigService = fakeConfig,
) {
  return {
    service: new SsePubSubService(createFakeRedisService(client), config, sseEvents),
    sseEvents,
  }
}

describe('SsePubSubService', () => {
  beforeEach(() => {
    subscriberInstances.length = 0
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('onModuleInit 用单条 subscriber 订阅 presence 与 notification 两个频道', async () => {
    const client = createFakeClient()
    const { service } = createService(client)
    service.onModuleInit()

    expect(subscriberInstances).toHaveLength(1)
    expect(subscriberInstances[0]?.subscribe).toHaveBeenCalledWith(
      PRESENCE_CHANNEL,
      NOTIFICATION_CHANNEL,
    )
    await service.onModuleDestroy()
    expect(subscriberInstances[0]?.quit).toHaveBeenCalledTimes(1)
  })

  it('presence.publish：本地直投一次并向 presence 频道跨实例发布带 instanceId 的消息', async () => {
    const client = createFakeClient()
    const { service, sseEvents } = createService(client)
    const deliver = vi.fn()
    sseEvents.on('presence.deliver', deliver)
    service.onModuleInit()

    sseEvents.emit('presence.publish', {
      watchers: ['u2', 'u3'],
      change: { userId: 'u1', online: true },
    })
    await service.onModuleDestroy()

    expect(deliver).toHaveBeenCalledTimes(1)
    expect(deliver).toHaveBeenCalledWith({
      watchers: ['u2', 'u3'],
      change: { userId: 'u1', online: true },
    })
    expect(client.publish).toHaveBeenCalledTimes(1)
    const [channel, raw] = client.publish.mock.calls[0] as [string, string]
    expect(channel).toBe(PRESENCE_CHANNEL)
    const message = JSON.parse(raw) as {
      instanceId: string
      payload: { watchers: string[]; change: { userId: string; online: boolean } }
    }
    expect(typeof message.instanceId).toBe('string')
    expect(message.payload).toEqual({
      watchers: ['u2', 'u3'],
      change: { userId: 'u1', online: true },
    })
  })

  it('notification.publish：本地直投一次并向 notification 频道跨实例发布带 instanceId 的消息', async () => {
    const client = createFakeClient()
    const { service, sseEvents } = createService(client)
    const deliver = vi.fn()
    sseEvents.on('notification.deliver', deliver)
    service.onModuleInit()

    sseEvents.emit('notification.publish', { userId: 'u2', notification })
    await service.onModuleDestroy()

    expect(deliver).toHaveBeenCalledTimes(1)
    expect(deliver).toHaveBeenCalledWith({ userId: 'u2', notification })
    expect(client.publish).toHaveBeenCalledTimes(1)
    const [channel, raw] = client.publish.mock.calls[0] as [string, string]
    expect(channel).toBe(NOTIFICATION_CHANNEL)
    const message = JSON.parse(raw) as {
      instanceId: string
      payload: { userId: string; notification: NotificationDto }
    }
    expect(typeof message.instanceId).toBe('string')
    expect(message.payload).toEqual({ userId: 'u2', notification })
  })

  it('Redis 不可用时仍本地直投且安全降级', async () => {
    const { service, sseEvents } = createService(null)
    const presenceDeliver = vi.fn()
    const notificationDeliver = vi.fn()
    sseEvents.on('presence.deliver', presenceDeliver)
    sseEvents.on('notification.deliver', notificationDeliver)
    service.onModuleInit()

    expect(() =>
      sseEvents.emit('presence.publish', {
        watchers: ['u2'],
        change: { userId: 'u1', online: false },
      }),
    ).not.toThrow()
    expect(() =>
      sseEvents.emit('notification.publish', { userId: 'u2', notification }),
    ).not.toThrow()
    await service.onModuleDestroy()

    expect(presenceDeliver).toHaveBeenCalledTimes(1)
    expect(notificationDeliver).toHaveBeenCalledTimes(1)
    expect(subscriberInstances).toHaveLength(0)
  })

  it('publish 失败时仍已完成本地直投，仅记录 warn 不抛给调用方', async () => {
    const client = createFakeClient(vi.fn(() => Promise.reject(new Error('redis down'))))
    const { service, sseEvents } = createService(client)
    const deliver = vi.fn()
    sseEvents.on('notification.deliver', deliver)
    service.onModuleInit()

    expect(() =>
      sseEvents.emit('notification.publish', { userId: 'u2', notification }),
    ).not.toThrow()
    await service.onModuleDestroy()

    expect(deliver).toHaveBeenCalledTimes(1)
    expect(Logger.prototype.warn).toHaveBeenCalled()
  })

  it('subscriber 收到其他实例的合法 presence 与 notification 消息时仅本地投递不再 publish', async () => {
    const client = createFakeClient()
    const { service, sseEvents } = createService(client)
    const presenceDeliver = vi.fn()
    const notificationDeliver = vi.fn()
    sseEvents.on('presence.deliver', presenceDeliver)
    sseEvents.on('notification.deliver', notificationDeliver)
    service.onModuleInit()

    subscriberInstances[0]?.emitMessage(
      PRESENCE_CHANNEL,
      JSON.stringify({
        instanceId: 'other-instance',
        payload: { watchers: ['u2'], change: { userId: 'u1', online: true } },
      }),
    )
    subscriberInstances[0]?.emitMessage(
      NOTIFICATION_CHANNEL,
      JSON.stringify({ instanceId: 'other-instance', payload: { userId: 'u2', notification } }),
    )
    await service.onModuleDestroy()

    expect(presenceDeliver).toHaveBeenCalledWith({
      watchers: ['u2'],
      change: { userId: 'u1', online: true },
    })
    expect(notificationDeliver).toHaveBeenCalledWith({ userId: 'u2', notification })
    expect(client.publish).not.toHaveBeenCalled()
  })

  it('subscriber 过滤本实例回声且静默不 warn', async () => {
    const client = createFakeClient()
    const { service, sseEvents } = createService(client)
    const deliver = vi.fn()
    sseEvents.on('notification.deliver', deliver)
    service.onModuleInit()
    const ownInstanceId = (service as unknown as { instanceId: string }).instanceId

    subscriberInstances[0]?.emitMessage(
      NOTIFICATION_CHANNEL,
      JSON.stringify({ instanceId: ownInstanceId, payload: { userId: 'u2', notification } }),
    )
    await service.onModuleDestroy()

    expect(deliver).not.toHaveBeenCalled()
    expect(Logger.prototype.warn).not.toHaveBeenCalled()
    expect(client.publish).not.toHaveBeenCalled()
  })

  it('subscriber 忽略非法 JSON、非法 payload 与未知频道，仅记录 warn', async () => {
    const client = createFakeClient()
    const { service, sseEvents } = createService(client)
    const presenceDeliver = vi.fn()
    const notificationDeliver = vi.fn()
    sseEvents.on('presence.deliver', presenceDeliver)
    sseEvents.on('notification.deliver', notificationDeliver)
    service.onModuleInit()

    subscriberInstances[0]?.emitMessage(PRESENCE_CHANNEL, 'not-json')
    subscriberInstances[0]?.emitMessage(
      PRESENCE_CHANNEL,
      JSON.stringify({
        instanceId: 'other',
        payload: { watchers: [], change: { userId: 'u1', online: true } },
      }),
    )
    subscriberInstances[0]?.emitMessage(
      NOTIFICATION_CHANNEL,
      JSON.stringify({ instanceId: 'other', payload: { userId: 'u2', notification: null } }),
    )
    subscriberInstances[0]?.emitMessage(
      'unknown:channel',
      JSON.stringify({ instanceId: 'other', payload: {} }),
    )
    await service.onModuleDestroy()

    expect(presenceDeliver).not.toHaveBeenCalled()
    expect(notificationDeliver).not.toHaveBeenCalled()
    expect(Logger.prototype.warn).toHaveBeenCalled()
  })

  it('onModuleDestroy 退订总线后 emit 不再发布', async () => {
    const client = createFakeClient()
    const { service, sseEvents } = createService(client)
    const deliver = vi.fn()
    sseEvents.on('notification.deliver', deliver)
    service.onModuleInit()
    await service.onModuleDestroy()

    sseEvents.emit('notification.publish', { userId: 'u2', notification })

    expect(deliver).not.toHaveBeenCalled()
    expect(client.publish).not.toHaveBeenCalled()
  })

  it('REDIS_URL 为空时跳过 subscriber 连接，总线本地直投仍可用', async () => {
    const { service, sseEvents } = createService(null, new SseEvents(), nullUrlConfig)
    const deliver = vi.fn()
    sseEvents.on('notification.deliver', deliver)
    service.onModuleInit()
    sseEvents.emit('notification.publish', { userId: 'u2', notification })
    await service.onModuleDestroy()

    expect(deliver).toHaveBeenCalledTimes(1)
    expect(subscriberInstances).toHaveLength(0)
  })
})
