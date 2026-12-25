# 通知实时推送 SSE 迁移 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将通知中心的实时推送从 Socket.IO 迁移为 SSE（`GET /api/notifications/stream`），移除 Socket.IO 相关依赖，并同步 Caddy 路由与文档。

**Architecture:** 服务端 `RealtimeModule` 改为提供全局 `NotificationRealtimeService`（按 userId 维护 SSE 响应连接集合、20s 心跳保活、`publishNotification` 写入 `notification:new` 事件帧、`onModuleDestroy` 主动结束全部连接配合优雅退出）与 `NotificationRealtimeController`（复用 `AuthGuard` 会话 Cookie 鉴权，`@Res()` 直接写 `text/event-stream`）。前端用 `EventSource`（`withCredentials: true`）复用现有连接快照 store、查询失效与 30s 轮询降级逻辑。Caddy 为 SSE 路径单独配置 `flush_interval -1` 并将其排除在响应压缩之外。

**Tech Stack:** NestJS（NodeAdapter）、`@nestjs/platform-node` `NodeResponse`、`@repo/shared` 事件常量与 DTO、浏览器 `EventSource`、Vitest、Caddy 2。

**Spec:** `PROJECT_SPEC.md` P5.5.2 / P6 通知实时推送章节（原文为 Socket.IO 描述，Task 3 同步更新）与 2026-12-25 会话确认的设计决策（通知为单向推送保留 SSE；API/Worker 双入口与多实例 pub/sub 留待 P10 评估）。

## Global Constraints

- 包管理与命令一律使用 `pnpm`（`pnpm --filter ... remove`），禁止 `npm` / `yarn`。
- 本计划**不新增任何依赖**（仅移除 `socket.io`、`@nestjs/platform-socket.io`、`@nestjs/websockets`、`socket.io-client`）；不引入 `@nestjs/testing`（未在现有依赖中，现有服务端测试均直接实例化类）。
- TypeScript `strict: true`，禁止 `any`；只允许在测试中用 `as unknown as` 构造桩对象。
- 前后端契约不变：事件名仍为 `NOTIFICATION_REALTIME_EVENT = 'notification:new'`，负载仍为 `NotificationDto`；前端保留现有全部导出函数/类型语义（连接状态快照、到达版本号、30s 轮询降级、重连后 invalidate）。
- SSE 路由必须经 `AuthGuard` 会话 Cookie 鉴权，未登录返回 401 统一错误体且不建立事件流。
- SSE 响应头固定为：`Content-Type: text/event-stream; charset=utf-8`、`Cache-Control: no-cache, no-transform`、`Connection: keep-alive`、`X-Accel-Buffering: no`。
- 不改数据库 schema、不改其他 REST API、不手改 `apps/web/src/routeTree.gen.ts`。
- 每个任务完成先运行对应测试与 `pnpm lint`，**先展示改动，待用户审核确认后再执行 Commit**（不自行提交）。

## Review Focus

- **客户端断开后连接与心跳泄漏**：浏览器关闭页面或网络断开后，服务端若不响应 `response.on('close')` 并从注册表移除连接、清理心跳定时器，会持续向已关闭响应写入并泄漏内存 —— 控制器单测断言 `close` 事件触发取消订阅，服务单测断言取消后停止心跳且不再接收事件（Task 1）。
- **优雅停机被长连接卡住**：SSE 是长连接，若 `onModuleDestroy` 不主动结束所有 SSE 响应，`httpServer.close()` 会一直等待直到容器 `stop_grace_period` 被强杀 —— 集成测试在存在打开中的 SSE 流时调用 `onModuleDestroy` 并断言 `httpServer.close` 1s 内完成（Task 1）。
- **单连接写入失败影响其余连接或通知作业**：某个连接 `write` 抛错时不得中断同一用户其余连接，也不得抛出到 `NotificationProcessor` 触发作业重试重复写库 —— 服务单测构造抛错连接断言其余连接仍能收到事件且 `publishNotification` 不抛错（Task 1）。
- **代理压缩/缓冲导致事件延迟**：Caddy `encode zstd gzip` 若作用于 SSE、或 SSE 路径未设置 `flush_interval -1`，事件会被缓冲到连接关闭才下发 —— Caddyfile 用命名 matcher 排除 SSE 路径并单独 `handle`，Task 3 用 `caddy adapt` 校验语法（Task 3）。
- **未认证访问与跨域 Cookie**：无 Cookie / 伪造 Cookie 必须 401 且不建立事件流；前端 `EventSource` 必须 `withCredentials: true` 才能在跨域开发环境携带 Better Auth 会话 Cookie —— 集成测试覆盖 401 分支，前端测试断言构造 `EventSource` 的 URL 与 `{ withCredentials: true }`（Task 1 / Task 2）。

