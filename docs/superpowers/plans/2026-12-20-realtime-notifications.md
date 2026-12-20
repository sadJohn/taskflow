# 通知中心 Socket.IO 实时推送实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将通知中心的 30s 轮询替换为 Socket.IO 服务端实时推送，同时保留连接异常时的 30s 轮询降级，复用现有通知查询 API 与 TanStack Query 缓存。

**Architecture:** 服务端新增全局 `RealtimeModule` 与 `NotificationRealtimeGateway`：握手阶段用 Better Auth 会话 Cookie 认证并把连接加入 `user:{userId}` 房间；`NotificationProcessor` 在通知成功写入数据库后通过网关向接收者房间发送 `notification:new` 事件（推送失败仅告警，不影响已落库的作业结果）。前端用 `socket.io-client` 在已登录布局内建立单例连接，收到事件后仅 invalidate 现有通知列表 / 未读数查询（REST 保持权威数据源）；连接成功时停止 30s 轮询，未连接或断线时自动恢复轮询，重连成功后重新拉取通知补齐断线期间的事件。

**Tech Stack:** 现有 Monorepo 栈（TypeScript strict、NestJS 12 + NodeAdapter、Drizzle ORM + PostgreSQL、BullMQ、Better Auth、Zod 4、Vitest、Biome、TanStack Query / Router）；新增 `@nestjs/websockets`、`@nestjs/platform-socket.io`、`socket.io`（server）、`socket.io-client`（web + server devDependencies）。

**Spec:** `/Users/wangty/Workspace/taskflow/PROJECT_SPEC.md` 第 12.5 节 P5.5「后续演进（P6 之后）」及第 2.5 / 23 节；工程规范见 `/Users/wangty/Workspace/taskflow/AGENTS.md`。

## Global Constraints

- 使用 `pnpm`，禁止 `npm` / `yarn`；依赖按需安装且不预声明版本：`pnpm --filter @repo/server add @nestjs/websockets @nestjs/platform-socket.io socket.io`、`pnpm --filter @repo/server add -D socket.io-client`（仅真实 Socket 集成测试用）、`pnpm --filter @repo/web add socket.io-client`。
- TypeScript `strict: true`、`noUncheckedIndexedAccess: true`，禁止 `any`；服务端运行时代码一律相对路径 + `.js` 后缀导入；跨包仅通过 `@repo/shared`、`@repo/db`。
- 共享契约优先：实时事件名 `NOTIFICATION_REALTIME_EVENT` 先定义在 `packages/shared`，服务端与前端共同消费；事件负载复用既有 `NotificationDto`（前端用 `notificationDtoSchema.safeParse` 校验）。
- 实时推送是尽力而为的旁路通知：数据库与 REST 查询始终是权威数据源；通知写入成功但推送失败不得让 `NotificationProcessor` 抛错（否则 BullMQ 重试会再次执行作业），推送顺序严格在 `NotificationService.create` 返回非空之后。
- 认证：Socket 握手必须通过 Better Auth 会话校验（`AuthService.getSession(socket.handshake.headers)`），未登录 / 会话过期 / 伪造 Cookie 在连接建立前被中间件拒绝（`next(new Error('unauthorized'))`）；已登录连接只加入 `user:{userId}` 房间，只能接收自己的通知；会话在连接存活期间过期不主动踢出，重连时重新校验（已知限制）。
- 房间与连接：同一用户允许多个连接（多标签页）并都收到事件；服务端不处理任何客户端 → 服务端的业务事件，仅做服务端推送；`RealtimeModule` 为 `@Global()`，`NotificationQueueModule` 不导入它也能注入网关；`AppModule` 导入 `RealtimeModule` 完成网关注册。
- 单实例内存 Adapter：本期不引入 Socket.IO Redis Adapter，不处理多实例广播；多实例实时推送留待 P10 评估。
- 前端：仅登录后的 `_auth` 布局挂载 `useNotificationRealtime()`；退出登录 / 布局卸载时断开连接并重置连接状态；断线重连成功后 invalidate 通知查询补齐事件；连接状态为 `false`（含首次连接中）时 `refetchInterval` 为 `NOTIFICATION_POLL_INTERVAL_MS = 30_000`，连接成功后为 `false`；`refetchOnWindowFocus: true` 保留；不新增界面文案与 i18n key。
- 测试隔离与命令：服务端集成测试使用独立 `_test` 数据库（沿用 `helpers.ts`）；真实 Socket 集成测试使用本机临时端口（`listen(0)`）并清理连接/服务；每个任务完成后执行 `pnpm exec biome check --write <files>`、对应 typecheck 与测试。
- 每个任务完成后等待用户审核通过再提交（不自行 `git commit`），提交信息采用 Conventional Commits。
- 注释只解释复杂规则、边界条件或非显而易见的 Why（如握手认证、推送失败不影响作业、轮询降级切换、重连补齐）。

## Review Focus

1. Nest `NodeAdapter` 与默认 Socket.IO `IoAdapter` 共听同一个 HTTP server：`/api/*` REST 与健康检查不受影响，允许来源携带凭证握手成功，非白名单来源被拒（Task 1 CORS 单测 + Task 1 真实握手测试 + Task 4 冒烟）。
2. 未登录 / 无 Cookie / 会话失效的握手必须被拒绝且不能加入任何房间；跨用户隔离（u2 收不到 u1 的事件）；同一用户两个连接都能收到且断开一个不影响另一个（Task 1 集成测试）。
3. 重复队列投递（去重命中 `createIfNew` 返回 null）不得重复推送；通知写入失败 / 回滚不推送；实时推送抛错不得导致作业失败或重复写库（Task 2 单测与集成测试）。
4. 断线期间产生的通知在重连后必须通过重新拉取补齐；退出登录 / 切换账号后旧连接断开且不再响应事件、旧用户通知不得污染新用户视图（Task 3 测试 + 既有 `PRIVATE_QUERY_KEYS` 测试）。
5. WebSocket 连接中 / 连接失败 / 断线期间前端保持 30s 轮询，连接成功后停止轮询；负载格式非法的 `notification:new` 事件被忽略（Task 3 测试）。

