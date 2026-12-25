import {
  createServer,
  type Server as HttpServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  request,
} from 'node:http'
import type { AddressInfo } from 'node:net'
import type { ExecutionContext } from '@nestjs/common'
import type { NodeResponse } from '@nestjs/platform-node'
import { NOTIFICATION_REALTIME_EVENT, type NotificationDto } from '@repo/shared'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AuthenticatedRequest } from '../../src/common/decorators/current-user.decorators.js'
import { BusinessException } from '../../src/common/exceptions/business.exception.js'
import { AuthGuard } from '../../src/common/guards/auth.guard.js'
import type { AuthService } from '../../src/modules/auth/auth.service.js'
import { NotificationRealtimeController } from '../../src/modules/realtime/notification-realtime.controller.js'
import { NotificationRealtimeService } from '../../src/modules/realtime/notification-realtime.service.js'

const authService = {
  getSession: vi.fn(async (headers: IncomingHttpHeaders) => {
    const cookie = headers.cookie ?? ''
    if (cookie.includes('session=u1')) return { id: 'u1', email: 'u1@example.com' }
    if (cookie.includes('session=u2')) return { id: 'u2', email: 'u2@example.com' }
    return null
  }),
} as unknown as AuthService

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

const realtime = new NotificationRealtimeService()
const controller = new NotificationRealtimeController(realtime)
const guard = new AuthGuard(authService)

let server: HttpServer
let baseUrl: string
const closers: Array<() => void> = []

beforeAll(async () => {
  server = createServer(async (req, res) => {
    try {
      const context = {
        switchToHttp: () => ({ getRequest: () => req }),
      } as unknown as ExecutionContext
      await guard.canActivate(context)
      controller.stream((req as AuthenticatedRequest).user, res as unknown as NodeResponse)
    } catch (error) {
      if (error instanceof BusinessException) {
        res.statusCode = 401
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ code: error.code }))
        return
      }
      res.statusCode = 500
      res.end()
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(() => {
  for (const close of closers.splice(0)) close()
})

afterAll(async () => {
  realtime.onModuleDestroy()
  server.closeAllConnections()
  if (server.listening) {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

function openStream(cookie?: string) {
  const chunks: string[] = []
  const req = request(`${baseUrl}/api/notifications/stream`, {
    headers: cookie ? { cookie } : {},
  })
  const close = () => req.destroy()
  closers.push(close)
  req.end()

  const headers = new Promise<IncomingHttpHeaders>((resolve) => {
    req.on('response', (res: IncomingMessage) => {
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => chunks.push(chunk))
      resolve(res.headers)
    })
  })
  const status = new Promise<number>((resolve) => {
    req.on('response', (res: IncomingMessage) => resolve(res.statusCode ?? 0))
  })
  const text = () => chunks.join('')
  return {
    headers,
    status,
    text,
    waitForText: async (substring: string) => {
      await vi.waitFor(() => {
        expect(text()).toContain(substring)
      })
    },
    close,
  }
}

describe('SSE 通知实时推送', () => {
  it('无 Cookie 或伪造 Cookie 时返回 401 且不建立事件流', async () => {
    for (const cookie of [undefined, 'session=forged']) {
      const stream = openStream(cookie)
      await expect(stream.status).resolves.toBe(401)
      await stream.waitForText('"UNAUTHORIZED"')
      stream.close()
    }
  })

  it('认证后返回 SSE 响应头并写入连接帧', async () => {
    const stream = openStream('session=u1')
    const headers = await stream.headers

    expect(headers['content-type']).toBe('text/event-stream; charset=utf-8')
    expect(headers['cache-control']).toBe('no-cache, no-transform')
    expect(headers['x-accel-buffering']).toBe('no')
    await stream.waitForText(': connected\n\n')
  })

  it('同一用户多连接均收到事件，其他用户隔离', async () => {
    const u1a = openStream('session=u1')
    const u1b = openStream('session=u1')
    const u2 = openStream('session=u2')
    await Promise.all([
      u1a.waitForText(': connected'),
      u1b.waitForText(': connected'),
      u2.waitForText(': connected'),
    ])

    const frame = `event: ${NOTIFICATION_REALTIME_EVENT}\ndata: ${JSON.stringify(dto)}\n\n`
    realtime.publishNotification('u1', dto)
    await Promise.all([u1a.waitForText(frame), u1b.waitForText(frame)])
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(u2.text()).not.toContain(NOTIFICATION_REALTIME_EVENT)

    realtime.publishNotification('u2', dto2)
    await u2.waitForText(JSON.stringify(dto2))
    expect(u1a.text()).not.toContain(JSON.stringify(dto2))
    expect(u1b.text()).not.toContain(JSON.stringify(dto2))
  })

  it('存在打开中的 SSE 连接时，销毁服务后 server.close 可在 1s 内完成', async () => {
    const stream = openStream('session=u1')
    await stream.waitForText(': connected')

    realtime.onModuleDestroy()
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server.close 超时')), 1000)
      server.close((error) => {
        clearTimeout(timer)
        if (error) reject(error)
        else resolve()
      })
    })
  })
})