---

## 文件结构总览

**`apps/server`**

- 新增 `src/modules/realtime/notification-realtime.service.ts`：SSE 连接注册表、心跳、事件发布、销毁清理。
- 新增 `src/modules/realtime/notification-realtime.controller.ts`：`GET /api/notifications/stream`。
- 修改 `src/modules/realtime/realtime.module.ts`：注册控制器与服务并导出服务。
- 修改 `src/modules/notifications/queue/notification.processor.ts`：注入类型改为 `NotificationRealtimeService`。
- 删除 `src/modules/realtime/notification-realtime.gateway.ts`。
- 修改 `src/config/cors.ts`：移除注释中的 Socket.IO 表述。
- 新增 `test/modules/realtime/notification-realtime.service.test.ts`、`test/modules/realtime/notification-realtime.controller.test.ts`。
- 删除 `test/modules/realtime/notification-realtime.gateway.test.ts`。
- 重写 `test/integration/notification-realtime.test.ts` 为真实 HTTP SSE 集成测试。
- 修改 `test/modules/notifications/notification.processor.test.ts`、`test/integration/notifications.test.ts`、`test/integration/scheduled-jobs.test.ts` 的 mock 类型引用。
- 修改 `package.json`：移除 Socket.IO 相关依赖。

**`apps/web`**

- 修改 `src/features/notifications/notification-realtime.ts`：`socket.io-client` → `EventSource`。
- 重写 `test/features/notifications/notification-realtime.test.ts`。
- 修改 `package.json`：移除 `socket.io-client`。

**部署与文档**

- 修改 `apps/web/Caddyfile`：移除 `/socket.io/*`，新增 SSE 路径转发与压缩排除。
- 修改 `docs/superpowers/plans/2026-12-21-p9-deployment.md`：同步 Caddyfile 片段、验证命令与相关描述。
- 修改 `PROJECT_SPEC.md`：同步 SSE 实现描述与进度条目。

---

### Task 1: 服务端 SSE 连接服务与路由

**Files:**

- Create: `apps/server/src/modules/realtime/notification-realtime.service.ts`
- Create: `apps/server/src/modules/realtime/notification-realtime.controller.ts`
- Modify: `apps/server/src/modules/realtime/realtime.module.ts`
- Modify: `apps/server/src/modules/notifications/queue/notification.processor.ts:9,26`
- Modify: `apps/server/src/config/cors.ts:6`
- Delete: `apps/server/src/modules/realtime/notification-realtime.gateway.ts`
- Create: `apps/server/test/modules/realtime/notification-realtime.service.test.ts`
- Create: `apps/server/test/modules/realtime/notification-realtime.controller.test.ts`
- Delete: `apps/server/test/modules/realtime/notification-realtime.gateway.test.ts`
- Modify: `apps/server/test/integration/notification-realtime.test.ts`（整体重写为 SSE）
- Modify: `apps/server/test/modules/notifications/notification.processor.test.ts:11,21`
- Modify: `apps/server/test/integration/notifications.test.ts:34,63`
- Modify: `apps/server/test/integration/scheduled-jobs.test.ts:16,43`
- Modify: `apps/server/package.json`（移除依赖）

**Interfaces:**

- Consumes: `NOTIFICATION_REALTIME_EVENT` / `NotificationDto`（`packages/shared/src/schemas/notification.ts`）；`AuthGuard`、`CurrentUser`、`SessionUser`。
- Produces:

```ts
// apps/server/src/modules/realtime/notification-realtime.service.ts
export const SSE_HEARTBEAT_INTERVAL_MS = 20_000

export interface NotificationSseResponse {
  write(chunk: string): unknown
  end(): unknown
  readonly writableEnded: boolean
}

@Injectable()
export class NotificationRealtimeService implements OnModuleDestroy {
  register(userId: string, response: NotificationSseResponse): () => void
  publishNotification(userId: string, notification: NotificationDto): void
  onModuleDestroy(): void
}
```

```ts
// apps/server/src/modules/realtime/notification-realtime.controller.ts
@Controller('notifications')
export class NotificationRealtimeController {
  constructor(realtime: NotificationRealtimeService)
  // @Get('stream') + @UseGuards(AuthGuard) + @Res()
  stream(user: SessionUser, response: NodeResponse): void
}
```

- [ ] **Step 1: 编写失败的 SSE 服务单测**

创建 `apps/server/test/modules/realtime/notification-realtime.service.test.ts`：

```ts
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
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server test -- test/modules/realtime/notification-realtime.service.test.ts`
Expected: FAIL，提示找不到 `../../../src/modules/realtime/notification-realtime.service.js`。

- [ ] **Step 3: 实现 `NotificationRealtimeService`**

创建 `apps/server/src/modules/realtime/notification-realtime.service.ts`：

- `connections: Map<string, Set<{ response: NotificationSseResponse; heartbeat: ReturnType<typeof setInterval>; release: () => void }>>`。
- `register(userId, response)`：创建连接对象与 `setInterval(() => this.writeFrame(userId, connection, ': ping\n\n'), SSE_HEARTBEAT_INTERVAL_MS)`（调用 `heartbeat.unref?.()`），加入 `connections`，返回幂等的 `unsubscribe`（清理定时器、从集合移除、集合为空时删除 userId key）。
- `publishNotification(userId, notification)`：无连接直接返回；帧格式严格为 `` `event: ${NOTIFICATION_REALTIME_EVENT}\ndata: ${JSON.stringify(notification)}\n\n` ``；遍历 `[...set]` 调用 `writeFrame`。
- `writeFrame`：`try { connection.response.write(frame) } catch (error) { logger.warn({ userId, err }, '通知实时推送写入失败'); connection.release() }`，日志用 object-first 写法，**不得向外抛错**。
- `onModuleDestroy()`：遍历所有连接 `clearInterval`，对 `!writableEnded` 的连接调用 `end()`，随后 `connections.clear()`。

- [ ] **Step 4: 运行服务单测确认通过**

Run: `pnpm --filter @repo/server test -- test/modules/realtime/notification-realtime.service.test.ts`
Expected: PASS（5 个用例）。

- [ ] **Step 5: 编写失败的控制器单测**

创建 `apps/server/test/modules/realtime/notification-realtime.controller.test.ts`：

```ts
import { GUARDS_METADATA } from '@nestjs/common/constants'
import type { NodeResponse } from '@nestjs/platform-node'
import { describe, expect, it, vi } from 'vitest'
import { AuthGuard } from '../../../src/common/guards/auth.guard.js'
import type { SessionUser } from '../../../src/modules/auth/auth.service.js'
import { NotificationRealtimeController } from '../../../src/modules/realtime/notification-realtime.controller.js'
import type { NotificationRealtimeService } from '../../../src/modules/realtime/notification-realtime.service.js'

const user: SessionUser = { id: 'u1', email: 'u1@example.com' }

function createResponse() {
  const closeListeners = new Set<() => void>()
  return {
    setHeader: vi.fn(),
    flushHeaders: vi.fn(),
    write: vi.fn(() => true),
    on: vi.fn((event: string, listener: () => void) => {
      if (event === 'close') closeListeners.add(listener)
    }),
    emitClose: () => {
      for (const listener of closeListeners) listener()
    },
  }
}

describe('NotificationRealtimeController', () => {
  it('stream 设置 SSE 响应头、写入连接帧并注册连接，连接关闭时取消订阅', () => {
    const unsubscribe = vi.fn()
    const register = vi.fn(() => unsubscribe)
    const controller = new NotificationRealtimeController({
      register,
      publishNotification: vi.fn(),
    } as unknown as NotificationRealtimeService)
    const response = createResponse()

    controller.stream(user, response as unknown as NodeResponse)

    expect(response.setHeader).toHaveBeenCalledWith(
      'Content-Type',
      'text/event-stream; charset=utf-8',
    )
    expect(response.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-cache, no-transform')
    expect(response.setHeader).toHaveBeenCalledWith('Connection', 'keep-alive')
    expect(response.setHeader).toHaveBeenCalledWith('X-Accel-Buffering', 'no')
    expect(response.flushHeaders).toHaveBeenCalledTimes(1)
    expect(response.write).toHaveBeenCalledWith(': connected\n\n')
    expect(register).toHaveBeenCalledWith('u1', response)

    response.emitClose()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })

  it('stream 方法声明 AuthGuard 鉴权', () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      NotificationRealtimeController.prototype.stream,
    )
    expect(guards).toContain(AuthGuard)
  })
})
```

