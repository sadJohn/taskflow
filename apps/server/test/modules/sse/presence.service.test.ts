import { Logger } from '@nestjs/common'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectMemberRepository } from '../../../src/modules/projects/project-member.repository.js'
import type { RedisService } from '../../../src/modules/redis/redis.service.js'
import { PresenceService } from '../../../src/modules/sse/presence.service.js'
import { SseEvents } from '../../../src/modules/sse/sse-events.js'

interface FakeRedisClient {
  incr: ReturnType<typeof vi.fn>
  decr: ReturnType<typeof vi.fn>
  expire: ReturnType<typeof vi.fn>
  del: ReturnType<typeof vi.fn>
  mget: ReturnType<typeof vi.fn>
}

function createFakeClient(
  overrides: {
    incr?: number
    decr?: number
    expire?: number
    mget?: (string | null)[]
    failIncr?: boolean
  } = {},
): FakeRedisClient {
  return {
    incr: vi.fn(() =>
      overrides.failIncr
        ? Promise.reject(new Error('redis down'))
        : Promise.resolve(overrides.incr ?? 1),
    ),
    decr: vi.fn(() => Promise.resolve(overrides.decr ?? 0)),
    expire: vi.fn(() => Promise.resolve(overrides.expire ?? 1)),
    del: vi.fn(() => Promise.resolve(1)),
    mget: vi.fn(() => Promise.resolve(overrides.mget ?? [null, null, null])),
  }
}

function createFakeRedisService(client: FakeRedisClient | null): RedisService {
  return {
    enabled: client !== null,
    isReady: client !== null,
    getClient: () => client,
  } as unknown as RedisService
}

function createFakeRepo(watchers: string[] = ['u2']) {
  return {
    listCoMemberUserIds: vi.fn(async () => watchers),
  }
}

function createPublishSpy(events: SseEvents) {
  const spy =
    vi.fn<(payload: { watchers: string[]; change: { userId: string; online: boolean } }) => void>()
  events.on('presence.publish', spy)
  return spy
}

/** 刷新微任务队列，使 onConnect 等同步入口内部的异步链路执行完毕 */
async function flushAsync(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve))
}

