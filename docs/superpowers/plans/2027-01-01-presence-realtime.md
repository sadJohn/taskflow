# 用户在线状态（presence）SSE 增量推送 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在现有通知 SSE 通道上叠加用户在线状态：SSE 连接生命周期驱动 Redis 计数键（TTL 兜底），上下线变更经 Redis pub/sub 跨实例扇出、以 `presence:update` 事件增量推送给同项目成员，前端头像据此显示动态绿框。

**Architecture:** 复用 `/api/notifications/stream` 这一条 SSE 连接，新增 `presence:update` 事件类型。`NotificationRealtimeService` 在连接注册/释放/心跳时检测「本实例连接数 0↔1」的转变，调用 `PresenceService`（Redis `INCR/DECR/EXPIRE` 连接计数，`INCR===1` 判定为全集群上线，`DECR<=0` 判定为下线）。PresenceService 计算关注者（与该用户同项目的成员，排除本人），本地直投 + Redis pub/sub 广播到其他实例。前端由模块级 store（`useSyncExternalStore`）+ React Query 低频轮询快照兜底消费。负责人头像信息（name/imageUrl）不 join 任务查询，走独立的批量用户摘要接口 `GET /users/batch`（Task 9），前端用 React Query 长缓存。头像统一展示在任务卡片右上角。

**Tech Stack:** NestJS（现有 `realtime` 模块）、ioredis（pub/sub 需专用 subscriber 连接）、Drizzle（`@repo/db` 的 `projectMember` 表）、zod（shared 契约）、TanStack Query、`useSyncExternalStore`。**不引入任何新依赖。**

**Spec:** 本对话 2027-01-01 方案讨论（方案 B：快照轮询 + SSE 增量推送）。关键决定记录于本计划的 Global Constraints 与各任务 Interfaces。

## Global Constraints

- 包管理只用 `pnpm`；严禁新增依赖（ioredis / zod / react-query 均已在依赖中）。
- TypeScript `strict: true`，严禁 `any`。
- 共享契约一律放 `packages/shared/src/schemas/`，用 `z.infer` 导出类型，经 `src/index.ts` 统一导出；前后端不得各自定义同类结构。
- 服务端所有 REST 响应由全局拦截器包装，Controller 只返回 `data` 主体；禁止裸返数组，批量接口返回 `{ onlineUserIds: string[] }`。
- 后端异常走 `BusinessException` + messageKey；本功能无用户可见业务文案，只有日志，禁止新增硬编码提示文案。
- 依赖方向：web → shared；server → shared/db；前端严禁引用 `@repo/db`。
- `presence:{userId}` 键值是**连接计数**（int），非 null 即在线；TTL 60s，SSE 心跳（20s）顺带续期；Redis 不可用时 presence 全链路降级为 no-op（查询返回空集合、写操作跳过），不得影响通知功能。
- presence 变更推送是 best-effort：任何失败只记 warn 日志，不向调用方抛错。
- 命令一律从仓库根目录运行：`pnpm --filter @repo/server test` 等。

## Review Focus

- **同用户多标签页**：第二个标签页连接建立不应再次发布上线事件（`INCR===2` 不推送）、最后一个标签页关闭才发布下线。→ Task 3 测试 2/3。
- **跨实例**：实例 A 上用户上线、实例 B 上同项目成员的 SSE 必须收到事件。→ Task 3 pub/sub 测试 + Task 8 集成验证。
- **Redis 中途故障**：`onConnect/onDisconnect` 抛错不得影响 SSE 连接注册与通知推送（void + catch + warn）。→ Task 3 测试 6。
- **计数下溢**：进程崩溃未 DECR 后重启，DECR 结果 ≤ 0 时按离线处理并 DEL 键，不得产生负数常驻键。→ Task 3 测试 3。
- **前端快照隔离**：任务页快照不得清掉成员面板已知的在线状态（快照只覆盖本次查询的 id）。→ Task 6 store 测试 3。
- **畸形 SSE 载荷**：`presence:update` 数据不符合 `presenceChangeSchema` 时静默忽略。→ Task 7 测试 2。
- **用户摘要越权枚举**：`GET /users/batch` 只返回请求者的共同项目成员（含本人），其余 id 静默丢弃，防止按 id 枚举任意用户。→ Task 9 测试 2。

---

### Task 1: Shared presence 契约

**Files:**

- Create: `packages/shared/src/schemas/presence.ts`
- Modify: `packages/shared/src/index.ts`（在 `./schemas/notification.js` 之后追加一行导出）
- Test: `packages/shared/test/schemas/presence.test.ts`

**Interfaces:**