- [ ] **Step 6: 运行测试确认失败**

Run: `pnpm --filter @repo/server test -- test/modules/realtime/notification-realtime.controller.test.ts`
Expected: FAIL，提示找不到 `notification-realtime.controller.js`。

- [ ] **Step 7: 实现控制器并完成服务端装配**

- 创建 `notification-realtime.controller.ts`：`@Controller('notifications')`；`stream(@CurrentUser() user: SessionUser, @Res() response: NodeResponse): void` 上声明 `@Get('stream')` 与 `@UseGuards(AuthGuard)`；方法内依次设置 Global Constraints 中的 4 个响应头、`response.flushHeaders()`、`response.write(': connected\n\n')`、`const unsubscribe = this.realtime.register(user.id, response)`、`response.on('close', unsubscribe)`；使用非 passthrough 的 `@Res()`（Nest 不再包装响应体，全局 `ResponseInterceptor` 不会破坏事件流）。
- 修改 `realtime.module.ts`：`@Global()` 模块注册 `controllers: [NotificationRealtimeController]`、`providers: [NotificationRealtimeService]`、`exports: [NotificationRealtimeService]`，移除网关引用。
- 修改 `notification.processor.ts`：导入并注入 `NotificationRealtimeService`，调用点 `this.realtime.publishNotification(...)` 保持不变。
- 删除 `src/modules/realtime/notification-realtime.gateway.ts` 与 `test/modules/realtime/notification-realtime.gateway.test.ts`。
- 更新 `test/modules/notifications/notification.processor.test.ts`、`test/integration/notifications.test.ts`、`test/integration/scheduled-jobs.test.ts` 中 `NotificationRealtimeGateway` 的类型导入与 `as unknown as` 断言为 `NotificationRealtimeService`（导入路径 `.../modules/realtime/notification-realtime.service.js`）。
- 修改 `src/config/cors.ts:6` 注释为「REST 与 SSE 共用同一套来源判定，避免两处规则漂移。」

- [ ] **Step 8: 重写实时推送集成测试为真实 HTTP SSE**

重写 `apps/server/test/integration/notification-realtime.test.ts`：

```ts
import type { ExecutionContext } from '@nestjs/common'
import { NOTIFICATION_REALTIME_EVENT, type NotificationDto } from '@repo/shared'
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  request,
  type Server as HttpServer,
} from 'node:http'
import type { AddressInfo } from 'node:net'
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
      controller.stream((req as AuthenticatedRequest).user, res)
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
```

- [ ] **Step 9: 运行服务端测试、类型检查与 lint**

Run: `pnpm --filter @repo/server test && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint`
Expected: 全部 PASS。

- [ ] **Step 10: 移除服务端 Socket.IO 依赖**

Run: `pnpm --filter @repo/server remove socket.io @nestjs/platform-socket.io @nestjs/websockets socket.io-client`
Expected: 仅 `apps/server/package.json` 与 `pnpm-lock.yaml` 变化；再运行 `pnpm --filter @repo/server test && pnpm --filter @repo/server typecheck` 仍全部 PASS。

- [ ] **Step 11: 展示改动，等待用户审核后提交**