---

## File Structure

```text
packages/shared/
  src/schemas/notification.ts           # Task 1：NOTIFICATION_REALTIME_EVENT
  test/schemas/notification.test.ts     # Task 1：事件契约测试
apps/server/
  src/config/cors.ts                    # Task 1：resolveAllowedCorsOrigin
  src/config/cors-origins.ts            # 保持规范化逻辑不变
  src/modules/realtime/notification-realtime.gateway.ts  # Task 1：握手认证 + 房间 + publishNotification
  src/modules/realtime/realtime.module.ts                # Task 1：全局模块导出网关
  src/app.module.ts                     # Task 1：导入 RealtimeModule
  src/main.ts                           # Task 1：复用 resolveAllowedCorsOrigin
  src/modules/notifications/notification.repository.ts   # Task 2：createIfNew 返回行
  src/modules/notifications/notification.service.ts      # Task 2：create 返回 NotificationDto | null
  src/modules/notifications/queue/notification.processor.ts # Task 2：写入后推送
  test/config/cors-origins.test.ts      # Task 1：CORS helper 测试
  test/modules/realtime/notification-realtime.gateway.test.ts # Task 1：网关单测
  test/integration/notification-realtime.test.ts              # Task 1：真实 Socket.IO 握手/房间/隔离
  test/modules/notifications/notification.service.test.ts     # Task 2：更新 + 新增
  test/modules/notifications/notification.processor.test.ts   # Task 2：更新 + 推送语义
  test/integration/notifications.test.ts                      # Task 2：注入网关桩 + 断言推送
  test/integration/scheduled-jobs.test.ts                     # Task 2：更新 Processor 构造
apps/web/
  src/features/notifications/notification-query.ts      # Task 3：轮询常量 / keys / invalidate 共用
  src/features/notifications/notification-realtime.ts   # Task 3：Socket 连接管理 + 事件处理
  src/features/notifications/notification-hooks.ts      # Task 3：轮询降级
  src/routes/_auth/route.tsx                            # Task 3：登录布局挂载实时订阅
  test/features/notifications/notification-realtime.test.ts # Task 3：事件/降级/生命周期测试
PROJECT_SPEC.md / docs/superpowers/plans/2026-12-20-realtime-notifications.md # Task 4：文档同步
```

---

### Task 1: 共享事件契约、服务端 Socket.IO 网关与握手认证

**Files:**

- Modify: `packages/shared/src/schemas/notification.ts`
- Modify: `packages/shared/test/schemas/notification.test.ts`
- Create: `apps/server/src/config/cors.ts`
- Modify: `apps/server/src/main.ts`
- Modify: `apps/server/test/config/cors-origins.test.ts`
- Create: `apps/server/src/modules/realtime/notification-realtime.gateway.ts`
- Create: `apps/server/src/modules/realtime/realtime.module.ts`
- Modify: `apps/server/src/app.module.ts`
- Create: `apps/server/test/modules/realtime/notification-realtime.gateway.test.ts`
- Create: `apps/server/test/integration/notification-realtime.test.ts`
- Modify: `apps/server/package.json`（依赖安装）

**Interfaces:**

- Consumes: `AuthService.getSession(headers: IncomingHttpHeaders): Promise<SessionUser | null>`（既有，全局 `AuthModule` 导出）；`NotificationDto`、`notificationDtoSchema`（既有 `@repo/shared`）。
- Produces:
  - `NOTIFICATION_REALTIME_EVENT = 'notification:new'`（`@repo/shared` 常量导出，类型为字面量 `'notification:new'`）。
  - `resolveAllowedCorsOrigin(options: { corsOrigins: readonly string[]; nodeEnv: 'development' | 'test' | 'production' }): string[] | boolean`（`apps/server/src/config/cors.ts`）。
  - `userRoom(userId: string): string`（返回 `user:${userId}`，从 `notification-realtime.gateway.ts` 导出）。
  - `NotificationRealtimeGateway implements OnGatewayInit, OnGatewayConnection`，方法 `afterInit(server: Server): void`、`handleConnection(client: Socket): Promise<void>`、`publishNotification(userId: string, notification: NotificationDto): void`。
  - `RealtimeModule`：`@Global()` 模块，providers/exports 均为 `NotificationRealtimeGateway`。

- [ ] **Step 1: 安装服务端依赖**

Run:

```bash
pnpm --filter @repo/server add @nestjs/websockets @nestjs/platform-socket.io socket.io
pnpm --filter @repo/server add -D socket.io-client
```

Expected: `apps/server/package.json` 的 dependencies 新增 3 个包，devDependencies 新增 `socket.io-client`，安装成功。

- [ ] **Step 2: 写共享事件契约的失败测试**

`packages/shared/test/schemas/notification.test.ts` 追加：

```ts
describe('NOTIFICATION_REALTIME_EVENT', () => {
  it('前后端共享的通知推送事件名保持为 notification:new', () => {
    expect(NOTIFICATION_REALTIME_EVENT).toBe('notification:new')
  })
})
```