describe('PresenceService', () => {
  let client: FakeRedisClient

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function createService(
    repo = createFakeRepo(),
    sseEvents = new SseEvents(),
    redisService = createFakeRedisService(client),
  ) {
    return new PresenceService(redisService, repo as unknown as ProjectMemberRepository, sseEvents)
  }

  it('onConnect：INCR 结果为 1 时 emit presence.publish 请求广播', async () => {
    client = createFakeClient({ incr: 1 })
    const sseEvents = new SseEvents()
    const publishPresence = createPublishSpy(sseEvents)
    const service = createService(createFakeRepo(), sseEvents)

    service.onConnect('u1')
    await flushAsync()

    expect(client.incr).toHaveBeenCalledWith('presence:u1')
    expect(client.expire).toHaveBeenCalledWith('presence:u1', 60)
    expect(publishPresence).toHaveBeenCalledTimes(1)
    expect(publishPresence).toHaveBeenCalledWith({
      watchers: ['u2'],
      change: { userId: 'u1', online: true },
    })
  })

  it('onConnect：INCR 结果为 2 时不广播', async () => {
    client = createFakeClient({ incr: 2 })
    const sseEvents = new SseEvents()
    const publishPresence = createPublishSpy(sseEvents)
    const service = createService(createFakeRepo(), sseEvents)

    service.onConnect('u1')
    await flushAsync()

    expect(publishPresence).not.toHaveBeenCalled()
  })

  it('onDisconnect：DECR 结果为 0 时 DEL 并广播 offline', async () => {
    client = createFakeClient({ decr: 0 })
    const sseEvents = new SseEvents()
    const publishPresence = createPublishSpy(sseEvents)
    const service = createService(createFakeRepo(), sseEvents)

    service.onDisconnect('u1')
    await flushAsync()

    expect(client.decr).toHaveBeenCalledWith('presence:u1')
    expect(client.del).toHaveBeenCalledWith('presence:u1')
    expect(publishPresence).toHaveBeenCalledWith({
      watchers: ['u2'],
      change: { userId: 'u1', online: false },
    })
  })

  it('onDisconnect：DECR 结果为 1 时不 DEL 不广播', async () => {
    client = createFakeClient({ decr: 1 })
    const sseEvents = new SseEvents()
    const publishPresence = createPublishSpy(sseEvents)
    const service = createService(createFakeRepo(), sseEvents)

    service.onDisconnect('u1')
    await flushAsync()

    expect(client.del).not.toHaveBeenCalled()
    expect(publishPresence).not.toHaveBeenCalled()
  })

  it('onHeartbeat：刷新 presence 键的 TTL', async () => {
    client = createFakeClient()
    const service = createService()

    service.onHeartbeat('u1')
    await flushAsync()

    expect(client.expire).toHaveBeenCalledWith('presence:u1', 60)
  })

  it('onHeartbeat：EXPIRE 返回 0（键丢失）时 INCR 重建键并补发上线广播', async () => {
    client = createFakeClient({ expire: 0, incr: 1 })
    const sseEvents = new SseEvents()
    const publishPresence = createPublishSpy(sseEvents)
    const service = createService(createFakeRepo(), sseEvents)

    service.onHeartbeat('u1')
    await flushAsync()

    expect(client.expire).toHaveBeenCalledWith('presence:u1', 60)
    expect(client.incr).toHaveBeenCalledWith('presence:u1')
    // 重建键后需再次 EXPIRE 补 TTL
    expect(client.expire).toHaveBeenCalledTimes(2)
    expect(publishPresence).toHaveBeenCalledWith({
      watchers: ['u2'],
      change: { userId: 'u1', online: true },
    })
  })

  it('onHeartbeat：EXPIRE 返回 0 且 INCR 大于 1 时重建键但不广播', async () => {
    client = createFakeClient({ expire: 0, incr: 2 })
    const sseEvents = new SseEvents()
    const publishPresence = createPublishSpy(sseEvents)
    const service = createService(createFakeRepo(), sseEvents)

    service.onHeartbeat('u1')
    await flushAsync()

    expect(client.incr).toHaveBeenCalledWith('presence:u1')
    expect(client.expire).toHaveBeenCalledTimes(2)
    expect(publishPresence).not.toHaveBeenCalled()
  })

  it('onHeartbeat：EXPIRE 返回 1（键存在）时仅续期，无 INCR 无广播', async () => {
    client = createFakeClient({ expire: 1 })
    const sseEvents = new SseEvents()
    const publishPresence = createPublishSpy(sseEvents)
    const service = createService(createFakeRepo(), sseEvents)

    service.onHeartbeat('u1')
    await flushAsync()

    expect(client.expire).toHaveBeenCalledTimes(1)
    expect(client.incr).not.toHaveBeenCalled()
    expect(publishPresence).not.toHaveBeenCalled()
  })

  it('listOnline：返回 MGET 结果非 null 的用户，空数组不发 MGET', async () => {
    client = createFakeClient({ mget: ['2', null, '1'] })
    const service = createService()

    await expect(service.listOnline(['u1', 'u2', 'u3'])).resolves.toEqual(['u1', 'u3'])
    expect(client.mget).toHaveBeenCalledWith('presence:u1', 'presence:u2', 'presence:u3')

    await expect(service.listOnline([])).resolves.toEqual([])
    expect(client.mget).toHaveBeenCalledTimes(1)
  })

  it('watchers 为空时跳过广播', async () => {
    client = createFakeClient({ incr: 1 })
    const sseEvents = new SseEvents()
    const publishPresence = createPublishSpy(sseEvents)
    const service = createService(createFakeRepo([]), sseEvents)

    service.onConnect('u1')
    await flushAsync()

    expect(publishPresence).not.toHaveBeenCalled()
  })

  it('Redis 抛错：onConnect 不向调用方抛错且记录 warn', async () => {
    client = createFakeClient({ failIncr: true })
    const service = createService()

    expect(() => service.onConnect('u1')).not.toThrow()
    await flushAsync()
    expect(Logger.prototype.warn).toHaveBeenCalled()
  })

  it('Redis 不可用：公开方法安全返回 []', async () => {
    client = createFakeClient()
    const redisService = createFakeRedisService(null)
    const service = createService(createFakeRepo(), new SseEvents(), redisService)

    expect(() => service.onConnect('u1')).not.toThrow()
    expect(() => service.onHeartbeat('u1')).not.toThrow()
    expect(() => service.onDisconnect('u1')).not.toThrow()
    await expect(service.listOnline(['u1'])).resolves.toEqual([])
  })

  describe('生命周期事件订阅（SseEvents 接线）', () => {
    it('onModuleInit 订阅 sse.connected：emit 触发 INCR 写入在线键', async () => {
      client = createFakeClient({ incr: 1 })
      const sseEvents = new SseEvents()
      const service = createService(createFakeRepo(), sseEvents)

      service.onModuleInit()
      sseEvents.emit('sse.connected', { userId: 'u1' })
      await flushAsync()
      service.onModuleDestroy()

      expect(client.incr).toHaveBeenCalledWith('presence:u1')
    })

    it('onModuleInit 订阅 sse.heartbeat：emit 触发 TTL 续期', async () => {
      client = createFakeClient({ expire: 1 })
      const sseEvents = new SseEvents()
      const service = createService(createFakeRepo(), sseEvents)

      service.onModuleInit()
      sseEvents.emit('sse.heartbeat', { userId: 'u1' })
      await flushAsync()
      service.onModuleDestroy()

      expect(client.expire).toHaveBeenCalledWith('presence:u1', 60)
    })

    it('onModuleInit 订阅 sse.disconnected：emit 触发 DEL', async () => {
      client = createFakeClient({ decr: 0 })
      const sseEvents = new SseEvents()
      const service = createService(createFakeRepo(), sseEvents)

      service.onModuleInit()
      sseEvents.emit('sse.disconnected', { userId: 'u1' })
      await flushAsync()
      service.onModuleDestroy()

      expect(client.del).toHaveBeenCalledWith('presence:u1')
    })

    it('onModuleDestroy 退订生命周期事件：emit 不再触发任何 Redis 调用', async () => {
      client = createFakeClient()
      const sseEvents = new SseEvents()
      const service = createService(createFakeRepo(), sseEvents)

      service.onModuleInit()
      service.onModuleDestroy()
      sseEvents.emit('sse.connected', { userId: 'u1' })
      sseEvents.emit('sse.heartbeat', { userId: 'u1' })
      sseEvents.emit('sse.disconnected', { userId: 'u1' })
      await flushAsync()

      expect(client.incr).not.toHaveBeenCalled()
      expect(client.expire).not.toHaveBeenCalled()
      expect(client.decr).not.toHaveBeenCalled()
    })
  })
})