Commit 信息：`feat(server): 通知实时推送由 Socket.IO 迁移为 SSE`。

---

### Task 2: 前端改用 EventSource 订阅

**Files:**

- Modify: `apps/web/src/features/notifications/notification-realtime.ts`
- Modify: `apps/web/test/features/notifications/notification-realtime.test.ts`
- Modify: `apps/web/package.json`（移除 `socket.io-client`）

**Interfaces:**

- Consumes: Task 1 的 `GET /api/notifications/stream` SSE 端点；`NOTIFICATION_REALTIME_EVENT`、`notificationDtoSchema`（`@repo/shared`）。
- Produces（保留原导出，仅类型改名）：

```ts
export type NotificationRealtimeSource = Pick<
  EventSource,
  'addEventListener' | 'removeEventListener' | 'close'
>
export function attachNotificationRealtimeHandlers(
  source: NotificationRealtimeSource,
  queryClient: QueryClient,
  onConnectedChange: (connected: boolean) => void,
): () => void
export function connectNotificationRealtime(queryClient: QueryClient): () => void
```

- [ ] **Step 1: 重写前端测试（先失败）**

重写 `apps/web/test/features/notifications/notification-realtime.test.ts`：

```ts
import { NOTIFICATION_REALTIME_EVENT } from '@repo/shared'
import type { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  attachNotificationRealtimeHandlers,
  connectNotificationRealtime,
  getNotificationArrivalSnapshot,
  getNotificationRealtimeSnapshot,
  resolveNotificationRefetchInterval,
  subscribeNotificationArrival,
} from '@/features/notifications/notification-realtime'
import { env } from '@/lib/env'

class FakeEventSource {
  static instances: FakeEventSource[] = []
  readonly url: string
  readonly options?: EventSourceInit
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>()
  readonly close = vi.fn()

  constructor(url: string, options?: EventSourceInit) {
    this.url = url
    this.options = options
    FakeEventSource.instances.push(this)
  }

  addEventListener(event: string, listener: (event: unknown) => void): void {
    const set = this.listeners.get(event) ?? new Set()
    set.add(listener)
    this.listeners.set(event, set)
  }

  removeEventListener(event: string, listener: (event: unknown) => void): void {
    this.listeners.get(event)?.delete(listener)
  }

  emit(event: string, payload?: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) listener(payload)
  }

  emitNotification(payload: unknown): void {
    this.emit(NOTIFICATION_REALTIME_EVENT, { data: JSON.stringify(payload) })
  }
}

type RealtimeSource = Parameters<typeof attachNotificationRealtimeHandlers>[0]

const validPayload = {
  id: 'n1',
  type: 'task_assigned',
  taskId: 't1',
  data: { taskId: 't1', title: '任务' },
  readAt: null,
  createdAt: '2026-12-20T10:00:00.000Z',
}

const createQueryClient = () =>
  ({
    invalidateQueries: vi.fn().mockResolvedValue(undefined),
  }) as unknown as QueryClient & { invalidateQueries: ReturnType<typeof vi.fn> }

const attach = (source: FakeEventSource, queryClient: QueryClient, onConnectedChange = vi.fn()) =>
  attachNotificationRealtimeHandlers(
    source as unknown as RealtimeSource,
    queryClient,
    onConnectedChange,
  )

beforeEach(() => {
  FakeEventSource.instances.length = 0
  vi.stubGlobal('EventSource', FakeEventSource)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('resolveNotificationRefetchInterval', () => {
  it('已连接时停止轮询，否则保留 30s 轮询', () => {
    expect(resolveNotificationRefetchInterval(true)).toBe(false)
    expect(resolveNotificationRefetchInterval(false)).toBe(30_000)
  })
})

describe('attachNotificationRealtimeHandlers', () => {
  it('合法通知事件触发列表与未读数查询失效', async () => {
    const source = new FakeEventSource('http://localhost/stream')
    const queryClient = createQueryClient()
    attach(source, queryClient)

    source.emitNotification(validPayload)

    await vi.waitFor(() => {
      expect(queryClient.invalidateQueries).toHaveBeenCalledTimes(2)
    })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['notifications', 'list'],
    })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['notifications', 'unreadCount'],
    })
  })

  it('非法 JSON 或非法负载的通知事件被忽略', async () => {
    const source = new FakeEventSource('http://localhost/stream')
    const queryClient = createQueryClient()
    attach(source, queryClient)

    source.emit(NOTIFICATION_REALTIME_EVENT, { data: '{bad-json' })
    source.emitNotification({ id: 1 })
    await Promise.resolve()

    expect(queryClient.invalidateQueries).not.toHaveBeenCalled()
  })

  it('open 上报已连接并补齐查询，error 上报未连接', async () => {
    const source = new FakeEventSource('http://localhost/stream')
    const queryClient = createQueryClient()
    const onConnectedChange = vi.fn()
    attach(source, queryClient, onConnectedChange)

    source.emit('open')
    expect(onConnectedChange).toHaveBeenCalledWith(true)
    await vi.waitFor(() => {
      expect(queryClient.invalidateQueries).toHaveBeenCalledTimes(2)
    })

    source.emit('error')
    expect(onConnectedChange).toHaveBeenLastCalledWith(false)
  })

  it('合法通知事件递增到达序号并通知订阅者，非法负载与清理后不触发', () => {
    const source = new FakeEventSource('http://localhost/stream')
    const queryClient = createQueryClient()
    const cleanup = attach(source, queryClient)
    const before = getNotificationArrivalSnapshot()
    const listener = vi.fn()
    const unsubscribe = subscribeNotificationArrival(listener)

    source.emitNotification(validPayload)
    expect(getNotificationArrivalSnapshot()).toBe(before + 1)
    expect(listener).toHaveBeenCalledTimes(1)

    source.emitNotification({ id: 1 })
    expect(getNotificationArrivalSnapshot()).toBe(before + 1)
    expect(listener).toHaveBeenCalledTimes(1)

    unsubscribe()
    cleanup()
    source.emitNotification(validPayload)
    expect(getNotificationArrivalSnapshot()).toBe(before + 1)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('清理后不再响应旧连接的事件与状态变化', async () => {
    const source = new FakeEventSource('http://localhost/stream')
    const queryClient = createQueryClient()
    const onConnectedChange = vi.fn()
    const cleanup = attach(source, queryClient, onConnectedChange)

    cleanup()
    source.emitNotification(validPayload)
    source.emit('open')
    await Promise.resolve()

    expect(queryClient.invalidateQueries).not.toHaveBeenCalled()
    expect(onConnectedChange).not.toHaveBeenCalled()
  })
})

describe('connectNotificationRealtime', () => {
  it('携带凭证连接 SSE 端点，连接状态随 open/error 变化并在清理后关闭', () => {
    const queryClient = createQueryClient()

    const cleanup = connectNotificationRealtime(queryClient)
    const source = FakeEventSource.instances[0]
    expect(source).toBeDefined()
    expect(source?.url).toBe(`${env.apiBaseUrl}/api/notifications/stream`)
    expect(source?.options).toEqual({ withCredentials: true })
    expect(getNotificationRealtimeSnapshot()).toBe(false)

    source?.emit('open')
    expect(getNotificationRealtimeSnapshot()).toBe(true)

    source?.emit('error')
    expect(getNotificationRealtimeSnapshot()).toBe(false)

    cleanup()
    expect(source?.close).toHaveBeenCalledTimes(1)
    expect(getNotificationRealtimeSnapshot()).toBe(false)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/web test -- test/features/notifications/notification-realtime.test.ts`