并在文件顶部 import 加入 `NOTIFICATION_REALTIME_EVENT`。Run: `pnpm --filter @repo/shared test -- test/schemas/notification.test.ts`，Expected: FAIL（`NOTIFICATION_REALTIME_EVENT` 未导出）。

- [ ] **Step 3: 实现共享常量**

`packages/shared/src/schemas/notification.ts` 增加导出：

```ts
// 服务端推送 → 前端订阅的通知事件契约，前后端必须保持一致
export const NOTIFICATION_REALTIME_EVENT = 'notification:new'
```

Run: `pnpm --filter @repo/shared test -- test/schemas/notification.test.ts`，Expected: PASS。

- [ ] **Step 4: 写 CORS helper 的失败测试**

`apps/server/test/config/cors-origins.test.ts` 追加（import `resolveAllowedCorsOrigin`）：

```ts
describe('resolveAllowedCorsOrigin', () => {
  it('配置了 CORS_ORIGINS 白名单时返回规范化来源列表', () => {
    expect(
      resolveAllowedCorsOrigin({
        corsOrigins: ['http://localhost:5173'],
        nodeEnv: 'production',
      }),
    ).toEqual(['http://localhost:5173'])
  })

  it('白名单为空时开发 / 测试放行所有，生产环境默认关闭', () => {
    expect(resolveAllowedCorsOrigin({ corsOrigins: [], nodeEnv: 'development' })).toBe(true)
    expect(resolveAllowedCorsOrigin({ corsOrigins: [], nodeEnv: 'test' })).toBe(true)
    expect(resolveAllowedCorsOrigin({ corsOrigins: [], nodeEnv: 'production' })).toBe(false)
  })
})
```

Run: `pnpm --filter @repo/server exec vitest run test/config/cors-origins.test.ts`，Expected: FAIL（函数不存在）。

- [ ] **Step 5: 实现 `resolveAllowedCorsOrigin` 并让 HTTP CORS 与 Socket 共用**

创建 `apps/server/src/config/cors.ts`：

```ts
export interface AllowedCorsOriginOptions {
  corsOrigins: readonly string[]
  nodeEnv: 'development' | 'test' | 'production'
}

/** HTTP CORS 与 Socket.IO 握手共用同一套来源判定，避免两处规则漂移。 */
export function resolveAllowedCorsOrigin(options: AllowedCorsOriginOptions): string[] | boolean {
  return options.corsOrigins.length > 0
    ? [...options.corsOrigins]
    : options.nodeEnv !== 'production'
}
```

`apps/server/src/main.ts` 的 `app.enableCors({ origin: ... })` 改为 `origin: resolveAllowedCorsOrigin({ corsOrigins: env.CORS_ORIGINS, nodeEnv: env.NODE_ENV })`，行为与原表达式一致。

Run: `pnpm --filter @repo/server exec vitest run test/config/cors-origins.test.ts`，Expected: PASS。

- [ ] **Step 6: 写网关单元测试与真实 Socket.IO 集成测试（先失败）**

创建 `apps/server/test/modules/realtime/notification-realtime.gateway.test.ts`，覆盖：

1. 未登录拒绝：`authService.getSession` 返回 `null`，调用 `afterInit` 捕获的中间件回调，`next` 收到 `Error('unauthorized')`，`socket.data.userId` 未设置。
2. 已登录放行：`getSession` 返回 `{ id: 'u1', email: 'u1@example.com' }`，`next` 无参调用，`socket.data.userId === 'u1'`。
3. 认证异常拒绝：`getSession` reject，`next` 收到 `Error('unauthorized')`，不抛错。
4. `handleConnection` 将已认证连接加入 `user:u1` 房间（`client.join` 以 `'user:u1'` 调用）；缺失 `data.userId` 时 `client.disconnect(true)`。
5. `publishNotification('u1', dto)` 通过 `server.to('user:u1').emit('notification:new', dto)` 发送；`afterInit` 之前调用不抛错。

测试用 fake server 捕获 `use` 注册的中间件：

```ts
const useMock = vi.fn()
const fakeServer = { use: useMock, to: toMock } as unknown as Server
gateway.afterInit(fakeServer)
const middleware = useMock.mock.calls[0]?.[0] as (
  socket: FakeSocket,
  next: (err?: Error) => void,
) => Promise<void>
```

同时创建 `apps/server/test/integration/notification-realtime.test.ts`：

- 测试内创建 `http.createServer()` + `new Server(httpServer, { cors: { origin: true, credentials: true } })`，实例化 `NotificationRealtimeGateway`（注入桩 `AuthService`：`getSession(headers)` 根据 `headers.cookie` 含 `session=u1` / `session=u2` 返回对应用户，否则返回 `null`），调用 `gateway.afterInit(io)` 并 `io.on('connection', (socket) => void gateway.handleConnection(socket))`，`httpServer.listen(0)` 取临时端口。
- 用 `socket.io-client` 的 `io(url, { extraHeaders: { cookie }, transports: ['websocket'], reconnection: false })` 连接。
- 断言 1：「无 Cookie / 非法 Cookie 握手返回 unauthorized」：监听 `connect_error`，`error.message === 'unauthorized'`，且客户端不进入 connected。
- 断言 2：「认证后加入用户房间」：u1 连接成功，`await vi.waitFor(() => expect(io.sockets.adapter.rooms.has(userRoom('u1'))).toBe(true))`。
- 断言 3：「跨用户隔离、同用户多连接」：u1 建两个连接、u2 建一个连接；`gateway.publishNotification('u1', dto)` 后两个 u1 连接都收到 `notification:new` 且负载等于 dto，u2 客户端在 100ms 内未收到任何该事件；再 `publishNotification('u2', dto2)` 只有 u2 收到。
- `afterEach/afterAll` 断开所有客户端、`io.close()`、关闭 `httpServer`，确保 Vitest 不挂起。

