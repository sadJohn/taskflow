import { Logger } from '@nestjs/common'
import type { NotificationDto } from '@repo/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  NotificationRealtimeService,
  SSE_HEARTBEAT_INTERVAL_MS,
} from '../../../src/modules/realtime/notification-realtime.service.js'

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

let service: NotificationRealtimeService

beforeEach(() => {
  service = new NotificationRealtimeService()
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  service.onModuleDestroy()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('NotificationRealtimeService', () => {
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