Expected: FAIL（现有实现仍使用 `socket.io-client`，全局 `EventSource` 桩未被使用；导入的 `NotificationRealtimeSource` 类型不存在）。

- [ ] **Step 3: 实现 EventSource 版本**

修改 `apps/web/src/features/notifications/notification-realtime.ts`：

- 删除 `socket.io-client` 导入与 `RealtimeSocket` 类型，新增导出 `NotificationRealtimeSource = Pick<EventSource, 'addEventListener' | 'removeEventListener' | 'close'>`。
- `attachNotificationRealtimeHandlers(source, queryClient, onConnectedChange)`：
  - `handleOpen`：`onConnectedChange(true)` 后 `void invalidateNotificationQueries(queryClient)`；
  - `handleError`：`onConnectedChange(false)`；
  - `handleNotification(event: Event)`：`try { JSON.parse((event as MessageEvent<string>).data) } catch { return }`，`notificationDtoSchema.safeParse` 成功后 `publishNotificationArrival()` 并 `void invalidateNotificationQueries(queryClient)`；
  - 通过 `source.addEventListener('open' | 'error' | NOTIFICATION_REALTIME_EVENT, ...)` 注册，清理函数逐一 `removeEventListener`。
- `connectNotificationRealtime(queryClient)`：`new EventSource(\`${env.apiBaseUrl}/api/notifications/stream\`, { withCredentials: true })`，单例变量改名为 `activeSource`；清理时 `detach()`、`source.close()`、重置单例与 connected 状态。
- 快照 store（`listeners` / `setConnected` / `useNotificationRealtimeConnected`）、到达版本号与 `useNotificationRealtime` 保持不变。