Run: `pnpm --filter @repo/server exec vitest run test/modules/realtime/notification-realtime.gateway.test.ts test/integration/notification-realtime.test.ts`，Expected: FAIL（模块不存在或行为未实现）。

- [ ] **Step 7: 实现网关与全局 RealtimeModule**

创建 `apps/server/src/modules/realtime/notification-realtime.gateway.ts`：

```ts
import { Logger } from '@nestjs/common'
import { type OnGatewayConnection, type OnGatewayInit, WebSocketGateway } from '@nestjs/websockets'
import { NOTIFICATION_REALTIME_EVENT, type NotificationDto } from '@repo/shared'
import type { Server, Socket } from 'socket.io'
import { resolveAllowedCorsOrigin } from '../../config/cors.js'
import { env } from '../../config/env.js'
import { AuthService } from '../auth/auth.service.js'

export function userRoom(userId: string): string {
  return `user:${userId}`
}

@WebSocketGateway({
  cors: {
    origin: resolveAllowedCorsOrigin({ corsOrigins: env.CORS_ORIGINS, nodeEnv: env.NODE_ENV }),
    credentials: true,
  },
})
export class NotificationRealtimeGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly logger = new Logger(NotificationRealtimeGateway.name)
  private server: Server | null = null

  constructor(private readonly authService: AuthService) {}

  afterInit(server: Server): void {
    this.server = server
    // 握手阶段校验 Better Auth 会话：未登录连接在建立前拒绝，避免短暂加入任何房间
    server.use(async (socket, next) => {
      try {
        const user = await this.authService.getSession(socket.handshake.headers)
        if (!user) {
          next(new Error('unauthorized'))
          return
        }
        socket.data.userId = user.id
        next()
      } catch (error) {
        this.logger.warn(
          `Socket 握手认证失败: ${error instanceof Error ? error.message : String(error)}`,
        )
        next(new Error('unauthorized'))
      }
    })
  }

  async handleConnection(client: Socket): Promise<void> {
    const userId = client.data.userId as string | undefined
    if (!userId) {
      client.disconnect(true)
      return
    }
    await client.join(userRoom(userId))
  }

  /** 尽力而为的实时推送；数据库与 REST 已持久化，失败只记录日志不影响调用方。 */
  publishNotification(userId: string, notification: NotificationDto): void {
    if (!this.server) return
    this.server.to(userRoom(userId)).emit(NOTIFICATION_REALTIME_EVENT, notification)
  }
}
```

创建 `apps/server/src/modules/realtime/realtime.module.ts`：

```ts
import { Global, Module } from '@nestjs/common'
import { NotificationRealtimeGateway } from './notification-realtime.gateway.js'

/** 全局模块：队列处理器等业务模块无需显式导入即可注入实时网关。 */
@Global()
@Module({
  providers: [NotificationRealtimeGateway],
  exports: [NotificationRealtimeGateway],
})
export class RealtimeModule {}
```

`apps/server/src/app.module.ts` 的 `imports` 加入 `RealtimeModule`。Nest 会自动发现带 `@WebSocketGateway` 的 provider 并在 `init()` 时用默认 `IoAdapter` 挂载到同一个 HTTP server，无需在 `main.ts` 配置 adapter。

Run: `pnpm --filter @repo/server exec vitest run test/modules/realtime/notification-realtime.gateway.test.ts test/integration/notification-realtime.test.ts`，Expected: PASS。

- [ ] **Step 8: 跑网关与共享契约测试并格式化**

Run:

```bash
pnpm --filter @repo/shared test -- test/schemas/notification.test.ts
pnpm --filter @repo/server exec vitest run test/config/cors-origins.test.ts test/modules/realtime/notification-realtime.gateway.test.ts test/integration/notification-realtime.test.ts
pnpm exec biome check --write packages/shared apps/server/src apps/server/test
```

Expected: PASS，Biome 0 error。

- [ ] **Step 9: 提交（等待用户确认）**

```bash
git add packages/shared apps/server/src apps/server/test apps/server/package.json pnpm-lock.yaml
git commit -m "feat: 搭建 Socket.IO 实时通知网关与握手认证"
```

---

### Task 2: 通知写入后推送实时事件

**Files:**

- Modify: `apps/server/src/modules/notifications/notification.repository.ts`
- Modify: `apps/server/src/modules/notifications/notification.service.ts`
- Modify: `apps/server/src/modules/notifications/queue/notification.processor.ts`
- Modify: `apps/server/test/modules/notifications/notification.service.test.ts`
- Modify: `apps/server/test/modules/notifications/notification.processor.test.ts`
- Modify: `apps/server/test/integration/notifications.test.ts`
- Modify: `apps/server/test/integration/scheduled-jobs.test.ts`

**Interfaces:**

- Consumes: Task 1 的 `NotificationRealtimeGateway.publishNotification(userId: string, notification: NotificationDto): void` 与 `NOTIFICATION_REALTIME_EVENT`；既有 `NotificationRepository`/`NotificationService`。
- Produces:
  - `NotificationRepository.createIfNew(input: CreateNotificationRecord): Promise<NotificationRow | null>`（去重命中返回 `null`）。
  - `NotificationService.create(payload: NotificationJobPayload): Promise<NotificationDto | null>`（首次写入返回 DTO，重复返回 `null`）。
  - `NotificationProcessor` 构造函数变为 `(notifications: NotificationService, jobRepository: NotificationJobRepository, realtime: NotificationRealtimeGateway)`。

