import { Logger } from '@nestjs/common'
import type { NotificationDto, PresenceChange } from '@repo/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  SSE_HEARTBEAT_INTERVAL_MS,
  SseConnectionService,
} from '../../../src/modules/sse/sse-connection.service.js'
import { SseEvents } from '../../../src/modules/sse/sse-events.js'

const dto: NotificationDto = {
  id: 'n1',
  type: 'task_assigned',
  taskId: 't1',
  data: { taskId: 't1', title: '任务', actorId: 'u1' },
  readAt: null,
  createdAt: '2026-12-20T10:00:00.000Z',
}

const frame = `event: notification:new\ndata: ${JSON.stringify(dto)}\n\n`

function createResponse() {
  return {
    writableEnded: false,
    write: vi.fn(() => true),
    end: vi.fn(),
  }
}

let service: SseConnectionService

beforeEach(() => {
  service = new SseConnectionService(new SseEvents())
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  service.onModuleDestroy()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('SseConnectionService', () => {
  it('向目标用户全部连接写入 notification:new 事件，其他用户不受影响', () => {
    const a = createResponse()
    const b = createResponse()
    const other = createResponse()
    service.register('u1', a)
    service.register('u1', b)
    service.register('u2', other)

    service.publishNotification('u1', dto)

    expect(a.write).toHaveBeenCalledWith(frame)
    expect(b.write).toHaveBeenCalledWith(frame)
    expect(other.write).not.toHaveBeenCalled()
  })

  it('用户无连接时发布事件不抛错', () => {
    expect(() => service.publishNotification('u1', dto)).not.toThrow()
  })

  it('按心跳间隔写入保活注释，取消订阅后停止心跳且不再接收事件', () => {
    vi.useFakeTimers()
    const response = createResponse()
    const unsubscribe = service.register('u1', response)

    vi.advanceTimersByTime(SSE_HEARTBEAT_INTERVAL_MS)
    expect(response.write).toHaveBeenCalledWith(': ping\n\n')

    unsubscribe()
    vi.advanceTimersByTime(SSE_HEARTBEAT_INTERVAL_MS * 2)
    service.publishNotification('u1', dto)
    expect(response.write).toHaveBeenCalledTimes(1)
  })

  it('单个连接写入失败时移除该连接并告警，其余连接继续收到事件', () => {
    const broken = createResponse()
    broken.write.mockImplementation(() => {
      throw new Error('write failed')
    })
    const healthy = createResponse()
    service.register('u1', broken)
    service.register('u1', healthy)

    expect(() => service.publishNotification('u1', dto)).not.toThrow()
    expect(healthy.write).toHaveBeenCalledWith(frame)
    expect(Logger.prototype.warn).toHaveBeenCalled()

    service.publishNotification('u1', dto)
    expect(broken.write).toHaveBeenCalledTimes(1)
    expect(healthy.write).toHaveBeenCalledTimes(2)
  })

  it('onModuleDestroy 结束全部连接并清空注册表', () => {
    const response = createResponse()
    service.register('u1', response)

    service.onModuleDestroy()

    expect(response.end).toHaveBeenCalledTimes(1)
    service.publishNotification('u1', dto)
    expect(response.write).not.toHaveBeenCalled()
  })
})

describe('SseConnectionService 事件总线投递接线', () => {
  const presenceChange: PresenceChange = { userId: 'u3', online: true }
  const presenceFrame = `event: presence:update\ndata: ${JSON.stringify(presenceChange)}\n\n`

  function createServiceWithEvents() {
    const sseEvents = new SseEvents()
    const connected = vi.fn<(payload: { userId: string }) => void>()
    const heartbeat = vi.fn<(payload: { userId: string }) => void>()
    const disconnected = vi.fn<(payload: { userId: string }) => void>()
    sseEvents.on('sse.connected', connected)
    sseEvents.on('sse.heartbeat', heartbeat)
    sseEvents.on('sse.disconnected', disconnected)
    return {
      connected,
      heartbeat,
      disconnected,
      sseEvents,
      sse: new SseConnectionService(sseEvents),
    }
  }

  it('首个连接注册时 emit sse.connected 恰一次', () => {
    const { connected, sse } = createServiceWithEvents()

    sse.register('u1', createResponse())

    expect(connected).toHaveBeenCalledTimes(1)
    expect(connected).toHaveBeenCalledWith({ userId: 'u1' })
  })

  it('同一用户第二个连接注册时不重复 emit sse.connected（仅 0→1 转变）', () => {
    const { connected, sse } = createServiceWithEvents()

    sse.register('u1', createResponse())
    sse.register('u1', createResponse())

    expect(connected).toHaveBeenCalledTimes(1)
  })

  it('最后一个连接释放时 emit sse.disconnected 恰一次', () => {
    const { disconnected, sse } = createServiceWithEvents()
    const unsubscribe1 = sse.register('u1', createResponse())
    const unsubscribe2 = sse.register('u1', createResponse())

    unsubscribe1()
    expect(disconnected).not.toHaveBeenCalled()
    unsubscribe2()
    expect(disconnected).toHaveBeenCalledTimes(1)
    expect(disconnected).toHaveBeenCalledWith({ userId: 'u1' })
  })

  it('心跳 tick 时 emit sse.heartbeat', () => {
    vi.useFakeTimers()
    const { heartbeat, sse } = createServiceWithEvents()
    sse.register('u1', createResponse())

    vi.advanceTimersByTime(SSE_HEARTBEAT_INTERVAL_MS)

    expect(heartbeat).toHaveBeenCalledTimes(1)
    expect(heartbeat).toHaveBeenCalledWith({ userId: 'u1' })
  })

  it('publishPresence 仅向有本地连接的 watcher 去重写入 presence:update 帧', () => {
    const { sse } = createServiceWithEvents()
    const watcherResponse = createResponse()
    sse.register('u1', createResponse())
    sse.register('u1', watcherResponse)
    sse.register('u2', createResponse())
    const stranger = createResponse()
    sse.register('u9', stranger)

    sse.publishPresence(['u1', 'u1', 'u2'], presenceChange)

    expect(watcherResponse.write).toHaveBeenCalledWith(presenceFrame)
    const [writtenFrame] = watcherResponse.write.mock.calls[0] as unknown as [string]
    expect(writtenFrame.split('\n')[0]).toBe('event: presence:update')
    expect(stranger.write).not.toHaveBeenCalled()
  })

  it('总线 presence.deliver 事件驱动本地直投（SsePubSubService 扇出接线）', () => {
    const { sse, sseEvents } = createServiceWithEvents()
    const watcherResponse = createResponse()
    sse.register('u1', createResponse())
    sse.register('u1', watcherResponse)

    sse.onModuleInit()
    sseEvents.emit('presence.deliver', { watchers: ['u1'], change: presenceChange })

    expect(watcherResponse.write).toHaveBeenCalledWith(presenceFrame)

    // onModuleDestroy 退订后不再投递
    watcherResponse.write.mockClear()
    sse.onModuleDestroy()
    sseEvents.emit('presence.deliver', { watchers: ['u1'], change: presenceChange })
    expect(watcherResponse.write).not.toHaveBeenCalled()
  })

  it('总线 notification.deliver 事件驱动通知帧写入', () => {
    const { sse, sseEvents } = createServiceWithEvents()
    const response = createResponse()
    const other = createResponse()
    sse.register('u1', response)
    sse.register('u2', other)

    sse.onModuleInit()
    sseEvents.emit('notification.deliver', { userId: 'u1', notification: dto })

    expect(response.write).toHaveBeenCalledWith(frame)
    expect(other.write).not.toHaveBeenCalled()

    // onModuleDestroy 退订后不再投递
    response.write.mockClear()
    sse.onModuleDestroy()
    sseEvents.emit('notification.deliver', { userId: 'u1', notification: dto })
    expect(response.write).not.toHaveBeenCalled()
  })
})