- [ ] **Step 4: 运行前端测试与类型检查**

Run: `pnpm --filter @repo/web test -- test/features/notifications/notification-realtime.test.ts && pnpm --filter @repo/web typecheck`
Expected: PASS。

- [ ] **Step 5: 移除前端 `socket.io-client` 依赖**

Run: `pnpm --filter @repo/web remove socket.io-client`
Expected: 仅 `apps/web/package.json` 与 `pnpm-lock.yaml` 变化；再运行 `pnpm --filter @repo/web test && pnpm --filter @repo/web typecheck` 仍全部 PASS。

- [ ] **Step 6: 展示改动，等待用户审核后提交**

Commit 信息：`feat(web): 通知实时订阅改用 EventSource`。

---

### Task 3: Caddy 路由与文档同步

**Files:**

- Modify: `apps/web/Caddyfile`
- Modify: `docs/superpowers/plans/2026-12-21-p9-deployment.md`（Line 7、29、274-294、334、344）
- Modify: `PROJECT_SPEC.md`（Line 274、276、1042、1048、1050、1888、1919）

**Interfaces:**

- Consumes: Task 1 的 SSE 端点路径 `/api/notifications/stream`；Task 2 的 `EventSource` URL 约定 `${apiBaseUrl}/api/notifications/stream`。
- Produces: 生产反代对 SSE 无缓冲转发；文档与现行实现一致。

- [ ] **Step 1: 更新 `apps/web/Caddyfile`**

目标内容：

```caddyfile
:8080 {
	@not_sse {
		not path /api/notifications/stream
	}
	encode @not_sse zstd gzip

	handle /api/notifications/stream {
		reverse_proxy server:3000 {
			flush_interval -1
		}
	}

	handle /api/* {
		reverse_proxy server:3000
	}

	handle /assets/* {
		root * /srv
		header Cache-Control "public, max-age=31536000, immutable"
		file_server
	}

	handle {
		root * /srv
		try_files {path} /index.html
		header Cache-Control "no-cache"
		file_server
	}
}
```

说明：`handle /api/notifications/stream` 必须写在 `handle /api/*` 之前（Caddy 按书写顺序匹配首个命中的 handle）；`encode` 用命名 matcher 排除 SSE 路径。

- [ ] **Step 2: 校验 Caddyfile 语法**

Run: `docker run --rm -v "$PWD/apps/web/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2-alpine caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile > /dev/null`
Expected: 退出码 0，无错误输出。

- [ ] **Step 3: 同步 `docs/superpowers/plans/2026-12-21-p9-deployment.md`**

- 第 7 行 Architecture：将「反代 `/api/*` 与 `/socket.io/*` 到 `server:3000`」改为「反代 `/api/*` 到 `server:3000`（其中 `/api/notifications/stream` 为 SSE 长连接，单独 `flush_interval -1` 且不参与压缩）」。
- 第 29 行 Review Focus：将 Socket.IO 握手 `/socket.io/?EIO=4&transport=polling` 及相关描述改为通知 SSE 端点 `/api/notifications/stream`（未正确转发或被压缩/缓冲时通知实时推送不可用）。
- 第 274-294 行 Caddyfile 代码块替换为 Step 1 的目标内容。
- 第 334 行验证命令：将 `curl -fsS 'http://localhost:8080/socket.io/?EIO=4&transport=polling' | head -c 1` 替换为 `curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/api/notifications/stream`。
- 第 344 行预期：将「Socket.IO 握手首字符为 `0`」替换为「未登录访问 `/api/notifications/stream` 返回 `401`（证明 SSE 路由经 Caddy 转发到 server）」。