- [ ] **Step 1: 更新 `NotificationService` 单测（先失败）**

`apps/server/test/modules/notifications/notification.service.test.ts` 改为：

- `createIfNew` mock 返回完整通知行 `{ id: 'n1', userId: 'u2', type: 'task_assigned', taskId: 't1', data: payload.data, dedupeKey: payload.dedupeKey, readAt: null, createdAt: new Date('2026-12-20T10:00:00.000Z') }`，断言 `service.create(payload)` 解析为 `{ id: 'n1', type: 'task_assigned', taskId: 't1', data: payload.data, readAt: null, createdAt: '2026-12-20T10:00:00.000Z' }`，且入库记录仍含 uuidv7 `id` 与 `userId: 'u2'` 等字段。
- `createIfNew` mock 返回 `null` 时，`service.create(payload)` 解析为 `null`。

Run: `pnpm --filter @repo/server exec vitest run test/modules/notifications/notification.service.test.ts`，Expected: FAIL（当前 create 返回 boolean）。

- [ ] **Step 2: 更新 `NotificationRepository.createIfNew` 与 `NotificationService.create`**

`notification.repository.ts`：

```ts
async createIfNew(input: CreateNotificationRecord): Promise<NotificationRow | null> {
  const rows = await this.db
    .insert(schema.notification)
    .values(input)
    .onConflictDoNothing()
    .returning()
  return rows[0] ?? null
}
```

`notification.service.ts` 的 `create`：

```ts
async create(payload: NotificationJobPayload): Promise<NotificationDto | null> {
  const row = await this.repository.createIfNew({
    id: uuidv7(),
    userId: payload.recipientId,
    type: payload.type,
    taskId: payload.taskId,
    data: payload.data,
    dedupeKey: payload.dedupeKey,
  })
  return row ? toNotificationDto(row) : null
}
```

Run: `pnpm --filter @repo/server exec vitest run test/modules/notifications/notification.service.test.ts`，Expected: PASS。

- [ ] **Step 3: 更新 `NotificationProcessor` 单测（先失败）**

`apps/server/test/modules/notifications/notification.processor.test.ts`：

- 顶部 `vi.hoisted` 增加 `publishMock: vi.fn()`；构造 `new NotificationProcessor(service, repository, { publishNotification: publishMock } as unknown as NotificationRealtimeGateway)`；`beforeEach` 重置 `publishMock`。
- 既有「有效且未重复的通知写入成功；重复通知跳过不报错」改为：`createMock.mockResolvedValueOnce(dto).mockResolvedValueOnce(null)`；两次均 resolve undefined；`create` 调用 2 次；`publishMock` 只被调用 1 次且参数为 `('u2', dto)`。
- 新增「实时推送抛错不影响作业成功」：`createMock.mockResolvedValueOnce(dto)`，`publishMock.mockImplementationOnce(() => { throw new Error('socket down') })`，`processor.process(...)` 仍 resolve undefined 且 `create` 仅调用 1 次。

Run: `pnpm --filter @repo/server exec vitest run test/modules/notifications/notification.processor.test.ts`，Expected: FAIL（构造参数 / 推送行为缺失）。

- [ ] **Step 4: 实现处理器推送**

`notification.processor.ts` 构造函数增加 `private readonly realtime: NotificationRealtimeGateway`；`process` 中在 `withJobTimeout(this.notifications.create(payload), ...)` 后：

```ts
if (!created) {
  // 重复投递由 (user_id, dedupe_key) 唯一约束兜底，跳过而非报错
  this.logger.debug(
    `通知已存在，跳过写入 (type=${payload.type}, recipient=${payload.recipientId})`,
  )
  return
}
try {
  this.realtime.publishNotification(payload.recipientId, created)
} catch (error) {
  // 实时推送是旁路能力：通知已落库，推送失败不得让作业失败重试并重复写库
  this.logger.warn(
    `通知实时推送失败 (type=${created.type}, recipient=${payload.recipientId}): ${
      error instanceof Error ? error.message : String(error)
    }`,
  )
}
```

Run: `pnpm --filter @repo/server exec vitest run test/modules/notifications/notification.processor.test.ts`，Expected: PASS。

- [ ] **Step 5: 更新两处集成测试的 Processor 构造并补断言**

- `apps/server/test/integration/notifications.test.ts`：定义 `const realtime = { publishNotification: vi.fn() }`，`new NotificationProcessor(notificationService, notificationJobRepository, realtime as unknown as NotificationRealtimeGateway)`；`beforeEach` 中 `realtime.publishNotification.mockReset()`；在「任务分配给他人后…」用例等待通知落库后同时断言：

  ```ts
  await vi.waitFor(
    () => {
      expect(realtime.publishNotification).toHaveBeenCalledWith(
        'u2',
        expect.objectContaining({
          type: 'task_assigned',
          taskId: task.id,
          data: { taskId: task.id, title: '项目任务', actorId: 'u1' },
        }),
      )
    },
    { timeout: 5000, interval: 20 },
  )
  ```

- 新增集成用例「重复投递同一 dedupeKey 不重复推送实时通知」：测试内补充作业构造 helper：

  ```ts
  const jobOf = (data: NotificationJobPayload) =>
    ({ id: 'j-dup', name: NOTIFICATION_JOB_NAMES.SendNotification, data, opts: { attempts: 3 } }) as unknown as Job
  ```

  构造一个任务与 `task_assigned` 负载后调用 `processor.process(jobOf(payload))` 两次（第一次写库并推送、第二次命中唯一约束返回 null），断言 `publishNotification` 总共只增加 1 次调用。