- Consumes: 无（仅 zod）。
- Produces（后续任务全部依赖）:
  - `PRESENCE_REALTIME_EVENT = 'presence:update'`
  - `PRESENCE_MAX_USER_IDS = 100`
  - `encodePresenceUserIds(ids: string[]): string`（去重、过滤空串、截断到 100 个后以 `,` 连接；无可用 id 返回 `''`）
  - `parsePresenceUserIds(raw: string): string[]`（按 `,` 切分、过滤空串、去重、截断到 100）
  - `presenceQuerySchema = z.object({ userIds: z.string().min(1).max(2000) })`
  - `presenceDtoSchema = z.object({ onlineUserIds: z.array(z.string()).max(PRESENCE_MAX_USER_IDS) })`
  - `presenceChangeSchema = z.object({ userId: z.string().min(1), online: z.boolean() })`
  - `type PresenceDto = z.infer<typeof presenceDtoSchema>`、`type PresenceChange = z.infer<typeof presenceChangeSchema>`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest'
import {
  encodePresenceUserIds,
  parsePresenceUserIds,
  presenceChangeSchema,
} from '../../../src/schemas/presence.js'

describe('presence contract', () => {
  it('encodePresenceUserIds 去重、过滤空串并截断到 100 个', () => {
    const ids = Array.from({ length: 120 }, (_, i) => `u${i}`)
    const encoded = encodePresenceUserIds(['u1', '', 'u1', ...ids])
    expect(parsePresenceUserIds(encoded)).toHaveLength(100)
    expect(encoded.split(',')).not.toContain('')
  })
  it('encode 空输入返回空串，parse 空串返回空数组', () => {
    expect(encodePresenceUserIds([])).toBe('')
    expect(parsePresenceUserIds('')).toEqual([])
    expect(parsePresenceUserIds(', ,')).toEqual([])
  })
  it('presenceChangeSchema 拒绝缺字段或类型错误的载荷', () => {
    expect(presenceChangeSchema.safeParse({ userId: 'u1', online: true }).success).toBe(true)
    expect(presenceChangeSchema.safeParse({ userId: 'u1' }).success).toBe(false)
    expect(presenceChangeSchema.safeParse({ userId: 'u1', online: 'yes' }).success).toBe(false)
    expect(presenceChangeSchema.safeParse({ userId: '', online: true }).success).toBe(false)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @repo/shared test -- presence`
Expected: FAIL（模块不存在）

- [ ] **Step 3: Implement `packages/shared/src/schemas/presence.ts`**

按 Interfaces 逐项实现；`encodePresenceUserIds` 用 `Array.from(new Set(ids.filter(id => id.length > 0))).slice(0, PRESENCE_MAX_USER_IDS).join(',')`；`parsePresenceUserIds` 用 `Array.from(new Set(raw.split(',').map(s => s.trim()).filter(s => s.length > 0))).slice(0, PRESENCE_MAX_USER_IDS)`。在 `src/index.ts` 追加 `export * from './schemas/presence.js'`。

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @repo/shared test -- presence`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/shared/src/schemas/presence.ts packages/shared/src/index.ts packages/shared/test/schemas/presence.test.ts
git commit -m "feat(shared): add presence query/realtime contract"
```

---

### Task 2: 关注者查询（ProjectMemberRepository）与模块接线

**Files:**

- Modify: `apps/server/src/modules/projects/project-member.repository.ts`（类末尾追加两个方法）
- Modify: `apps/server/src/modules/projects/project.module.ts:15`（exports 追加 `ProjectMemberRepository`）
- Test: `apps/server/test/integration/presence.test.ts`（新建，见 Task 8 集成验证前置）

**Interfaces:**

- Consumes: 现有 `Database` 注入、`schema.projectMember`。
- Produces（Task 3 依赖）:
  - `ProjectMemberRepository.listProjectIdsByUser(userId: string): Promise<string[]>`
  - `ProjectMemberRepository.listDistinctMemberUserIdsByProjects(projectIds: string[], excludeUserId: string | null): Promise<string[]>`（`projectIds` 为空时直接返回 `[]`，不得发 SQL；`excludeUserId` 为 null 时不加 `ne` 条件）

- [ ] **Step 1: Write the failing test**

集成测试沿用 `apps/server/test/integration/helpers.ts` 与 `projects.test.ts` 的建库/造数模式：

```ts
// 场景：项目 p1 含 u1(发起者)、u2、u3；项目 p2 含 u1、u2
// listProjectIdsByUser(u1) → ['p1', 'p2']
// listDistinctMemberUserIdsByProjects(['p1','p2'], 'u1') → ['u2','u3']（去重、排除 u1）
// listDistinctMemberUserIdsByProjects([], null) → []
```

断言三个用例的返回值与上述一致（顺序不敏感，用 `expect(new Set(result)).toEqual(...)` 或排序后比较）。

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @repo/server test integration/presence`
Expected: FAIL（方法不存在）

- [ ] **Step 3: Implement the two repository methods**

用 drizzle `selectDistinct({ userId: schema.projectMember.userId })` + `inArray(schema.projectMember.projectId, projectIds)` + 可选 `ne(schema.projectMember.userId, excludeUserId)`（`and()` 组合）。从 `drizzle-orm` 追加导入 `inArray`、`ne`。

- [ ] **Step 4: Modify `project.module.ts` exports 为 `[ProjectService, ProjectMemberRepository]`**

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm --filter @repo/server test integration/presence`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/modules/projects/project-member.repository.ts apps/server/src/modules/projects/project.module.ts apps/server/test/integration/presence.test.ts
git commit -m "feat(server): add presence watcher queries to project member repository"
```

---

### Task 3: PresenceService（Redis 计数 + pub/sub 扇出）

**Files:**

- Create: `apps/server/src/modules/realtime/presence.service.ts`
- Modify: `apps/server/src/modules/realtime/realtime.module.ts`（providers 加 `PresenceService`，exports 加 `PresenceService`，imports 加 `ProjectModule`）
- Test: `apps/server/test/modules/realtime/presence.service.test.ts`

**Interfaces:**

- Consumes: `RedisService`（现有）、`ProjectMemberRepository`（Task 2）、shared 的 `PRESENCE_CHANNEL` 不进 shared——本任务自定常量。
- Produces（Task 4/5 依赖）:
  - `PRESENCE_KEY_PREFIX = 'presence:'`、`PRESENCE_TTL_SECONDS = 60`、`PRESENCE_CHANNEL = 'presence:changes'`
  - `class PresenceService implements OnModuleDestroy, NotificationPresenceHooks`
  - `onConnect(userId: string): void` — `INCR presence:{userId}` + `EXPIRE 60`；`INCR` 结果 `=== 1` 时触发变更广播（`online: true`）
  - `onHeartbeat(userId: string): void` — `EXPIRE presence:{userId} 60`
  - `onDisconnect(userId: string): void` — `DECR`；结果 `<= 0` 时 `DEL` 并广播（`online: false`），否则不动
  - `async listOnline(userIds: string[]): Promise<string[]>` — `MGET`，返回值非 null 的 id；`userIds` 为空或 Redis 不可用返回 `[]`
  - 构造函数：`constructor(redisService: RedisService, projectMemberRepository: ProjectMemberRepository, notificationRealtime: NotificationRealtimeService)`——注意循环依赖：Task 4 会给 `NotificationRealtimeService` 注入 `PresenceService`，改用 `@Inject(forwardRef(() => PresenceService))` 于 Task 4 中处理，本任务先把 `NotificationRealtimeService` 的依赖声明为 `@Inject(forwardRef(() => NotificationRealtimeService))`
  - 广播内容：本地直投 `notificationRealtime.publishPresence(watchers, change)`；跨实例 `redis.publish(PRESENCE_CHANNEL, JSON.stringify({ watchers: string[], change: { userId: string; online: boolean } }))`
  - subscriber：模块初始化时若 `redisService.enabled`，用 `new Redis(config.get('REDIS_URL')!)` 建独立连接（pub/sub 模式 ioredis 不能复用主连接），`subscribe(PRESENCE_CHANNEL)`，`message` 回调里 `JSON.parse` 后调 `notificationRealtime.publishPresence(msg.watchers, msg.change)`，解析失败仅 warn；`onModuleDestroy` 中 `quit()` 该连接（status 非 ready 时 `disconnect()`，复用 `closeRedisClient`）
  - 所有公开方法体内对 Redis/DB 的调用一律 try/catch + `Logger.warn`，不向调用方抛错；watchers 计算结果为空数组则跳过广播

- [ ] **Step 1: Write the failing test**

测试风格照抄 `notification-realtime.service.test.ts`：直接 `new` 实例、stub 依赖（`as unknown as RedisService` 传入带 `getClient()` 的假对象；假 ioredis 客户端用对象字面量记录 `incr/decr/expire/del/mget/publish` 调用并按脚本返回值）；`notificationRealtime` 用只实现 `publishPresence` 的假对象。

用例：

1. `onConnect` 假 INCR 返回 1：调用 `publish` 一次（channel、payload 含 `change.online === true`）且本地 `publishPresence` 收到同一 change；假 INCR 返回 2：不 publish 不直投。
2. `onDisconnect` 假 DECR 返回 0：`DEL` + 广播 offline；DECR 返回 1：不 DEL 不广播。
3. `onHeartbeat`：`EXPIRE presence:u1 60` 被调用。
4. `listOnline(['u1','u2','u3'])`，假 MGET 返回 `['2', null, '1']` → `['u1','u3']`；空数组 → 不发 MGET 返回 `[]`。
5. watchers 为空（stub repo 返回 `[]`）→ 无 publish 无直投。
6. Redis 抛错（incr 拒绝）：`onConnect` 不抛错且 `Logger.prototype.warn` 被调用。
7. subscriber `message` 收到合法 payload → 本地 `publishPresence(watchers, change)` 被调；非法 JSON → 仅 warn。

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @repo/server test -- presence.service`
Expected: FAIL（文件不存在）

- [ ] **Step 3: Implement `presence.service.ts`**

按 Interfaces 实现。广播统一收敛到私有 `publishChange(userId: string, online: boolean): Promise<void>`：`const projectIds = await repo.listProjectIdsByUser(userId)` → `watchers = await repo.listDistinctMemberUserIdsByProjects(projectIds, userId)` → 为空返回 → 本地直投 + `client.publish(...)`，整体 try/catch。`onConnect/onHeartbeat/onDisconnect` 以 `void this.xxx().catch(warn)` 形式调用，保证同步返回。`onModuleInit` 里创建 subscriber；`Redis` 与 `closeRedisClient` 从 `../redis/redis.client.js` 导入。

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @repo/server test -- presence.service`
Expected: PASS

- [ ] **Step 5: Update `realtime.module.ts`**

```ts
@Module({
  imports: [forwardRef(() => ProjectModule)],
  controllers: [NotificationRealtimeController],
  providers: [NotificationRealtimeService, PresenceService],
  exports: [NotificationRealtimeService, PresenceService],
})
```
`forwardRef` 从 `@nestjs/common` 导入（Task 4 会形成双向引用）。

- [ ] **Step 6: Run server typecheck**

Run: `pnpm --filter @repo/server typecheck`
Expected: PASS（此时 PresenceService 注入 NotificationRealtimeService 还未形成环，typecheck 应通过）

- [ ] **Step 7: Commit**

```bash
git add apps/server/src/modules/realtime/presence.service.ts apps/server/src/modules/realtime/realtime.module.ts apps/server/test/modules/realtime/presence.service.test.ts
git commit -m "feat(server): add Redis-backed presence service with pub/sub fanout"
```

---

### Task 4: NotificationRealtimeService 接入生命周期钩子与本地直投

**Files:**

- Modify: `apps/server/src/modules/realtime/notification-realtime.service.ts`
- Test: `apps/server/test/modules/realtime/notification-realtime.service.test.ts`（追加用例）

**Interfaces:**

- Consumes: shared `PresenceChange`；Task 3 的 `PresenceService`（满足下述鸭子类型接口即可，不 import 类避免环）。
- Produces:
  - `export interface NotificationPresenceHooks { onConnect(userId: string): void; onHeartbeat(userId: string): void; onDisconnect(userId: string): void }`
  - `constructor(@Optional() @Inject(forwardRef(() => PresenceService)) private readonly presence?: NotificationPresenceHooks)`——参数类型是鸭子类型接口（测试可直接 `new NotificationRealtimeService()` 不传参，也不用 import PresenceService）；DI token 用 `forwardRef(() => PresenceService)` 与 Task 3 的反向注入配对解决循环依赖
  - `publishPresence(watchers: string[], change: PresenceChange): void` — 对每个有本地连接的 watcher 写帧 `event: presence:update\ndata: ${JSON.stringify(change)}\n\n`（一个用户一次注册即可拿到帧，去重 watchers）

- [ ] **Step 1: Write the failing tests**（追加到现有测试文件）

```ts
const presenceStub = { onConnect: vi.fn(), onHeartbeat: vi.fn(), onDisconnect: vi.fn() }
// 1. new NotificationRealtimeService(presenceStub)；register('u1', r) → onConnect('u1') 恰一次
// 2. 再 register('u1', r2) → onConnect 仍只被调 1 次（本实例 0→1 才算转变）
// 3. unsubscribe r、r2 → onDisconnect('u1') 恰一次（最后一个连接释放才调）
// 4. fake timers 下 advanceTimersByTime(SSE_HEARTBEAT_INTERVAL_MS) → onHeartbeat('u1') 被调
// 5. publishPresence(['u1','u2'], change) → 只有 u1 的连接收到帧，帧首行为 'event: presence:update'
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @repo/server test -- notification-realtime.service`
Expected: 新增用例 FAIL，原有用例 PASS

- [ ] **Step 3: Implement**

- `register`：`const set = this.connections.get(userId)`；不存在时创建并记 `const isLocalOnlineStart = !set`；连接加入后 `this.presence?.onConnect(userId)`（hooks 为同步 void 签名，PresenceService 内部已自行兜错）。
- 心跳回调：现回调 `() => this.writeFrame(userId, connection, ': ping\n\n')` 改为再追加 `this.presence?.onHeartbeat(userId)`。
- `releaseConnection`：`set.delete` 后 `if (set.size === 0)` 分支里（现有 `this.connections.delete(userId)` 处）追加 `this.presence?.onDisconnect(userId)`。
- `publishPresence`：按 `userId → Set<SseConnection>` 查本地连接，对去重后的 watcher 集合逐连接写帧（复用 `writeFrame`）。

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @repo/server test -- notification-realtime.service`
Expected: 全部 PASS

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/modules/realtime/notification-realtime.service.ts apps/server/test/modules/realtime/notification-realtime.service.test.ts
git commit -m "feat(server): emit presence lifecycle hooks and local presence delivery over SSE"
```

---

### Task 5: PresenceController（GET /presence）与双向依赖闭环

**Files:**

- Create: `apps/server/src/modules/realtime/presence.controller.ts`
- Modify: `apps/server/src/modules/realtime/realtime.module.ts`（controllers 追加 `PresenceController`）
- Test: `apps/server/test/modules/realtime/presence.controller.test.ts`

**Interfaces:**

- Consumes: shared `presenceQuerySchema / PresenceDto / parsePresenceUserIds`；Task 3 `PresenceService.listOnline`；现有 `AuthGuard`、`CurrentUser`、`ZodQuery`。
- Produces:
  - `@Controller('presence')` + `@UseGuards(AuthGuard)`，`@Get() list(@CurrentUser() user: SessionUser, @ZodQuery(presenceQuerySchema) query: PresenceQuery): Promise<PresenceDto>`
  - 实现：`return { onlineUserIds: await this.presence.listOnline(parsePresenceUserIds(query.userIds)) }`（全局拦截器负责包装；`user.id` 不参与查询语义，仅鉴权）

- [ ] **Step 1: Write the failing test**

```ts
// stub PresenceService：listOnline 记录入参并返回 ['u2']
// new PresenceController(stub as never)（或结构兼容对象）
// await controller.list(user, { userIds: 'u1,u2,,u2,u3' })
// → 断言 stub 收到 parsePresenceUserIds('u1,u2,,u2,u3') 即 ['u1','u2','u3']
// → 返回值 { onlineUserIds: ['u2'] }
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @repo/server test -- presence.controller`
Expected: FAIL

- [ ] **Step 3: Implement controller**（照 `notification.controller.ts` 的导入与装饰器风格）

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @repo/server test -- presence.controller`
Expected: PASS

- [ ] **Step 5: 双向依赖闭环检查**

Task 3/4 已通过 `forwardRef` 双侧配对（`PresenceService → NotificationRealtimeService`、`NotificationRealtimeService 的 @Optional token → PresenceService`）。验证方式：`pnpm --filter @repo/server typecheck && pnpm --filter @repo/server test` 通过且本地 `pnpm --filter @repo/server dev` 启动无 Nest DI 循环报错；若仍有循环报错，按报错模块补 `forwardRef` 标注。

- [ ] **Step 6: 全量 server 测试 + typecheck + lint**

Run: `pnpm --filter @repo/server test && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint`
Expected: 全部 PASS

- [ ] **Step 7: Commit**

```bash
git add apps/server/src/modules/realtime/presence.controller.ts apps/server/src/modules/realtime/realtime.module.ts apps/server/test/modules/realtime/presence.controller.test.ts
git commit -m "feat(server): expose batch presence endpoint"
```

---

### Task 6: 前端 presence store、API 与快照同步

**Files:**

- Create: `apps/web/src/features/presence/presence-api.ts`
- Create: `apps/web/src/features/presence/presence-store.ts`
- Create: `apps/web/src/features/presence/presence-query.ts`
- Test: `apps/web/test/features/presence/presence-store.test.ts`
- Test: `apps/web/test/features/presence/presence-api.test.ts`

**Interfaces:**

- Consumes: shared `PresenceDto / PresenceChange / encodePresenceUserIds`；现有 `request`（`@/lib/api-client`）。
- Produces（Task 7/8 依赖）:
  - `getPresence(userIds: string[]): Promise<PresenceDto>` — `request<PresenceDto>('presence', { searchParams: { userIds: encodePresenceUserIds(userIds) } })`
  - store：`subscribePresence(listener: () => void): () => void`、`isUserOnline(userId: string): boolean`、`applyPresenceSnapshot(userIds: string[], onlineUserIds: string[]): void`（只覆盖 `userIds` 内成员：在 `onlineUserIds` 中 → add，否则 delete；不触碰其他 id）、`applyPresenceChange(change: PresenceChange): void`
  - hooks：`useIsUserOnline(userId: string): boolean`（`useSyncExternalStore` 订阅，getSnapshot 返回 `isUserOnline(userId)` 的布尔值）
  - `usePresenceSync(userIds: string[]): void` — React Query：key 为 `['presence', encodePresenceUserIds([...userIds].sort())]`，`staleTime: 20_000`，`refetchInterval: 30_000`，`enabled: userIds.length > 0`；`queryFn` 请求后调 `applyPresenceSnapshot(userIds, dto.onlineUserIds)` 再返回 dto
  - 常量：`PRESENCE_STALE_TIME_MS = 20_000`、`PRESENCE_REFETCH_INTERVAL_MS = 30_000`

- [ ] **Step 1: Write the failing tests**

store 测试（纯模块，无需渲染）：

1. `applyPresenceSnapshot(['u1','u2'], ['u1'])` → `isUserOnline('u1') === true`、`isUserOnline('u2') === false`、版本号自增。
2. `applyPresenceChange({ userId: 'u2', online: true })` → `isUserOnline('u2') === true`。
3. 页面 A 快照不清掉页面 B 的状态：先 snapshot `['u1'], ['u1']`，再 snapshot `['u9'], []` → `isUserOnline('u1')` 仍为 true。
4. 订阅：subscribe 后 apply → listener 被调；退订后不再被调。

api 测试照 `settings-api.test.ts` 的 `vi.stubGlobal('fetch', ...)` + envelope 模式：断言请求 URL 为 `.../api/presence?userIds=u1%2Cu2`、返回解包后的 `{ onlineUserIds }`。

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @repo/web test -- presence`
Expected: FAIL（模块不存在）

- [ ] **Step 3: Implement three files**

store 用模块级 `Set<string>` + `version` 计数 + listener `Set`，写法参照 `features/notifications/notification-realtime.ts:50-91` 的 connected store 模式。

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @repo/web test -- presence`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/presence apps/web/test/features/presence
git commit -m "feat(web): add presence store, api client and snapshot sync query"
```

---

### Task 7: 前端 SSE 接线与 UserAvatar 绿框

**Files:**

- Modify: `apps/web/src/features/notifications/notification-realtime.ts`（`attachNotificationRealtimeHandlers` 追加 presence 事件监听）
- Modify: `apps/web/src/components/user-avatar.tsx`
- Test: `apps/web/test/features/presence/presence-realtime.test.ts`

**Interfaces:**

- Consumes: shared `PRESENCE_REALTIME_EVENT / presenceChangeSchema`；Task 6 `applyPresenceChange`。
- Produces:
  - `attachNotificationRealtimeHandlers` 收到 `PRESENCE_REALTIME_EVENT` 时：`JSON.parse` → `presenceChangeSchema.safeParse` → 通过则 `applyPresenceChange(data)`，任何失败静默 return（与现有 notification 事件处理一致）
  - `UserAvatarProps` 新增 `online?: boolean`（默认 false）；为 true 时在外层 `<span>` 追加 `ring-2 ring-emerald-500 ring-offset-2 ring-offset-background animate-pulse`

- [ ] **Step 1: Write the failing test**

```ts
// 构造最小 NotificationRealtimeSource 假对象：addEventListener 记录 (type, handler)，
// removeEventListener/close 为空实现；onConnectedChange 用 vi.fn()
// 1. attach 后手动触发 { type: PRESENCE_REALTIME_EVENT, data: JSON.stringify({ userId: 'u1', online: true }) }
//    → isUserOnline('u1') === true
// 2. 触发 data: 'not-json' 与 data: '{"userId":"u1"}' → 不抛错且状态不变
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @repo/web test -- presence-realtime`
Expected: FAIL

- [ ] **Step 3: Implement**

`user-avatar.tsx`：`interface UserAvatarProps` 加 `online?: boolean`；`cn(...)` 里追加 `online && 'ring-2 ring-emerald-500 ring-offset-2 ring-offset-background animate-pulse'`。

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @repo/web test -- presence-realtime && pnpm --filter @repo/web test -- notification`
Expected: PASS（含原有 notification 测试不回归）

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/notifications/notification-realtime.ts apps/web/src/components/user-avatar.tsx apps/web/test/features/presence/presence-realtime.test.ts
git commit -m "feat(web): apply presence changes from SSE and add online ring to UserAvatar"
```

---

### Task 8: 页面消费（成员面板 + 任务卡右上角负责人头像）

**Files:**

- Modify: `apps/web/src/features/projects/components/project-members-panel.tsx:127-133`
- Create: `apps/web/src/features/tasks/task-assignee.ts`（纯函数）
- Modify: `apps/web/src/features/tasks/components/task-card.tsx`
- Modify: `apps/web/src/routes/_auth/projects/$projectId.tsx:171` 附近
- Test: `apps/web/test/features/tasks/task-assignee.test.ts`
- Modify: `apps/server/test/integration/presence.test.ts`（Task 2 已建，追加端到端用例）

**Interfaces:**

- Consumes: Task 6 `usePresenceSync / useIsUserOnline`、Task 7 `UserAvatar online`、现有 `useProjectMembers`。
- Produces:
  - `resolveTaskAssignee(assigneeId: string | null, members: ProjectMemberDto[]): { id: string; name: string; imageUrl: string | null } | null` — 纯函数，未分配或不在成员表时返回 null
  - `TaskCardProps` 新增 `assignee?: { id: string; name: string; imageUrl: string | null } | null`（缺省不渲染头像）。头像渲染在**卡片右上角**：`<Card>` 加 `relative`，头像 `<UserAvatar name imageUrl size="xs" className="absolute right-3 top-3" online={...} />`；标题链接容器在传入 assignee 时追加 `pr-8` 防止长标题压到头像。在线状态由 TaskCard 内部 `useIsUserOnline(assignee.id)` 自取（每卡片一个 `useSyncExternalStore` 订阅，无需页面层逐个传 online）
  - `ProjectMembersPanel`：`usePresenceSync(members.map(m => m.userId))` + 逐成员 `online={useIsUserOnline(member.userId)}` 传给 `UserAvatar`（面板按成员行拆子组件 `MemberRow` 以满足 hooks 规则）
  - `$projectId.tsx`：`usePresenceSync`（成员 id 与 assignee id 的并集，去重后传入），TaskCard 传 `assignee={resolveTaskAssignee(task.assigneeId, members)}`

- [ ] **Step 1: Write the failing test**（`task-assignee.test.ts`：纯函数三例——命中成员返回摘要、assigneeId 为 null 返回 null、不在成员表返回 null）

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @repo/web test -- task-assignee`
Expected: FAIL

- [ ] **Step 3: Implement**（按上述 Interfaces 逐文件修改；全局任务列表页 `routes/_auth/tasks/index.tsx` 本任务**不改**，头像数据由 Task 9 的批量用户摘要接口供给）

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @repo/web test && pnpm --filter @repo/web typecheck && pnpm --filter @repo/web lint`
Expected: PASS

- [ ] **Step 5: 集成端到端验证**

前置：`docker compose -f docker-compose.dev.yml up -d postgres redis`，server `pnpm --filter @repo/server dev`，web `pnpm --filter @repo/web dev`。

1. `curl` 无法带 SSE 的登录态，改用浏览器开两个隐身窗口分别登录同项目的两个账号。
2. 账号 A 的 SSE 已连（DevTools Network 里 `stream` 请求 pending）；账号 B 上线 → A 窗口 DevTools EventStream 收到 `event: presence:update` + `{"userId":"<B>","online":true}`，B 头像绿框出现；B 关闭标签页 → 约 1 秒内 A 收到 `online:false`。
3. `docker compose -f docker-compose.dev.yml stop redis` 后重启页面：任务/成员页正常渲染、头像全部灰显、通知不受影响。
4. 把 `apps/server/test/integration/presence.test.ts` 补一个端到端服务层用例：集成环境里通过真实 service 调 `onConnect` → `redis.get('presence:u1')` 为 `'1'`；`onDisconnect` → key 不存在。

- [ ] **Step 6: 全仓库验证**

Run: `pnpm -r test && pnpm -r typecheck && pnpm -r lint`
Expected: 全部 PASS

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/features/projects/components/project-members-panel.tsx apps/web/src/features/tasks/task-assignee.ts apps/web/src/features/tasks/components/task-card.tsx "apps/web/src/routes/_auth/projects" apps/web/test/features/tasks/task-assignee.test.ts apps/server/test/integration/presence.test.ts
git commit -m "feat(web): show online assignee avatar at task card top-right corner"
```

---

### Task 9: 批量用户摘要接口与全局任务列表页头像

**Files:**

- Modify: `packages/shared/src/schemas/user.ts`（追加 schema 与类型）
- Modify: `packages/shared/test/schemas/user.test.ts`（追加用例）
- Modify: `apps/server/src/modules/me/me.repository.ts`（追加方法）
- Modify: `apps/server/src/modules/me/me.service.ts`（追加方法）
- Create: `apps/server/src/modules/me/users.controller.ts`
- Modify: `apps/server/src/modules/me/me.module.ts`（注册 controller）
- Create: `apps/web/src/features/users/users-api.ts`
- Create: `apps/web/src/features/users/users-query.ts`
- Modify: `apps/web/src/routes/_auth/tasks/index.tsx`
- Test: `apps/server/test/modules/me/users.controller.test.ts`
- Test: `apps/web/test/features/users/users-api.test.ts`

**Interfaces:**

- Consumes: shared `parsePresenceUserIds`（解析逻辑同构，直接复用）；Task 6 `usePresenceSync / useIsUserOnline`；Task 8 `TaskCard assignee` prop 与 `resolveTaskAssignee`（本任务改由摘要 map 解析）；现有 `MeRepository` 的 drizzle 模式、`AuthGuard`、`CurrentUser`、`ZodQuery`。
- Produces:
  - shared（`schemas/user.ts` 追加）:
    - `usersBatchQuerySchema = z.object({ userIds: z.string().min(1).max(2000) })`（与 `presenceQuerySchema` 同构，独立定义保持领域边界）
    - `userSummarySchema = z.object({ id: z.string(), name: z.string(), imageUrl: z.string().nullable() })`
    - `userBatchDtoSchema = z.object({ users: z.array(userSummarySchema).max(100) })`
    - `type UserSummary = z.infer<typeof userSummarySchema>`、`type UserBatchDto = z.infer<typeof userBatchDtoSchema>`
  - server:
    - `MeRepository.listUsersByIds(userIds: string[]): Promise<MeUserRow[]>` — `select id/email/name/image` + `inArray(schema.user.id, userIds)`；`userIds` 为空返回 `[]` 不发 SQL
    - `MeService.listUserSummaries(requesterId: string, userIds: string[]): Promise<UserSummary[]>` — 先 `meRepository.listCoMemberIds(requesterId)`（现有方法），允许集 = 共同成员 ∪ {requesterId}，与请求 id 求交后 `listUsersByIds`，映射为 `{ id, name, imageUrl }`（**不含 email**）；顺序按传入 ids 排列，过滤后为空返回 `[]`
    - `UsersController`：`@Controller('users')` + `@UseGuards(AuthGuard)`，`@Get('batch')` 返回 `Promise<UserBatchDto>`，入参 `@ZodQuery(usersBatchQuerySchema)`，body 实现为 `this.meService.listUserSummaries(user.id, parsePresenceUserIds(query.userIds))` 再包 `{ users }`
    - `me.module.ts` controllers 追加 `UsersController`
  - web:
    - `getUsersBatch(userIds: string[]): Promise<UserBatchDto>` — `request<UserBatchDto>('users/batch', { searchParams: { userIds: encodePresenceUserIds(userIds) } })`
    - `useUserSummaries(userIds: string[]): Map<string, UserSummary>` — React Query：key `['users', 'batch', encodePresenceUserIds([...userIds].sort())]`，`staleTime: 300_000`（姓名/头像低频变化，长缓存），`enabled: userIds.length > 0`；`useMemo` 把 `data.users` 聚成 `Map<id, UserSummary>`
  - 页面接线（`tasks/index.tsx`）:
    - `const assigneeIds = useMemo(() => items.map(t => t.assigneeId).filter((id): id is string => id !== null), [items])`
    - `usePresenceSync(assigneeIds)` + `const summaries = useUserSummaries(assigneeIds)`
    - TaskCard 传 `assignee={task.assigneeId ? summaries.get(task.assigneeId) ?? null : null}`

- [ ] **Step 1: Write the failing tests**

shared（追加到 `packages/shared/test/schemas/user.test.ts`）：`userSummarySchema` 接受 `{ id: 'u1', name: '张三', imageUrl: null }`，拒绝缺 name；`userBatchDtoSchema.users` 长度超 100 拒绝。

server（两个文件）：

- `apps/server/test/modules/me/users.controller.test.ts`（新建，直接 `new UsersController(stubService)`）：`getBatch(user, { userIds: 'u1,u2,,u2,u3' })` → service 收到 `parsePresenceUserIds` 结果 `['u1','u2','u3']`，返回 `{ users: [...] }`。
- `apps/server/test/modules/me/me.service.test.ts`（不存在则新建；stub `MeRepository` 的 `listCoMemberIds` 返回 `['u2']`）：`listUserSummaries('u9', ['u1','u2'])` → 仅返回 u2 的摘要（数组无 u1），且每个摘要只有 id/name/imageUrl 字段、不含 email；`listUserSummaries('u9', ['u9'])` → 本人摘要正常返回。

web（`users-api.test.ts`，照 settings-api 的 fetch stub 模式）：断言请求 URL 为 `.../api/users/batch?userIds=u1%2Cu2`、返回解包后的 `{ users }`。

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @repo/shared test -- user && pnpm --filter @repo/server test -- users.controller && pnpm --filter @repo/web test -- users-api`
Expected: FAIL

- [ ] **Step 3: Implement**（按上述 Interfaces；注意 `listUserSummaries` 里共同成员过滤是权限边界，不是优化）

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @repo/shared test && pnpm --filter @repo/server test && pnpm --filter @repo/web test`
Expected: 全部 PASS

- [ ] **Step 5: 全局任务页接线验证**

Run: `pnpm --filter @repo/web typecheck && pnpm --filter @repo/web lint && pnpm --filter @repo/web dev` 后手动确认：有负责人的任务卡片右上角出现头像（无摘要数据时先渲染 initials 占位），负责人在线时绿框脉冲；无负责人卡片无头像。

- [ ] **Step 6: Commit**

```bash
git add packages/shared/src/schemas/user.ts packages/shared/test/schemas/user.test.ts apps/server/src/modules/me apps/server/test/modules/me/users.controller.test.ts apps/web/src/features/users apps/web/test/features/users "apps/web/src/routes/_auth/tasks/index.tsx"
git commit -m "feat: add batch user summaries endpoint and global task list assignee avatars"
```

---

## 明确不做（YAGNI）

- ~~全局任务列表页头像~~：已并入 Task 9，经 `GET /users/batch` 独立获取负责人摘要，不 join 任务查询、不改 `TaskDto`。
- 「离开」（idle/黄点）状态、`visibilitychange` 上报：二期。
- presence 相关 i18n 文案：本功能无用户可见文案。