- [ ] **Step 4: 同步 `PROJECT_SPEC.md`**

- 第 274、276 行：「通知中心 Socket.IO 实时推送」改为「通知中心 SSE 实时推送」。
- 第 1042 行：「（Socket.IO 实时推送，」改为「（SSE 实时推送，」。
- 第 1048 行：将实现描述改为「通知中心已由轮询替换为 SSE 实时推送（后端 `RealtimeModule` + `NotificationRealtimeController` / `NotificationRealtimeService`，前端 `EventSource` 订阅 `GET /api/notifications/stream`），复用现有通知查询 API 与 TanStack Query 缓存，并保留 30s 轮询作为连接失败 / 断线时的降级方案。」其余不变。
- 第 1050 行实现说明：把实时推送相关段落更新为「后端全局 `RealtimeModule` + `NotificationRealtimeService` / `NotificationRealtimeController`（`GET /api/notifications/stream` 复用 Better Auth 会话 Cookie 鉴权、未认证返回 401、按用户维护 SSE 连接集合与 20s 心跳保活、通知落库后写入 `notification:new` 事件、单连接写入失败仅告警并移除该连接、`onModuleDestroy` 关闭全部连接配合优雅退出）、共享事件常量 `NOTIFICATION_REALTIME_EVENT` 与 `NotificationDto` 负载校验、前端单例 `EventSource` 订阅（`withCredentials: true`，收到事件 invalidate 通知列表 / 未读数查询、`open` 停止 30s 轮询、`error` 恢复轮询、重连成功后重新拉取补齐断线事件）、窗口聚焦刷新保留；当前连接表位于单实例内存，多实例广播需引入 Redis pub/sub（留待 P10 评估）。」其余（`readAt` 列迁移、API、页面、测试覆盖等）保持不变。
- 第 1888 行条目：改为「通知中心 SSE 实时推送：后端全局 `RealtimeModule` 与 `NotificationRealtimeController` / `NotificationRealtimeService`（会话 Cookie 鉴权、未认证 401、按用户维护 SSE 连接、通知落库后推送 `notification:new`、心跳保活与断开清理、推送失败仅告警不影响作业、销毁时关闭连接配合优雅退出）、共享 `NOTIFICATION_REALTIME_EVENT` 与 `NotificationDto` 校验、前端单例 `EventSource` 订阅并 invalidate 现有通知查询（连接成功停止 30s 轮询、失败 / 断线恢复轮询、重连补齐断线事件）、单实例内存连接表（多实例广播留待 P10），配套服务单测、真实 HTTP SSE 集成测试、前端实时模块测试与端到端冒烟验证。」
- 第 1919 行：「通知中心 Socket.IO 实时推送」改为「通知中心 SSE 实时推送」。

- [ ] **Step 5: 残留引用检查与质量门禁**

Run:

```bash
! grep -rn "socket\.io\|Socket\.IO\|NotificationRealtimeGateway" apps packages PROJECT_SPEC.md README.md docs \
  --include="*.ts" --include="*.tsx" --include="*.json" --include="*.md" --include="Caddyfile" \
  --exclude-dir=node_modules --exclude-dir=dist --exclude=pnpm-lock.yaml \
  --exclude="2026-12-25-notification-sse.md"
pnpm lint && pnpm format:check && pnpm typecheck
```

Expected: `! grep` 无输出（退出码 0，仅排除本迁移计划文档自身的说明文字）；`pnpm lint`、`pnpm format:check`、`pnpm typecheck` 全部通过。

- [ ] **Step 6: 展示改动，等待用户审核后提交**

Commit 信息：`chore(deploy): 同步 SSE 通知路由与文档`。