- `apps/server/test/integration/scheduled-jobs.test.ts`：给 `NotificationProcessor` 传第三个参数桩 `{ publishNotification: vi.fn() } as unknown as NotificationRealtimeGateway`。

Run: `pnpm --filter @repo/server exec vitest run test/integration/notifications.test.ts test/integration/scheduled-jobs.test.ts`，Expected: PASS（依赖本地 Postgres 与 Redis；若 Redis/DB 未启动先按既有测试说明启动 Docker Compose）。

- [ ] **Step 6: 跑通知相关全量测试与格式化**

Run:

```bash
pnpm --filter @repo/server exec vitest run test/modules/notifications test/integration/notifications.test.ts test/integration/scheduled-jobs.test.ts
pnpm --filter @repo/server typecheck
pnpm exec biome check --write apps/server/src apps/server/test
```

Expected: PASS，typecheck 0 error，Biome 0 error。

- [ ] **Step 7: 提交（等待用户确认）**

```bash
git add apps/server/src apps/server/test
git commit -m "feat: 通知写入后推送实时事件"
```

---

### Task 3: 前端订阅实时通知并保留轮询降级

**Files:**

- Modify: `apps/web/package.json`（依赖安装）
- Modify: `apps/web/src/features/notifications/notification-query.ts`
- Create: `apps/web/src/features/notifications/notification-realtime.ts`
- Modify: `apps/web/src/features/notifications/notification-hooks.ts`
- Modify: `apps/web/src/routes/_auth/route.tsx`
- Create: `apps/web/test/features/notifications/notification-realtime.test.ts`

**Interfaces:**

- Consumes: `NOTIFICATION_REALTIME_EVENT`、`notificationDtoSchema`（`@repo/shared`）；既有 `listNotifications` / `getUnreadCount` / 已读 mutation 与 `notificationKeys` 查询缓存；`env.apiBaseUrl`（`@/lib/env`）。
- Produces:
  - `notification-query.ts`：`NOTIFICATION_POLL_INTERVAL_MS = 30_000`、`notificationKeys`（与原定义一致）、`invalidateNotificationQueries(queryClient: QueryClient): Promise<void>`（同时 invalidate `lists()` 与 `unreadCount()`）。
  - `notification-realtime.ts`：
    - `resolveNotificationRefetchInterval(connected: boolean): number | false`（连接中返回 `false`，否则 `NOTIFICATION_POLL_INTERVAL_MS`）。
    - `attachNotificationRealtimeHandlers(socket: Pick<Socket, 'on' | 'off' | 'disconnect'>, queryClient: QueryClient, onConnectedChange: (connected: boolean) => void): () => void`。
    - `connectNotificationRealtime(queryClient: QueryClient): () => void`、`getNotificationRealtimeSnapshot(): boolean`、`useNotificationRealtime(): void`、`useNotificationRealtimeConnected(): boolean`。
  - `notification-hooks.ts`：`useNotificationList` / `useUnreadNotificationCount` 改用连接状态决定 `refetchInterval`，`refetchOnWindowFocus: true` 不变。

- [ ] **Step 1: 安装前端依赖**

Run: `pnpm --filter @repo/web add socket.io-client`

Expected: `apps/web/package.json` dependencies 新增 `socket.io-client`。

- [ ] **Step 2: 写前端实时模块测试（先失败）**

创建 `apps/web/test/features/notifications/notification-realtime.test.ts`，用 `vi.hoisted` + `vi.mock('socket.io-client', ...)` 隔离网络：

- FakeSocket：手写 `Map<string, Set<(...args: unknown[]) => void>>`，实现 `on/off/disconnect(vi.fn())`，提供 `emitLocal(event, payload)` 触发本地监听。
- 用 `const queryClient = { invalidateQueries: vi.fn().mockResolvedValue(undefined) } as unknown as QueryClient` 作为桩。
- 测试 `resolveNotificationRefetchInterval`：`true → false`，`false → 30_000`。
- 测试 `attachNotificationRealtimeHandlers`：
  1. 触发 `notification:new` 且 payload 为合法 `NotificationDto`（含 `id: 'n1'`, `type: 'task_assigned'`, `taskId: 't1'`, `data: { taskId: 't1', title: '任务' }`, `readAt: null`, `createdAt: ISO`）→ `invalidateQueries` 被调用 2 次，参数分别为 `{ queryKey: ['notifications', 'list'] }` 与 `{ queryKey: ['notifications', 'unreadCount'] }`。
  2. 触发 `notification:new` 但 payload 非法（如 `{ id: 1 }`）→ 不调用 `invalidateQueries`。
  3. 触发 `connect` → `onConnectedChange(true)` 被调用且 `invalidateQueries` 被调用（重连补齐）；触发 `disconnect` 与 `connect_error` → `onConnectedChange(false)`。
  4. 调用 cleanup 后再触发 `notification:new` / `connect` 不再产生任何调用（避免退出登录后旧连接污染状态）。
- 测试 `connectNotificationRealtime`：
  1. `io` 以 `env.apiBaseUrl` 和 `{ withCredentials: true }` 调用。
  2. 触发 fake socket 的 `connect` 后 `useSyncExternalStore` 的快照函数（导出 `getNotificationRealtimeSnapshot`）为 `true`；清理函数执行后 `socket.disconnect` 被调用且快照回到 `false`。

