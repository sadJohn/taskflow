import { createServer, type Server as HttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { NOTIFICATION_REALTIME_EVENT, type NotificationDto } from '@repo/shared'
import { Server } from 'socket.io'
import { type Socket as ClientSocket, io as createClient } from 'socket.io-client'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AuthService } from '../../src/modules/auth/auth.service.js'
import {
  NotificationRealtimeGateway,
  userRoom,
} from '../../src/modules/realtime/notification-realtime.gateway.js'

const authService = {
  getSession: vi.fn(async (headers: { cookie?: string }) => {
    const cookie = headers.cookie ?? ''
    if (cookie.includes('session=u1')) return { id: 'u1', email: 'u1@example.com' }
    if (cookie.includes('session=u2')) return { id: 'u2', email: 'u2@example.com' }
    return null
  }),
} as unknown as AuthService

let httpServer: HttpServer
let io: Server
let gateway: NotificationRealtimeGateway
let url: string
const clients: ClientSocket[] = []

beforeAll(async () => {
  gateway = new NotificationRealtimeGateway(authService)
  httpServer = createServer()
  io = new Server(httpServer, { cors: { origin: true, credentials: true } })
  gateway.afterInit(io)
  io.on('connection', (socket) => {
    void gateway.handleConnection(socket)
  })
  await new Promise<void>((resolve) => httpServer.listen(0, () => resolve()))
  const address = httpServer.address() as AddressInfo
  url = `http://127.0.0.1:${address.port}`
})

afterEach(async () => {
  for (const client of clients.splice(0)) client.disconnect()
  await vi.waitFor(() => {
    expect(io.sockets.sockets.size).toBe(0)
  })
})

afterAll(async () => {
  for (const client of clients) client.disconnect()
  await new Promise<void>((resolve) => io.close(() => resolve()))
  if (httpServer.listening) {
    await new Promise<void>((resolve, reject) => {
      httpServer.close((error) => (error ? reject(error) : resolve()))
    })
  }
})

function connectAs(cookie?: string): ClientSocket {
  const client = createClient(url, {
    transports: ['websocket'],
    reconnection: false,
    ...(cookie ? { extraHeaders: { cookie } } : {}),
  })
  clients.push(client)
  return client
}

function waitForConnect(client: ClientSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    client.on('connect', () => resolve())
    client.on('connect_error', (error) => reject(error))
  })
}

const dto: NotificationDto = {
  id: 'n1',
  type: 'task_assigned',
  taskId: 't1',
  data: { taskId: 't1', title: '任务', actorId: 'u1' },
  readAt: null,
  createdAt: '2026-12-20T10:00:00.000Z',
}

const dto2: NotificationDto = {
  id: 'n2',
  type: 'task_assigned',
  taskId: 't2',
  data: { taskId: 't2', title: '任务二', actorId: 'u1' },
  readAt: null,
  createdAt: '2026-12-20T10:01:00.000Z',
}

describe('Socket.IO 通知实时推送', () => {
  it('无 Cookie 或非法 Cookie 握手返回 unauthorized', async () => {
    for (const cookie of [undefined, 'session=forged']) {
      const client = connectAs(cookie)
      const error = await new Promise<Error>((resolve) => {
        client.on('connect_error', (err) => resolve(err))
      })
      expect(error.message).toBe('unauthorized')
      expect(client.connected).toBe(false)
    }
  })

  it('认证后加入用户房间', async () => {
    const client = connectAs('session=u1')
    await waitForConnect(client)
    await vi.waitFor(() => {
      expect(io.sockets.adapter.rooms.has(userRoom('u1'))).toBe(true)
    })
  })

  it('跨用户隔离且同用户多连接均收到事件', async () => {
    const u1a = connectAs('session=u1')
    const u1b = connectAs('session=u1')
    const u2 = connectAs('session=u2')
    await Promise.all([waitForConnect(u1a), waitForConnect(u1b), waitForConnect(u2)])
    await vi.waitFor(() => {
      expect(io.sockets.adapter.rooms.get(userRoom('u1'))?.size).toBe(2)
      expect(io.sockets.adapter.rooms.get(userRoom('u2'))?.size).toBe(1)
    })

    const receivedU1a: NotificationDto[] = []
    const receivedU1b: NotificationDto[] = []
    const receivedU2: NotificationDto[] = []
    u1a.on(NOTIFICATION_REALTIME_EVENT, (payload: NotificationDto) => receivedU1a.push(payload))
    u1b.on(NOTIFICATION_REALTIME_EVENT, (payload: NotificationDto) => receivedU1b.push(payload))
    u2.on(NOTIFICATION_REALTIME_EVENT, (payload: NotificationDto) => receivedU2.push(payload))

    gateway.publishNotification('u1', dto)
    await vi.waitFor(() => {
      expect(receivedU1a).toEqual([dto])
      expect(receivedU1b).toEqual([dto])
    })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(receivedU2).toEqual([])

    gateway.publishNotification('u2', dto2)
    await vi.waitFor(() => {
      expect(receivedU2).toEqual([dto2])
    })
    expect(receivedU1a).toEqual([dto])
    expect(receivedU1b).toEqual([dto])
  })
})