Run: `pnpm --filter @repo/web test -- test/features/notifications/notification-realtime.test.ts`，Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现查询常量共用与实时模块**

`notification-query.ts` 扩展为（保留既有 `DEFAULT_NOTIFICATION_LIST_QUERY` / `NOTIFICATION_PAGE_SIZE`）：

```ts
import type { NotificationListQuery } from '@repo/shared'
import type { QueryClient } from '@tanstack/react-query'

export const NOTIFICATION_PAGE_SIZE = 10
export const NOTIFICATION_POLL_INTERVAL_MS = 30_000

export const DEFAULT_NOTIFICATION_LIST_QUERY: NotificationListQuery = {
  page: 1,
  pageSize: NOTIFICATION_PAGE_SIZE,
  unreadOnly: false,
}

export const notificationKeys = {
  all: ['notifications'] as const,
  lists: () => [...notificationKeys.all, 'list'] as const,
  list: (query: NotificationListQuery) => [...notificationKeys.lists(), query] as const,
  unreadCount: () => [...notificationKeys.all, 'unreadCount'] as const,
}

export async function invalidateNotificationQueries(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: notificationKeys.lists() }),
    queryClient.invalidateQueries({ queryKey: notificationKeys.unreadCount() }),
  ])
}
```

创建 `notification-realtime.ts`：

```ts
import { NOTIFICATION_REALTIME_EVENT, notificationDtoSchema } from '@repo/shared'
import type { QueryClient } from '@tanstack/react-query'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'
import { io, type Socket } from 'socket.io-client'
import { env } from '@/lib/env'
import { invalidateNotificationQueries, NOTIFICATION_POLL_INTERVAL_MS } from './notification-query'

type RealtimeSocket = Pick<Socket, 'on' | 'off' | 'disconnect'>

export function resolveNotificationRefetchInterval(connected: boolean): number | false {
  return connected ? false : NOTIFICATION_POLL_INTERVAL_MS
}

export function attachNotificationRealtimeHandlers(
  socket: RealtimeSocket,
  queryClient: QueryClient,
  onConnectedChange: (connected: boolean) => void,
): () => void {
  const handleConnect = () => {
    onConnectedChange(true)
    // 断线期间可能漏掉事件，重连成功后重新拉取一次对齐
    void invalidateNotificationQueries(queryClient)
  }
  const handleDisconnect = () => onConnectedChange(false)
  const handleConnectError = () => onConnectedChange(false)
  const handleNotification = (payload: unknown) => {
    if (!notificationDtoSchema.safeParse(payload).success) return
    // 复用现有 REST 查询与 TanStack Query 缓存，由服务端数据作为权威来源
    void invalidateNotificationQueries(queryClient)
  }
  socket.on('connect', handleConnect)
  socket.on('disconnect', handleDisconnect)
  socket.on('connect_error', handleConnectError)
  socket.on(NOTIFICATION_REALTIME_EVENT, handleNotification)
  return () => {
    socket.off('connect', handleConnect)
    socket.off('disconnect', handleDisconnect)
    socket.off('connect_error', handleConnectError)
    socket.off(NOTIFICATION_REALTIME_EVENT, handleNotification)
  }
}

let activeSocket: Socket | null = null
let connected = false
const listeners = new Set<() => void>()

function setConnected(next: boolean): void {
  if (connected === next) return
  connected = next
  for (const listener of listeners) listener()
}

export function connectNotificationRealtime(queryClient: QueryClient): () => void {
  const socket = io(env.apiBaseUrl, { withCredentials: true })
  activeSocket = socket
  const detach = attachNotificationRealtimeHandlers(socket, queryClient, (next) => {
    if (activeSocket === socket) setConnected(next)
  })
  return () => {
    detach()
    socket.disconnect()
    if (activeSocket === socket) {
      activeSocket = null
      setConnected(false)
    }
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getNotificationRealtimeSnapshot(): boolean {
  return connected
}

export function useNotificationRealtimeConnected(): boolean {
  return useSyncExternalStore(subscribe, getNotificationRealtimeSnapshot, () => false)
}

export function useNotificationRealtime(): void {
  const queryClient = useQueryClient()
  useEffect(() => connectNotificationRealtime(queryClient), [queryClient])
}
```

Run: `pnpm --filter @repo/web test -- test/features/notifications/notification-realtime.test.ts`，Expected: PASS。

- [ ] **Step 4: 改造通知 hooks 为实时优先、断线降级轮询**

`notification-hooks.ts` 移除本地 `NOTIFICATION_POLL_INTERVAL_MS`、`notificationKeys`、`invalidateNotificationQueries` 定义，从 `notification-query` 导入 keys / invalidate，从 `notification-realtime` 导入 `resolveNotificationRefetchInterval` 与 `useNotificationRealtimeConnected`：

```ts
export function useNotificationList(query: NotificationListQuery) {
  const connected = useNotificationRealtimeConnected()
  return useQuery({
    queryKey: notificationKeys.list(query),
    queryFn: () => listNotifications(query),
    placeholderData: keepPreviousData,
    refetchInterval: resolveNotificationRefetchInterval(connected),
    refetchOnWindowFocus: true,
  })
}

export function useUnreadNotificationCount() {
  const connected = useNotificationRealtimeConnected()
  return useQuery({
    queryKey: notificationKeys.unreadCount(),
    queryFn: getUnreadCount,
    refetchInterval: resolveNotificationRefetchInterval(connected),
    refetchOnWindowFocus: true,
  })
}
```

两个 mutation 的 `onSuccess` 改为 `() => invalidateNotificationQueries(queryClient)`。

- [ ] **Step 5: 在已登录布局挂载实时订阅**

`apps/web/src/routes/_auth/route.tsx` 的 `AuthLayout` 中调用 `useNotificationRealtime()`（组件卸载即退出登录 / 切走认证布局时自动断开并清理监听）。

- [ ] **Step 6: 跑前端测试、typecheck 与格式化**

Run:

```bash
pnpm --filter @repo/web test -- test/features/notifications test/features/auth test/i18n/locales.test.ts
pnpm --filter @repo/web typecheck
pnpm exec biome check --write apps/web/src apps/web/test
```

Expected: PASS（含既有通知 / 认证缓存测试），typecheck 0 error，Biome 0 error。

- [ ] **Step 7: 提交（等待用户确认）**

```bash
git add apps/web/src apps/web/test apps/web/package.json pnpm-lock.yaml
git commit -m "feat: 前端订阅实时通知并保留轮询降级"
```

---

### Task 4: 端到端验收与路线图同步

**Files:**

- Modify: `PROJECT_SPEC.md`
- Modify: `docs/superpowers/plans/2026-12-20-realtime-notifications.md`（勾选进度，如需要）

**Interfaces:**

- Consumes: Task 1–3 全部代码与测试
- Produces: 全仓 lint / typecheck / build / test 通过；端到端冒烟通过；`PROJECT_SPEC.md` 同步完成

- [ ] **Step 1: 全量质量门禁**

Run:

```bash
pnpm exec biome check --write .
pnpm lint
pnpm typecheck
pnpm build
pnpm --filter @repo/shared test
pnpm --filter @repo/db test
pnpm --filter @repo/server test
pnpm --filter @repo/web test
```

Expected: Biome / lint 0 error；全仓 typecheck、build 通过；shared / db / server / web 测试全部 PASS。

- [ ] **Step 2: 真实环境端到端冒烟（本地 Postgres / Redis 可用）**

不要停止用户已有的 dev 进程；如现有 3000 端口服务未运行最新构建，先构建后在空闲端口启动临时实例（设置 `PORT`、`BETTER_AUTH_URL` 指向该端口，结束后清理），或与用户确认后重启 dev 服务：

1. 启动后端，注册两个临时账号 A / B 并保留各自会话 Cookie。
2. 用 Node 脚本（借助 `apps/web` 已安装的 `socket.io-client`）以 B 的 Cookie 连接 `http://localhost:<port>`（`transports: ['websocket']` 或默认，`extraHeaders: { cookie }`）；确认 `connect` 成功；再验证不带 Cookie 的连接收到 `connect_error` 且 `message === 'unauthorized'`。
3. A 创建项目并把 B 加入成员，再创建任务并分配（`assigneeId` 为 B），断言 B 的 Socket 在 2 秒内收到 `notification:new`，payload 的 `id` / `type: 'task_assigned'` / `taskId` 与随后 `GET /api/notifications` 首条一致。
4. 触发 B 的连接断开后，A 再产生一条通知（评论或重新分配）；重连 B 或刷新前端 `/notifications` 页面后能通过 REST 拉到未读通知；浏览器打开 `/notifications` 与铃铛角标，确认收到新通知后列表与未读数实时刷新（前端断线 30s 轮询降级由 Task 3 单测覆盖）。
5. 断言 `GET /api/health` 正常、REST 接口仍可用；清理临时账号 / 项目 / 任务 / 通知数据；恢复/保持本地服务状态。

Expected: 上述握手拒绝、跨用户隔离、实时接收、重连补齐与 REST 共存全部符合预期。

- [ ] **Step 3: 同步 `PROJECT_SPEC.md`**

按文件当前内容更新：

1. 头部当前阶段改为：`> 当前阶段：P6 可靠性与并发控制已完成（含通知中心 Socket.IO 实时推送）→ 下一阶段 P9 — 部署与生产环境（P7 贯穿所有阶段）。`
2. 第 4 节实际执行顺序去掉「（P6 后可选 Socket.IO 实时通知）」的待办措辞，改为已完成的表述；第 23 节「当前阶段」删除 `- P6 后可选：将通知中心轮询替换为 Socket.IO 实时推送。`，并在「已完成」追加一条 Socket.IO 实时推送实现记录（网关握手认证 / `user:{userId}` 房间 / `notification:new` 事件 / 前端 `socket.io-client` + invalidate 现有查询 / 连接失败与断线保留 30s 轮询 / 重连补齐 / 单实例内存 Adapter）。
3. 第 12.5 节 P5.5 的「后续演进」引用改为已实现说明，并在实现说明中补充：`NotificationRealtimeGateway`、共享事件 `NOTIFICATION_REALTIME_EVENT`、前端实时订阅与轮询降级行为、单实例限制与未来多实例需 Socket.IO Redis Adapter。
4. 第 24 节第六步改为：`第六步：深入解决事务、并发、幂等性和故障恢复问题（P6 已完成，并完成通知中心 Socket.IO 实时推送）。`

- [ ] **Step 4: 格式化文档并最终检查**

Run:

```bash
pnpm exec biome check --write PROJECT_SPEC.md docs/superpowers/plans/2026-12-20-realtime-notifications.md
pnpm lint
grep -n "P6 后可选\|后续演进（P6 之后）" PROJECT_SPEC.md
```

Expected: 格式化与 lint 通过；grep 不再命中待办措辞。

- [ ] **Step 5: 提交（等待用户确认）**

```bash
git add PROJECT_SPEC.md docs/superpowers/plans/2026-12-20-realtime-notifications.md
git commit -m "docs: 完成 Socket.IO 实时通知并同步路线图"
```
