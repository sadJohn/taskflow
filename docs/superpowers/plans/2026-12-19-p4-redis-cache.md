# P4 Redis 与缓存 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 完成 `PROJECT_SPEC.md` 中 P4.1–P4.4：引入 `ioredis` 建立 Redis 基础设施与统一缓存操作层，以 Cache-Aside 方式缓存任务列表与任务详情，并实现版本化 Key 失效、负缓存、TTL 抖动、击穿保护与 Redis 故障降级。

**Architecture:** `apps/server` 新增 `RedisModule`（全局，管理唯一的 `ioredis` 客户端与生命周期）与 `CacheModule`（提供 `CacheService` 基础操作与 `TaskCacheService` 任务缓存策略）。PostgreSQL 仍是唯一权威数据源，Redis 只是读加速层：缓存 key 携带 `userId` 与用户版本号 `taskflow:taskver:{userId}`，所有任务/项目成员写路径在数据库成功后对受影响用户执行 `INCR` 递增版本，使旧缓存立即失效并在 TTL 后自然淘汰；Redis 不可用或命令失败时所有缓存操作静默降级为直接回源数据库，不影响业务请求成功。本期不缓存项目 / 成员 / 权限查询，不引入前端改动。

**Tech Stack:** 现有后端栈（TypeScript strict、NestJS + NodeAdapter、Drizzle ORM + PostgreSQL、Zod 4、Vitest、Biome、pnpm Workspace）；本计划仅新增一个依赖 `ioredis`（`AGENTS.md` 白名单指定）。

**Spec:** `/Users/wangty/Workspace/taskflow/PROJECT_SPEC.md`（第 2.5、3、4、11 P4、14 P7.5、23、24 节）；工程规范见 `/Users/wangty/Workspace/taskflow/AGENTS.md`。

## Global Constraints

- 使用 `pnpm`，禁止 `npm` / `yarn`；**仅允许新增 `ioredis`**（`pnpm --filter @repo/server add ioredis`），禁止引入 `redis`、`lru-cache`、`redlock`、`@nestjs/cache-manager` 等重叠替代品。
- TypeScript `strict: true`、`noUncheckedIndexedAccess: true`，禁止 `any`；服务端运行时代码一律使用相对路径 + `.js` 后缀导入（运行时不解析 `@/`）；跨包仅通过 `@repo/shared`、`@repo/db`。
- 缓存层不新增对外 API、错误码或 messageKey；所有缓存失败仅用 Nest `Logger.warn` 记录并降级，**禁止**把缓存异常抛给 Controller / 业务 Service，也不得让写接口因缓存失效失败而返回 500。
- PostgreSQL 是唯一权威来源；缓存不得成为权限判断依据：缓存 key 必须包含可信的 `userId`，授权/可见性变化（移除成员、删除项目、任务跨项目迁移）必须让对应用户版本递增。
- Redis 连接配置来自既有 `env.REDIS_URL`（可选）；未配置时不发起连接、不创建客户端，所有缓存读取直接回源数据库。业务层禁止直接读 `process.env`，统一使用 `ConfigService`。
- 测试隔离：数据库集成测试继续使用以 `_test` 结尾的独立库（本计划新增 scope `taskcache` → `taskflow_taskcache_test`），禁止触碰开发库 `taskflow`；Redis 集成测试强制使用 13 / 14 号逻辑 DB（开发 `.env` 使用 DB 0），并按 key 前缀清理，测试结束关闭连接。
- 每个任务完成后执行 `pnpm exec biome check --write <files>`、`pnpm --filter @repo/server typecheck` 与对应测试；按任务一个 Conventional Commits 提交，但**不自行执行 `git commit`**，等待用户审核通过后再提交。
- 注释只解释复杂规则、边界条件或非显而易见的 "Why"（如版本化失效、Lua 比较删除、降级语义）。

## 关键设计决策（实现前必读）

1. **Redis 是可选增强依赖**：`env.REDIS_URL` 缺失时 `RedisModule` 提供 `{ client: null }`；配置后 `createRedisClient` 使用 `connectTimeout: 1000`、`maxRetriesPerRequest: 1`、`enableOfflineQueue: false`、`retryStrategy: (times) => Math.min(times * 200, 2000)`，并挂载 `error` 监听避免未处理错误事件导致进程崩溃。所有缓存操作仅在 `client.status === 'ready'` 时执行命令，否则视为不可用直接回源（不阻塞请求、不在离线队列堆积命令）；命令执行期间抛错同样被 `CacheService` 捕获并 warn 降级。应用关闭时 `onModuleDestroy` 调用 `closeRedisClient`：`ready` 时先 `quit()`，失败或非就绪状态直接 `disconnect()`。
2. **缓存范围只选任务列表与任务详情**：`TaskService.list` 与 `TaskService.get` 是最高频读取路径（前端列表筛选/分页/刷新、任务详情、评论与活动接口校验任务访问权限都会经过），P4.3 也明确要求重点处理用户任务列表的失效问题。不缓存项目、项目成员、角色查询与活动/评论列表：权限数据的缓存陈旧面更大，先按实际收益保持简单，后续有命中率数据再评估。`CommentService` 通过 `TaskService.get` 复用任务可见性缓存，不额外改代码。
3. **权威关系与版本化 Key**：PostgreSQL 为权威。任务缓存 key 结构：`taskflow:tasks:u:{userId}:v:{version}:detail:{taskId}` 与 `taskflow:tasks:u:{userId}:v:{version}:list:{hash}`（`hash` 为查询条件规范数组的 SHA-256 前 16 位十六进制）。版本号存 `taskflow:taskver:{userId}`（无 TTL），缺失视为 `0`，写路径用 `INCR` 原子递增。旧版本 key 不再被新请求读取，并在 TTL 到期后自然回收，**不使用 SCAN / 按模式删除**。
4. **受影响用户与失效时机**：
   - 任务创建：任务归属用户 + 任务所属项目的全部成员；任务更新：操作者 + 任务原归属用户 + 原项目与新项目的全部成员（覆盖跨项目迁移）；任务删除：操作者 + 原归属用户 + 原项目全部成员。
   - 项目添加成员：仅新成员（其任务列表/详情新增可见项目任务）；移除成员：被移除用户 + 项目剩余成员（其负责任务被清空需要刷新）；删除项目：删除前该项目全部成员（项目任务被级联删除）。
   - 失效在**数据库写操作成功后立即执行**（早于活动记录写入），这样即使活动记录写入失败，已修改的数据库状态也不会被旧缓存遮蔽；失效过程中任何异常（含成员列表查询失败、`INCR` 失败）只记录 warn，不让已成功的业务写请求失败。
5. **允许的陈旧程度**：正常路径下写后立刻通过版本递增失效，读请求总能看到新版本数据；只有当失效命令异常（例如部分网络故障导致 `INCR` 失败但 `GET` 仍可用）时，才存在上限为 TTL × 1.2 的陈旧窗口。TTL 是兜底而非主要一致性手段：任务列表 `30s`、任务详情 `60s`、任务详情负缓存 `5s`，统一叠加 ±20% 抖动（`applyTtlJitter`，结果至少为 1 秒）降低集中过期导致雪崩的风险。
6. **穿透 / 击穿 / 雪崩**：
   - 穿透：任务详情查询结果为 `null`（不存在或无权访问）时写入 JSON `null` 负缓存（5s ± 抖动）；`CacheService.getJson` 用 `{ found }` 区分「缓存未命中」与「缓存值就是 null」。任务创建、成员/项目权限变化都会递增受影响用户版本，使负缓存立即失效。
   - 击穿：`CacheService.getOrSetJson` 使用 `SET lock:{key} {token} NX PX {lockTtlMs}` 获取分布式锁后**二次检查缓存**再回源并写缓存；未获取锁的请求短暂轮询缓存（默认 50ms × 4 次），拿到即返回，仍 miss 则直接回源且**不写缓存**（避免在锁外产生重复回填）；Redis 非 `ready` 时立即回源不等待。锁释放用 Lua 脚本原子比较令牌后删除，避免误删他人锁。
   - 雪崩：TTL 抖动（±20%）+ 版本化 key 使不同用户的缓存不会在同一秒集中过期。
7. **授权与可见性不依赖缓存命中判定**：`TaskService.list` 带 `projectId` 时仍先执行 `projectService.assertMember` 实时校验；缓存存的是按用户过滤后的 DTO / 分页结果，缓存命中不会绕过用户维度 key。成员被移除时 `ProjectService.removeMember` 递增被移除用户版本，正常路径下其此前缓存的项目任务详情下一次请求即 404。
8. **测试策略**：`CacheService` 与 `TaskCacheService` 的失败降级、锁语义、缓存键与 TTL 用单元测试（注入假客户端 / 假 CacheService）覆盖；真实 Redis 的原子命令、Lua、过期、并发回源与跨用户版本失效用集成测试覆盖（`cache.test.ts` 使用 Redis DB 14，`task-cache.test.ts` 使用 DB 13 与 Postgres 库 `taskflow_taskcache_test`）。既有 `tasks.test.ts` / `projects.test.ts` 注入未启用 Redis 的 `CacheService` 保持不依赖 Redis 即可运行。

## Review Focus

- **Redis 不可达或连接中断不得阻塞/拖垮业务请求**：任务列表与详情读取仍成功，且失败快速降级、不无限等待或堆积离线命令；任务创建 / 更新 / 删除在缓存失效失败时仍返回成功而非 500（Task 1/2 单测、Task 4 单测与集成测试覆盖）。
- **缓存失效失败时陈旧必须有界**：正常路径写入即失效；仅在失效命令异常时陈旧上限为 TTL × 1.2（列表约 36s、详情约 72s），不得出现永久陈旧（Task 2 单测、Task 4 集成测试覆盖）。
- **权限/可见性变化后不得泄露旧缓存**：移除项目成员后被移除用户访问原项目任务必须立刻 404；添加成员后新成员立刻能看到项目任务；删除项目、任务跨项目迁移 / 移回个人时所有受影响用户（原项目与新项目成员）的列表与详情缓存都失效（Task 4 集成测试覆盖）。
- **并发慢读回填不得覆盖新数据**：读请求必须使用其开始读取时捕获的版本号写入缓存；写路径递增版本后，慢请求写入的旧版本 key 不可被后续请求命中（Task 4 集成测试覆盖）。
- **不同查询条件不得共用缓存键，null 值与未命中必须可区分**：`status` / `priority` / `projectId` / `q` / `page` / `pageSize` / `sortBy` / `sortOrder` 任一不同必须生成不同 key；负缓存（JSON `null`）命中时不得重新回源，未命中时必须回源（Task 2/3 单测与 Task 4 集成测试覆盖）。
- **损坏缓存值与锁安全**：Redis 中非法 JSON 不得导致接口 500（降级为 miss 并删除损坏 key）；`releaseLock` 必须只删除匹配自身令牌的锁，错误令牌释放必须返回 false 且保留锁（Task 2 单测与集成测试覆盖）。

---

## File Structure（新增 / 修改总览）

```text
apps/server/
├── package.json                              # 修改：新增 ioredis 依赖
├── src/
│   ├── app.module.ts                         # 修改：导入 RedisModule
│   └── modules/
│       ├── redis/
│       │   ├── redis.constants.ts            # 新增：REDIS_CONNECTION token 与 RedisConnection 类型
│       │   ├── redis.client.ts               # 新增：createRedisClient / closeRedisClient
│       │   └── redis.module.ts               # 新增：全局 Redis 模块与生命周期管理
│       ├── cache/
│       │   ├── cache.service.ts              # 新增：基础缓存操作、锁、getOrSetJson、降级
│       │   ├── task-cache.service.ts         # 新增：任务缓存 key / TTL 抖动 / 读写与失效
│       │   └── cache.module.ts               # 新增：导出 CacheService / TaskCacheService
│       ├── tasks/
│       │   ├── task.module.ts                # 修改：导入 CacheModule
│       │   └── task.service.ts               # 修改：读写缓存接入 + 写路径失效
│       └── projects/
│           ├── project.module.ts             # 修改：导入 CacheModule
│           ├── project-member.repository.ts  # 修改：新增 listUserIdsByProject
│           └── project.service.ts            # 修改：listMemberIds + 成员/项目变更失效
└── test/
    ├── modules/
    │   ├── redis/redis.client.test.ts        # 新增：客户端失败快速返回与关闭
    │   ├── cache/cache.service.test.ts       # 新增：基础操作、降级、getOrSetJson 单测
    │   ├── cache/task-cache.service.test.ts  # 新增：key / 抖动 / 读写与失效单测
    │   ├── tasks/task.service.test.ts        # 修改：构造参数 + 缓存与失效单测
    │   └── projects/project.service.test.ts  # 修改：构造参数 + 成员/项目失效单测
    └── integration/
        ├── helpers.ts                        # 修改：通用 scoped DB 辅助 + Redis 测试辅助
        ├── cache.test.ts                     # 新增：真实 Redis 基础操作集成测试（DB 14）
        ├── task-cache.test.ts                # 新增：真实 Redis + Postgres 缓存一致性集成测试（DB 13 / taskcache）
        ├── tasks.test.ts                     # 修改：注入禁用缓存的 TaskCacheService
        └── projects.test.ts                  # 修改：注入禁用缓存的 TaskCacheService
```

---

### Task 1: P4.1 Redis 基础设施（ioredis 客户端、模块生命周期、配置与失败降级）

**Files:**

- Modify: `apps/server/package.json`（新增 `ioredis`）
- Create: `apps/server/src/modules/redis/redis.constants.ts`
- Create: `apps/server/src/modules/redis/redis.client.ts`
- Create: `apps/server/src/modules/redis/redis.module.ts`
- Modify: `apps/server/src/app.module.ts`
- Create: `apps/server/test/modules/redis/redis.client.test.ts`

**Interfaces:**

- Consumes: `ConfigService`（全局 `ConfigModule`，`config.get('REDIS_URL')` 返回 `string | undefined`）、`env.ts` 既有 `REDIS_URL: z.string().url().optional()`
- Produces:
  - `REDIS_CONNECTION = Symbol('REDIS')`
  - `interface RedisConnection { readonly client: Redis | null }`（`Redis` 来自 `ioredis`）
  - `REDIS_CONNECT_TIMEOUT_MS = 1000`
  - `createRedisClient(url: string): Redis`
  - `closeRedisClient(client: Redis | null): Promise<void>`
  - `RedisModule`（`@Global()`，`exports: [REDIS_CONNECTION]`，实现 `onModuleDestroy`）

- [ ] **Step 1: 安装唯一新依赖 `ioredis`**

Run:

```bash
pnpm --filter @repo/server add ioredis
```

Expected: `apps/server/package.json` 的 `dependencies` 出现 `ioredis`（当前最新 5.x），`pnpm-lock.yaml` 更新；不安装其他依赖。

- [ ] **Step 2: 写 Redis 客户端失败测试**

创建 `apps/server/test/modules/redis/redis.client.test.ts`：

```ts
import type { Redis } from 'ioredis'
import { describe, expect, it, vi } from 'vitest'
import { closeRedisClient, createRedisClient } from '../../../src/modules/redis/redis.client.js'

describe('createRedisClient', () => {
  it('Redis 不可达时命令快速失败且不产生未处理的 error 事件', async () => {
    const client = createRedisClient('redis://127.0.0.1:1')
    const startedAt = Date.now()

    await expect(client.get('key')).rejects.toThrow()
    expect(Date.now() - startedAt).toBeLessThan(1000)

    await closeRedisClient(client)
    expect(client.status).toBe('end')
  })
})

describe('closeRedisClient', () => {
  it('未配置 Redis（null）时安全返回', async () => {
    await expect(closeRedisClient(null)).resolves.toBeUndefined()
  })

  it('已就绪时先 quit，quit 失败则降级 disconnect', async () => {
    const quit = vi.fn().mockRejectedValueOnce(new Error('quit failed'))
    const disconnect = vi.fn()
    const fake = { status: 'ready', quit, disconnect } as unknown as Redis

    await closeRedisClient(fake)

    expect(quit).toHaveBeenCalledOnce()
    expect(disconnect).toHaveBeenCalledOnce()
  })

  it('未就绪时直接 disconnect 而不调用 quit', async () => {
    const quit = vi.fn()
    const disconnect = vi.fn()
    const fake = { status: 'reconnecting', quit, disconnect } as unknown as Redis

    await closeRedisClient(fake)

    expect(quit).not.toHaveBeenCalled()
    expect(disconnect).toHaveBeenCalledOnce()
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/redis/redis.client.test.ts`

Expected: FAIL（`redis.client.ts` 模块不存在）。

- [ ] **Step 4: 实现 Redis 常量、客户端与全局模块**

`redis.constants.ts`：

```ts
import type { Redis } from 'ioredis'

export const REDIS_CONNECTION = Symbol('REDIS')

export interface RedisConnection {
  readonly client: Redis | null
}
```

`redis.client.ts`：导出 `REDIS_CONNECT_TIMEOUT_MS = 1000`、`createRedisClient(url: string): Redis`、`closeRedisClient(client: Redis | null): Promise<void>`。

- `createRedisClient` 用 `new Redis(url, { connectTimeout: REDIS_CONNECT_TIMEOUT_MS, maxRetriesPerRequest: 1, enableOfflineQueue: false, retryStrategy: (times) => Math.min(times * 200, 2000) })` 创建客户端；立即 `client.on('error', ...)` 记录 `Logger.warn`（避免未处理 error 事件），返回客户端。
- `closeRedisClient`：`null` 直接返回；`client.status === 'ready'` 时 `try { await client.quit(); return } catch { logger.warn(...); }`；其余情况（含 quit 失败）调用 `client.disconnect()`。

`redis.module.ts`：

```ts
@Global()
@Module({
  providers: [
    {
      provide: REDIS_CONNECTION,
      useFactory: (config: ConfigService): RedisConnection => {
        const url = config.get('REDIS_URL')
        return { client: url ? createRedisClient(url) : null }
      },
      inject: [ConfigService],
    },
  ],
  exports: [REDIS_CONNECTION],
})
export class RedisModule implements OnModuleDestroy {
  private readonly logger = new Logger(RedisModule.name)
  constructor(@Inject(REDIS_CONNECTION) private readonly connection: RedisConnection) {}

  async onModuleDestroy(): Promise<void> {
    await closeRedisClient(this.connection.client)
    this.logger.log('Redis 连接已关闭')
  }
}
```

> 注意：provider 返回包装对象 `{ client }` 而不是直接返回 `Redis | null`，避免 Nest 对 `null` provider 实例的处理差异；模块类本身实现 `onModuleDestroy`（与 `DatabaseModule` 风格一致）。

在 `apps/server/src/app.module.ts` 的 `imports` 中追加 `RedisModule`（确保放在 `ConfigModule` 之后/同数组即可，`ConfigService` 全局可用）。

- [ ] **Step 5: 运行测试与类型检查确认通过**

Run:

```bash
pnpm --filter @repo/server exec vitest run test/modules/redis/redis.client.test.ts
pnpm --filter @repo/server typecheck
```

Expected: 4 个测试全部 PASS；typecheck 0 error（测试中 Redis 不可达日志为 warn，不算失败）。

- [ ] **Step 6: 格式化并提交（等待用户确认后执行）**

```bash
pnpm exec biome check --write apps/server/src/modules/redis apps/server/src/app.module.ts apps/server/test/modules/redis apps/server/package.json
git add apps/server/package.json pnpm-lock.yaml apps/server/src/modules/redis apps/server/src/app.module.ts apps/server/test/modules/redis/redis.client.test.ts
git commit -m "feat: 搭建 Redis 基础设施"
```

---

### Task 2: P4.2 Redis 基础操作与 Cache-Aside 原语

**Files:**

- Modify: `apps/server/src/modules/redis/redis.service.ts`（新增 `getClient()` 暴露底层客户端）
- Create: `apps/server/src/modules/cache/cache.service.ts`
- Create: `apps/server/src/modules/cache/cache.module.ts`
- Create: `apps/server/test/modules/cache/cache.service.test.ts`
- Modify: `apps/server/test/integration/helpers.ts`（Redis 测试 URL / 前缀清理辅助）
- Create: `apps/server/test/integration/cache.test.ts`

**Interfaces:**

- Consumes: Task 1 的 `RedisService`（`enabled`、`isReady`、`getClient()`；Task 1 实际采用类封装方案，替代原计划的 `REDIS_CONNECTION` token 与 `RedisConnection` 包装）
- Produces:
  - `export type CacheReadResult<T> = { found: true; value: T | null } | { found: false }`
  - `export const RELEASE_LOCK_SCRIPT: string`（Lua 比较令牌后删除）
  - `export const CACHE_LOCK_TTL_MS = 3000`、`CACHE_LOCK_WAIT_INTERVAL_MS = 50`、`CACHE_LOCK_WAIT_ATTEMPTS = 4`
  - `class CacheService`：
    - `constructor(private readonly redisService: RedisService)`
    - `get enabled(): boolean`（`connection.client !== null`）
    - `getString(key: string): Promise<string | null>`
    - `getJson<T>(key: string): Promise<CacheReadResult<T>>`
    - `setJson(key: string, value: unknown, ttlSeconds: number): Promise<boolean>`
    - `del(key: string): Promise<boolean>`
    - `increment(key: string): Promise<number | null>`
    - `acquireLock(key: string, token: string, ttlMs: number): Promise<boolean>`
    - `releaseLock(key: string, token: string): Promise<boolean>`
    - `getOrSetJson<T>(key: string, ttlSeconds: number | ((value: T) => number), loader: () => Promise<T>, options?: { lockTtlMs?: number; waitIntervalMs?: number; waitAttempts?: number }): Promise<T>`
  - `CacheModule`：`imports: [RedisModule]`、`providers/exports: [CacheService]`（Task 3 再追加 `TaskCacheService`）
  - `helpers.ts` 新增：`loadTestRedisUrl(dbIndex: number): string`、`resolveScopedTestRedisUrl(rawUrl: string | undefined, dbIndex: number): string`、`clearRedisPrefix(client: Redis, prefix: string): Promise<void>`

- [ ] **Step 1: 扩展集成测试辅助并编写 CacheService 单元测试**

在 `apps/server/test/integration/helpers.ts` 追加（`existsSync` / `envPath` 已存在，复用）：

```ts
import type { Redis } from 'ioredis'

export function resolveScopedTestRedisUrl(rawUrl: string | undefined, dbIndex: number): string {
  if (!rawUrl) {
    throw new Error(
      '缺少 REDIS_URL，请先启动本地 Redis（docker compose -f docker-compose.dev.yml up -d redis）',
    )
  }
  if (!Number.isInteger(dbIndex) || dbIndex < 1 || dbIndex > 15) {
    throw new Error(`测试 Redis DB 必须为 1-15，收到 ${dbIndex}`)
  }
  const url = new URL(rawUrl)
  url.pathname = `/${dbIndex}`
  return url.toString()
}

export function loadTestRedisUrl(dbIndex: number): string {
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath)
  }
  return resolveScopedTestRedisUrl(process.env.REDIS_URL, dbIndex)
}

export async function clearRedisPrefix(client: Redis, prefix: string): Promise<void> {
  let cursor = '0'
  do {
    const [nextCursor, keys] = await client.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100)
    if (keys.length > 0) {
      await client.del(...keys)
    }
    cursor = nextCursor
  } while (cursor !== '0')
}
```

创建 `apps/server/test/modules/cache/cache.service.test.ts`，至少覆盖以下用例（使用 `vi.fn()` 构造 `status: 'ready'` 的假 `Redis`）：

1. `未配置 Redis 时所有操作降级且 getOrSetJson 直接回源`：`new CacheService({ enabled: false, getClient: () => null } as unknown as RedisService)` → `enabled === false`，`getJson` 返回 `{ found: false }`，`setJson` 返回 `false`，`del` 返回 `false`，`increment` 返回 `null`，`acquireLock` / `releaseLock` 返回 `false`，`getOrSetJson('k', 30, loader)` 返回 loader 结果且 loader 仅调用一次。
2. `客户端未就绪时不执行 Redis 命令并直接回源`：假客户端 `status: 'connecting'` → `getJson` 返回 `{ found: false }`，`setJson` false，`increment` null，`acquireLock` false；`getOrSetJson` 调用 loader 且 `get` / `set` / `eval` 均未被调用。
3. `Redis 命令抛错时降级不抛出`：假客户端 `status: 'ready'`，`get` / `set` / `del` / `incr` / `eval` 均 reject → 各方法返回对应失败值（`getJson` `{ found: false }`、`setJson` false、`del` false、`increment` null、`acquireLock` false、`releaseLock` false）；`getOrSetJson('k', 30, loader, { waitIntervalMs: 1, waitAttempts: 1 })` 返回 loader 结果。另外 `set` resolve `null`（`SET NX` 未拿到锁）时 `acquireLock` 返回 `false`，resolve `'OK'` 时返回 `true`。
4. `缓存值损坏时按未命中处理并删除损坏键`：`get` 返回 `'not-json'`，`del` mock → `await service.getJson('bad')` 等于 `{ found: false }`，且 `del` 以 `'bad'` 被调用。
5. `getOrSetJson 命中缓存与双重检查均不调用 loader`：
   - 首次 `get` 返回 `'{"a":1}'` → 返回 `{ a: 1 }`，loader 未调用，`set` / `eval` 未调用。
   - 首次 `get` 返回 `null`、`set`（NX）返回 `'OK'`、第二次 `get` 返回 `'{"a":2}'` → 返回 `{ a: 2 }`，loader 未调用，`eval` 被调用释放锁。
6. `getOrSetJson 未拿到锁时轮询缓存；拿到后不调用 loader`：首次 `get` 返回 `null`，`set`（NX）返回 `null`，下一次 `get` 返回 `'{"v":"shared"}'`；`getOrSetJson('k', 30, loader, { waitIntervalMs: 1, waitAttempts: 3 })` 返回 `{ v: 'shared' }` 且 loader 未调用。
7. `getOrSetJson loader 抛错时不写缓存并释放锁`：首次 `get` 返回 `null`，`set`（NX）返回 `'OK'`，loader reject `new Error('db down')` → `await expect(...).rejects.toThrow('db down')`，`set` 未被以缓存写入参数调用（仅 NX 锁写入），`eval` 被调用一次。

- [ ] **Step 2: 运行单元测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/cache/cache.service.test.ts`

Expected: FAIL（`cache.service.ts` 不存在）。

- [ ] **Step 3: 实现 `CacheService` 与 `CacheModule`**

`cache.service.ts` 要点：

```ts
export const RELEASE_LOCK_SCRIPT = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
end
return 0
`
```

- 私有 `get client(): Redis | null`：仅当 `connection.client?.status === 'ready'` 时返回 client，否则返回 `null`（对应「未配置/未就绪直接降级」）。
- 各方法在 `client === null` 时返回安全默认值，命令包裹在 `try / catch` 中，捕获后 `logger.warn(...)` 并返回默认值：
  - `getString`：`client.get(key)`，异常返回 `null`。
  - `getJson<T>`：raw 为 `null` 返回 `{ found: false }`；`JSON.parse` 成功返回 `{ found: true, value: parsed as T | null }`；解析抛错时 warn 并 `await this.del(key)`，返回 `{ found: false }`。
  - `setJson`：`const result = await client.set(key, JSON.stringify(value), 'EX', ttlSeconds); return result === 'OK'`。
  - `del`：`const deleted = await client.del(key); return deleted > 0`。
  - `increment`：`return await client.incr(key)`。
  - `acquireLock`：`const result = await client.set(key, token, 'PX', ttlMs, 'NX'); return result === 'OK'`。
  - `releaseLock`：`const result = await client.eval(RELEASE_LOCK_SCRIPT, 1, key, token); return Number(result) === 1`。
- `getOrSetJson` 流程（不缓存异常结果，锁在 `finally` 中释放）：
  1. 若 `!this.enabled` 返回 `loader()`。
  2. 读取缓存，`found` 则直接返回 `value as T`。
  3. `lockKey = \`lock:${key}\``、`token = uuidv7()`、`lockTtlMs = options?.lockTtlMs ?? CACHE_LOCK_TTL_MS`；`acquired = await this.acquireLock(lockKey, token, lockTtlMs)`。
  4. `acquired` 为 true：`try` 内再次 `getJson`（二次检查，命中直接返回）；否则 `value = await loader()`，计算 `ttl = typeof ttlSeconds === 'function' ? ttlSeconds(value) : ttlSeconds`，`await this.setJson(key, value, ttl)`，返回 `value`；`finally` 中 `await this.releaseLock(lockKey, token)`。
  5. `acquired` 为 false：若 `this.client === null` 直接 `return loader()`；否则按 `waitAttempts`（默认 4）循环：等待 `waitIntervalMs`（默认 50）后读缓存，命中即返回；循环结束仍未命中则 `return loader()`（不写缓存）。

`cache.module.ts`：`@Module({ imports: [RedisModule], providers: [CacheService], exports: [CacheService] }) export class CacheModule {}`（`RedisModule` 是全局模块，`AppModule` 已导入；这里显式 imports 保证 `CacheModule` 独立可组合）。

- [ ] **Step 4: 运行单元测试确认通过**

Run: `pnpm --filter @repo/server exec vitest run test/modules/cache/cache.service.test.ts`

Expected: PASS。

- [ ] **Step 5: 编写真实 Redis 基础操作集成测试**

创建 `apps/server/test/integration/cache.test.ts`（DB 14，前缀 `cache-test:`）：

```ts
import { Redis } from 'ioredis'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CacheService } from '../../src/modules/cache/cache.service.js'
import { closeRedisClient } from '../../src/modules/redis/redis.client.js'
import { clearRedisPrefix, loadTestRedisUrl } from './helpers.js'

const redis = new Redis(loadTestRedisUrl(14))
const cache = new CacheService({ client: redis })

afterAll(async () => {
  await clearRedisPrefix(redis, 'cache-test:')
  await redis.quit()
})

beforeAll(async () => {
  await redis.ping() // 确保连接 ready，CacheService 仅在 status === 'ready' 时执行命令
})

beforeEach(async () => {
  await clearRedisPrefix(redis, 'cache-test:')
})
```

用例与精确断言：

1. `字符串 / JSON 读写、null 值、TTL 与删除`：`setJson('cache-test:json', { a: 1 }, 30)` 为 `true`；`getJson('cache-test:json')` 等于 `{ found: true, value: { a: 1 } }`；`getString('cache-test:json')` 等于 `'{"a":1}'`；`await redis.ttl('cache-test:json')` 在 `1..30` 之间；`setJson('cache-test:null', null, 5)` 后 `getJson('cache-test:null')` 等于 `{ found: true, value: null }`；`del('cache-test:json')` 为 `true` 且再次 `getJson` 等于 `{ found: false }`。
2. `过期时间到期后自动失效`：`setJson('cache-test:expire', 'v', 1)`；`await new Promise((r) => setTimeout(r, 1100))`；`getJson('cache-test:expire')` 等于 `{ found: false }`。
3. `increment 原子递增并返回新值`：连续两次 `increment('cache-test:ver')` 分别返回 `1`、`2`，`getString('cache-test:ver')` 为 `'2'`。
4. `SET NX 锁独占与 Lua 仅释放持有者令牌`：`acquireLock('cache-test:lock', 'token-a', 5000)` 为 `true`；`acquireLock('cache-test:lock', 'token-b', 5000)` 为 `false`；`releaseLock('cache-test:lock', 'token-b')` 为 `false` 且 `getString('cache-test:lock')` 仍为 `'token-a'`；`releaseLock('cache-test:lock', 'token-a')` 为 `true`；随后 `acquireLock('cache-test:lock', 'token-b', 5000)` 为 `true`。
5. `getOrSetJson 并发回源只执行一次 loader（击穿保护）`：
   - 创建 deferred loader：`let releaseLoader!: (v: { v: string }) => void`、`const loaderStarted = new Promise<void>((r) => { started = r })`。
   - `const p1 = cache.getOrSetJson('cache-test:hot', 30, loader1)`，等待 `started` 确保 p1 已拿到锁并进入 loader。
   - 发起 `const p2 = cache.getOrSetJson('cache-test:hot', 30, loader2, { waitIntervalMs: 10, waitAttempts: 50 })`；随后 `releaseLoader({ v: 'loaded' })`。
   - `expect(await Promise.all([p1, p2])).toEqual([{ v: 'loaded' }, { v: 'loaded' }])`，且 `loader2` 未被调用。
6. `closeRedisClient 可关闭真实就绪连接`：单独 `const temp = new Redis(loadTestRedisUrl(14)); await temp.ping(); await closeRedisClient(temp); expect(temp.status).toBe('end')`。

- [ ] **Step 6: 运行集成测试与 checkpoint**

Run:

```bash
pnpm --filter @repo/server exec vitest run test/integration/cache.test.ts
pnpm --filter @repo/server exec vitest run test/modules/cache/cache.service.test.ts
pnpm --filter @repo/server typecheck
```

Expected: 全部 PASS（需本地 Redis 已运行；测试只操作 DB 14 且 key 带 `cache-test:` 前缀）。

- [ ] **Step 7: 格式化并提交（等待用户确认后执行）**

```bash
pnpm exec biome check --write apps/server/src/modules/cache apps/server/test/modules/cache apps/server/test/integration/helpers.ts apps/server/test/integration/cache.test.ts
git add apps/server/src/modules/cache apps/server/test/modules/cache apps/server/test/integration/helpers.ts apps/server/test/integration/cache.test.ts
git commit -m "feat: 实现 Redis 缓存基础操作与并发回源保护"
```

---

### Task 3: P4.3 任务读取缓存（Cache-Aside + 版本化 Key + TTL 抖动 + 负缓存）

**Files:**

- Create: `apps/server/src/modules/cache/task-cache.service.ts`
- Modify: `apps/server/src/modules/cache/cache.module.ts`（注册并导出 `TaskCacheService`）
- Modify: `apps/server/src/modules/tasks/task.module.ts`（导入 `CacheModule`）
- Modify: `apps/server/src/modules/tasks/task.service.ts`（构造参数新增 `TaskCacheService`，改造 `list` / `get`）
- Create: `apps/server/test/modules/cache/task-cache.service.test.ts`
- Modify: `apps/server/test/modules/tasks/task.service.test.ts`
- Modify: `apps/server/test/integration/tasks.test.ts`、`apps/server/test/integration/projects.test.ts`（构造 TaskService 时注入禁用缓存的 `TaskCacheService`）

**Interfaces:**

- Consumes: Task 2 的 `CacheService`（`enabled`、`getString`、`getOrSetJson`、`increment`）、`@repo/shared` 的 `TaskDto`、`Paginated`、`TaskListQuery`
- Produces:
  - 常量：`TASK_CACHE_PREFIX = 'taskflow'`、`TASK_CACHE_VERSION_KEY_PREFIX = 'taskflow:taskver'`、`TASK_LIST_CACHE_TTL_SECONDS = 30`、`TASK_DETAIL_CACHE_TTL_SECONDS = 60`、`TASK_DETAIL_NEGATIVE_TTL_SECONDS = 5`、`TASK_CACHE_TTL_JITTER_RATIO = 0.2`
  - 函数：
    - `applyTtlJitter(ttlSeconds: number, random?: () => number): number`
    - `taskCacheVersionKey(userId: string): string` → `taskflow:taskver:{userId}`
    - `taskDetailCacheKey(userId: string, version: number, taskId: string): string` → `taskflow:tasks:u:{userId}:v:{version}:detail:{taskId}`
    - `taskListCacheKey(userId: string, version: number, query: TaskListQuery): string` → `taskflow:tasks:u:{userId}:v:{version}:list:{hash16}`
  - `class TaskCacheService`：
    - `constructor(private readonly cache: CacheService)`
    - `getUserVersion(userId: string): Promise<number>`
    - `readDetail(userId: string, taskId: string, loader: () => Promise<TaskDto | null>): Promise<TaskDto | null>`
    - `readList(userId: string, query: TaskListQuery, loader: () => Promise<Paginated<TaskDto>>): Promise<Paginated<TaskDto>>`
    - `invalidateUsers(userIds: string[]): Promise<void>`
  - `TaskService` 新构造签名：

    ```ts
    constructor(
      private readonly repository: TaskRepository,
      private readonly projectService: ProjectService,
      private readonly activityRepository: ActivityRepository,
      private readonly taskCache: TaskCacheService,
    ) {}
    ```

- [ ] **Step 1: 编写 TaskCacheService 单元测试**

创建 `apps/server/test/modules/cache/task-cache.service.test.ts`，覆盖：

```ts
import { describe, expect, it, vi } from 'vitest'
import { CacheService } from '../../../src/modules/cache/cache.service.js'
import {
  applyTtlJitter,
  TASK_DETAIL_CACHE_TTL_SECONDS,
  TASK_DETAIL_NEGATIVE_TTL_SECONDS,
  TASK_LIST_CACHE_TTL_SECONDS,
  TaskCacheService,
  taskCacheVersionKey,
  taskDetailCacheKey,
  taskListCacheKey,
} from '../../../src/modules/cache/task-cache.service.js'

const baseQuery = {
  page: 1,
  pageSize: 20,
  sortBy: 'createdAt' as const,
  sortOrder: 'desc' as const,
}

describe('任务缓存 key 与 TTL 抖动', () => {
  it('版本键与详情键格式固定', () => {
    expect(taskCacheVersionKey('u1')).toBe('taskflow:taskver:u1')
    expect(taskDetailCacheKey('u1', 2, 't1')).toBe('taskflow:tasks:u:u1:v:2:detail:t1')
  })

  it('列表键区分所有查询条件且同条件稳定', () => {
    const key = taskListCacheKey('u1', 0, baseQuery)
    expect(key).toMatch(/^taskflow:tasks:u:u1:v:0:list:[0-9a-f]{16}$/)
    expect(taskListCacheKey('u1', 0, { ...baseQuery })).toBe(key)
    const variants = [
      { ...baseQuery, status: 'todo' as const },
      { ...baseQuery, priority: 'high' as const },
      { ...baseQuery, projectId: 'p1' },
      { ...baseQuery, q: '计划' },
      { ...baseQuery, page: 2 },
      { ...baseQuery, pageSize: 10 },
      { ...baseQuery, sortBy: 'dueAt' as const },
      { ...baseQuery, sortOrder: 'asc' as const },
    ]
    for (const variant of variants) {
      expect(taskListCacheKey('u1', 0, variant)).not.toBe(key)
    }
    expect(taskListCacheKey('u2', 0, baseQuery)).not.toBe(key)
    expect(taskListCacheKey('u1', 1, baseQuery)).not.toBe(key)
  })

  it('applyTtlJitter 按 ±20% 计算且下限为 1', () => {
    expect(applyTtlJitter(30, () => 0)).toBe(24)
    expect(applyTtlJitter(30, () => 0.5)).toBe(30)
    expect(applyTtlJitter(30, () => 1)).toBe(36)
    expect(applyTtlJitter(1, () => 0)).toBe(1)
  })
})

describe('TaskCacheService', () => {
  it('缓存禁用时 readDetail / readList 直接回源且不访问缓存', async () => {
    const service = new TaskCacheService(
      new CacheService({ enabled: false, getClient: () => null } as unknown as RedisService),
    )
    const loader = vi.fn().mockResolvedValue(null)
    await expect(service.readDetail('u1', 't1', loader)).resolves.toBeNull()
    const listLoader = vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 })
    await expect(service.readList('u1', baseQuery, listLoader)).resolves.toMatchObject({ total: 0 })
    expect(loader).toHaveBeenCalledOnce()
    expect(listLoader).toHaveBeenCalledOnce()
  })

  it('readDetail 使用用户版本构造 key，null 结果使用短负缓存 TTL', async () => {
    const getOrSetJson = vi.fn().mockImplementation(async (_key, _ttl, loader) => loader())
    const fakeCache = {
      enabled: true,
      getString: vi.fn().mockResolvedValue('2'),
      getOrSetJson,
    } as unknown as CacheService
    const service = new TaskCacheService(fakeCache)
    const loader = vi.fn().mockResolvedValue(null)

    await service.readDetail('u1', 't1', loader)

    expect(fakeCache.getString).toHaveBeenCalledWith('taskflow:taskver:u1')
    const [key, ttl, passedLoader] = getOrSetJson.mock.calls[0] as [
      string,
      (value: unknown) => number,
      () => Promise<unknown>,
    ]
    expect(key).toBe('taskflow:tasks:u:u1:v:2:detail:t1')
    expect(passedLoader).toBe(loader)
    expect(ttl(null)).toBeGreaterThanOrEqual(4)
    expect(ttl(null)).toBeLessThanOrEqual(6)
    expect(ttl({ id: 't1' })).toBeGreaterThanOrEqual(
      Math.round(TASK_DETAIL_CACHE_TTL_SECONDS * 0.8),
    )
    expect(ttl({ id: 't1' })).toBeLessThanOrEqual(Math.ceil(TASK_DETAIL_CACHE_TTL_SECONDS * 1.2))
  })

  it('readList 使用版本化 key 与列表 TTL', async () => {
    const getOrSetJson = vi.fn().mockImplementation(async (_key, ttl, loader) => {
      expect(typeof ttl).toBe('function')
      return loader()
    })
    const fakeCache = {
      enabled: true,
      getString: vi.fn().mockResolvedValue('0'),
      getOrSetJson,
    } as unknown as CacheService
    const service = new TaskCacheService(fakeCache)
    const loader = vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 })

    await service.readList('u1', baseQuery, loader)

    const [key, ttlFn] = getOrSetJson.mock.calls[0] as [string, () => number]
    expect(key).toBe(taskListCacheKey('u1', 0, baseQuery))
    expect(ttlFn()).toBeGreaterThanOrEqual(Math.round(TASK_LIST_CACHE_TTL_SECONDS * 0.8))
    expect(ttlFn()).toBeLessThanOrEqual(Math.ceil(TASK_LIST_CACHE_TTL_SECONDS * 1.2))
    expect(loader).toHaveBeenCalledOnce()
  })

  it('invalidateUsers 去重递增每个用户版本键；禁用时无操作', async () => {
    const increment = vi.fn().mockResolvedValue(1)
    const fakeCache = { enabled: true, increment } as unknown as CacheService
    await new TaskCacheService(fakeCache).invalidateUsers(['u1', 'u2', 'u1'])
    expect(increment.mock.calls.map(([key]) => key).sort()).toEqual([
      'taskflow:taskver:u1',
      'taskflow:taskver:u2',
    ])

    const disabledIncrement = vi.fn()
    const disabledCache = {
      enabled: false,
      increment: disabledIncrement,
    } as unknown as CacheService
    await new TaskCacheService(disabledCache).invalidateUsers(['u1'])
    expect(disabledIncrement).not.toHaveBeenCalled()
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/cache/task-cache.service.test.ts`

Expected: FAIL（`task-cache.service.ts` 不存在）。

- [ ] **Step 3: 实现 `TaskCacheService` 并注册到 `CacheModule`**

`task-cache.service.ts` 关键实现：

- `applyTtlJitter`：`const factor = 1 + (random() * 2 - 1) * TASK_CACHE_TTL_JITTER_RATIO; return Math.max(1, Math.round(ttlSeconds * factor))`。
- `taskListCacheKey`：使用 `node:crypto` 的 `createHash('sha256')`，对固定顺序数组 `[query.status ?? null, query.priority ?? null, query.projectId ?? null, query.q ?? null, query.page, query.pageSize, query.sortBy, query.sortOrder]` 做 `JSON.stringify` 后取十六进制摘要前 16 位。
- `getUserVersion`：`const raw = await this.cache.getString(taskCacheVersionKey(userId))`；`raw === null` 返回 `0`；`Number.parseInt(raw, 10)` 为非负安全整数则返回，否则返回 `0`。
- `readDetail`：

  ```ts
  async readDetail(
    userId: string,
    taskId: string,
    loader: () => Promise<TaskDto | null>,
  ): Promise<TaskDto | null> {
    if (!this.cache.enabled) return loader()
    const version = await this.getUserVersion(userId)
    return this.cache.getOrSetJson<TaskDto | null>(
      taskDetailCacheKey(userId, version, taskId),
      (value) =>
        applyTtlJitter(
          value === null ? TASK_DETAIL_NEGATIVE_TTL_SECONDS : TASK_DETAIL_CACHE_TTL_SECONDS,
        ),
      loader,
    )
  }
  ```
- `readList`：`if (!this.cache.enabled) return loader()`；`const version = await this.getUserVersion(userId)`；`return this.cache.getOrSetJson(taskListCacheKey(userId, version, query), () => applyTtlJitter(TASK_LIST_CACHE_TTL_SECONDS), loader)`。
- `invalidateUsers`：`if (!this.cache.enabled) return`；对 `[...new Set(userIds)]` 执行 `await Promise.all(unique.map((id) => this.cache.increment(taskCacheVersionKey(id))))`（`increment` 内部已吞掉错误返回 `null`，不会抛出）。

`cache.module.ts` 改为 `providers: [CacheService, TaskCacheService]`、`exports: [CacheService, TaskCacheService]`。

- [ ] **Step 4: 改造 `TaskService` 读路径并更新模块**

- `TaskModule` 的 `imports` 追加 `CacheModule`（`TaskCacheService` 由 `CacheModule` 导出，无需在 `TaskModule.providers` 重复声明）。
- `TaskService` 构造函数新增 `private readonly taskCache: TaskCacheService`。
- `list`：

  ```ts
  async list(userId: string, query: TaskListQuery): Promise<Paginated<TaskDto>> {
    if (query.projectId) {
      await this.projectService.assertMember(query.projectId, userId)
    }
    return this.taskCache.readList(userId, query, async () => {
      const { items, total } = await this.repository.listVisibleToUser(userId, query)
      return paginate(items.map(toTaskDto), total, query)
    })
  }
  ```
- `get`：

  ```ts
  async get(userId: string, id: string): Promise<TaskDto> {
    const dto = await this.taskCache.readDetail(userId, id, async () => {
      const row = await this.repository.findAccessibleById(id, userId)
      return row ? toTaskDto(row) : null
    })
    if (!dto) {
      throw this.taskNotFound()
    }
    return dto
  }
  ```
- 其余写方法暂不改动（失效在 Task 4 接入）。

- [ ] **Step 5: 更新既有测试构造参数并新增 TaskService 读缓存测试**

- `apps/server/test/modules/tasks/task.service.test.ts`：`vi.hoisted` 增加 `readDetailMock`、`readListMock`、`invalidateUsersMock`；构造 `taskCache` mock 并作为第 4 参传入 `TaskService`；在顶部/各 `beforeEach` 中恢复默认实现：

  ```ts
  readListMock.mockImplementation(async (_userId, _query, loader) => loader())
  readDetailMock.mockImplementation(async (_userId, _taskId, loader) => loader())
  invalidateUsersMock.mockResolvedValue(undefined)
  ```

  新增用例：
  - `get 命中缓存时直接返回缓存 DTO 且不访问仓储`：`readDetailMock.mockResolvedValueOnce(cachedDto)`；断言返回值等于 `cachedDto` 且 `findAccessibleByIdMock` 未被调用。
  - `get 缓存返回 null 时抛出 404`：`readDetailMock.mockResolvedValueOnce(null)`；断言 `rejects` 为 `BusinessException` 且 `status === HttpStatus.NOT_FOUND`、`errorCode === ErrorCode.NotFound`。
  - `list 的 loader 将仓储结果映射为分页 DTO`：已有测试通过默认 loader 实现继续有效；补充断言 `readListMock` 被调用且参数含 `userId` 与 `query`。
- `apps/server/test/integration/tasks.test.ts`、`apps/server/test/integration/projects.test.ts`：导入 `CacheService`、`TaskCacheService`，创建 `const disabledTaskCache = new TaskCacheService(new CacheService({ enabled: false, getClient: () => null } as unknown as RedisService))`，并在 `new TaskService(..., disabledTaskCache)` / （Task 4 后）`new ProjectService(..., disabledTaskCache)` 中传入。

- [ ] **Step 6: 运行测试与类型检查**

Run:

```bash
pnpm --filter @repo/server exec vitest run test/modules/cache/task-cache.service.test.ts
pnpm --filter @repo/server exec vitest run test/modules/tasks/task.service.test.ts
pnpm --filter @repo/server exec vitest run test/integration/tasks.test.ts test/integration/projects.test.ts
pnpm --filter @repo/server typecheck
```

Expected: 全部 PASS（集成测试仍只需 Postgres，不需要 Redis）。

- [ ] **Step 7: 格式化并提交（等待用户确认后执行）**

```bash
pnpm exec biome check --write apps/server/src/modules/cache apps/server/src/modules/tasks apps/server/test/modules/cache apps/server/test/modules/tasks apps/server/test/integration
git add apps/server/src/modules/cache apps/server/src/modules/tasks apps/server/test/modules/cache apps/server/test/modules/tasks apps/server/test/integration/tasks.test.ts apps/server/test/integration/projects.test.ts
git commit -m "feat: 实现任务列表与详情缓存读取"
```

---

### Task 4: P4.4 写路径缓存失效与跨模块一致性

**Files:**

- Modify: `apps/server/src/modules/tasks/task.service.ts`（写路径失效 + 失效降级）
- Modify: `apps/server/src/modules/projects/project-member.repository.ts`（新增 `listUserIdsByProject`）
- Modify: `apps/server/src/modules/projects/project.service.ts`（构造参数、`listMemberIds`、成员/项目变更失效）
- Modify: `apps/server/src/modules/projects/project.module.ts`（导入 `CacheModule`）
- Modify: `apps/server/test/modules/tasks/task.service.test.ts`
- Modify: `apps/server/test/modules/projects/project.service.test.ts`
- Modify: `apps/server/test/integration/projects.test.ts`、`apps/server/test/integration/tasks.test.ts`（ProjectService 构造参数补全）
- Modify: `apps/server/test/integration/helpers.ts`（导出通用 scoped 测试库辅助）
- Create: `apps/server/test/integration/task-cache.test.ts`

**Interfaces:**

- Consumes: Task 3 的 `TaskCacheService`；现有 `ProjectMemberRepository` / `ProjectService` / `TaskService` / `TaskRepository` / `ActivityRepository`
- Produces:
  - `ProjectMemberRepository.listUserIdsByProject(projectId: string): Promise<string[]>`
  - `ProjectService` 新构造签名：

    ```ts
    constructor(
      private readonly repository: ProjectRepository,
      private readonly memberRepository: ProjectMemberRepository,
      private readonly activityRepository: ActivityRepository,
      private readonly taskCache: TaskCacheService,
    ) {}
    ```
  - `ProjectService.listMemberIds(projectId: string): Promise<string[]>`
  - `TaskService` 私有方法 `invalidateTaskCaches(userIds: string[], projectIds?: Array<string | null>): Promise<void>`
  - `helpers.ts` 新增导出：`loadScopedTestDatabaseUrl(scope: string): string`、`dropScopedTestDatabase(connectionString: string): Promise<void>`、`recreateScopedTestDatabase(connectionString: string): Promise<void>`

- [ ] **Step 1: 编写失效行为单元测试（失败）**

`apps/server/test/modules/tasks/task.service.test.ts` 新增（构造 `projectService` mock 时增加 `listMemberIdsMock`）：

- `create 为项目任务时递增操作者与全部项目成员版本`：`projectService.assertMember` 通过、`isMember` 通过；`listMemberIdsMock.mockResolvedValue(['u1', 'u2'])`；调用 `service.create('u1', { title: 'x', projectId: 'p1', assigneeId: 'u2', status: 'todo', priority: 'medium' })`；断言 `invalidateUsersMock` 被调用且参数（去重排序后）为 `['u1', 'u2']`。
- `create 个人任务只递增操作者版本`：`projectId` 为空 → `invalidateUsersMock` 调用参数为 `['u1']`。
- `update 跨项目迁移时失效原项目与新项目全部成员`：`findAccessibleByIdMock` 返回 `projectId: 'p1'`、`userId: 'u1'` 的当前行；`updateAccessibleMock` 返回 `projectId: 'p2'` 的新行；`listMemberIdsMock` 对 `'p1'` 返回 `['u1', 'u2']`、对 `'p2'` 返回 `['u1', 'u3']`；调用 `service.update('u1', 't1', { projectId: 'p2' })`；断言 `invalidateUsersMock` 调用参数集合为 `['u1', 'u2', 'u3']`。
- `remove 失效原项目全部成员`：`findAccessibleByIdMock` 返回项目任务、`deleteAccessibleMock` 返回 `true`、`listMemberIdsMock` 返回 `['u1', 'u2']`；断言 `invalidateUsersMock` 参数含 `['u1', 'u2']`。
- `缓存失效抛错不影响写操作成功`：`invalidateUsersMock.mockRejectedValueOnce(new Error('redis down'))`；断言 `service.create(...)` 仍 resolves 为 DTO（`update` / `remove` 同理至少覆盖一个）。

`apps/server/test/modules/projects/project.service.test.ts` 修改构造并新增（`memberRepository` mock 增加 `listUserIdsByProjectMock`）：

- `addMember 成功后递增新成员版本`：`invalidateUsersMock` 调用参数为 `['u2']`（或查询到的 target.id）。
- `removeMember 成功后递增被移除用户与剩余成员版本`：`listUserIdsByProjectMock.mockResolvedValue(['u1'])`，`removeMemberMock.mockResolvedValue(true)` → `invalidateUsersMock` 参数集合为 `['u1', 'u2']`。
- `removeMember 失败（非成员）时不失效缓存`：`removeMemberMock.mockResolvedValue(false)` → 抛 404 且 `invalidateUsersMock` 未调用。
- `remove 删除项目成功后失效删除前全部成员`：`findVisibleByIdMock` 返回 owner 项目、`listUserIdsByProjectMock.mockResolvedValue(['u1', 'u2'])`、`deleteByIdMock.mockResolvedValue(true)` → `listUserIdsByProjectMock` 先于 `deleteByIdMock` 调用，`invalidateUsersMock` 参数集合为 `['u1', 'u2']`。
- `listMemberIds 委托仓储返回成员用户 ID 列表`。
- `失效抛错不影响 addMember / removeMember 成功`：`invalidateUsersMock.mockRejectedValueOnce(new Error('redis down'))` 时操作仍 resolve。
- 既有 `ProjectService` 其他测试统一传入 mock `taskCache`，并重置所有 mock。

- [ ] **Step 2: 运行单元测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/tasks/task.service.test.ts test/modules/projects/project.service.test.ts`

Expected: FAIL（新测试引用的方法与构造参数尚未实现）。

- [ ] **Step 3: 实现写路径失效**

`project-member.repository.ts` 新增：

```ts
async listUserIdsByProject(projectId: string): Promise<string[]> {
  const rows = await this.db
    .select({ userId: schema.projectMember.userId })
    .from(schema.projectMember)
    .where(eq(schema.projectMember.projectId, projectId))
  return rows.map((row) => row.userId)
}
```

`project.service.ts`：

- 构造函数新增 `private readonly taskCache: TaskCacheService`，新增私有 `private readonly logger = new Logger(ProjectService.name)`。
- 新增 `async listMemberIds(projectId: string): Promise<string[]> { return this.memberRepository.listUserIdsByProject(projectId) }`。
- 新增私有 `invalidateTaskCaches(userIds: string[]): Promise<void>`：`try { await this.taskCache.invalidateUsers(userIds) } catch (error) { this.logger.warn(\`任务缓存失效失败: \${error instanceof Error ? error.message : String(error)}\`) }`。
- `addMember`：`memberRepository.addMember` 返回非空插入行后，立即 `await this.invalidateTaskCaches([target.id])`。
- `removeMember`：`removeMember` 返回 `true` 后：

  ```ts
  try {
    const remaining = await this.memberRepository.listUserIdsByProject(projectId)
    await this.taskCache.invalidateUsers([targetUserId, ...remaining])
  } catch (error) {
    this.logger.warn(`任务缓存失效失败: ${error instanceof Error ? error.message : String(error)}`)
  }
  ```
- `remove`：先执行 `await this.requireOwner(id, userId)`（已有校验逻辑，不接收返回值）；在调用 `deleteById` 前执行 `const memberIds = await this.memberRepository.listUserIdsByProject(id)`（成员查询失败直接抛出，项目尚未删除）；`deleteById` 返回 `true` 后 `await this.invalidateTaskCaches(memberIds)`。
- `update` 不涉及任务缓存字段（TaskDto 不含项目名称），不失效。

`project.module.ts`：`imports` 增加 `CacheModule`。

`task.service.ts`：

- 新增 `private readonly logger = new Logger(TaskService.name)`（`Logger` 从 `@nestjs/common` 导入）。
- 新增私有方法：

```ts
private async invalidateTaskCaches(
  userIds: string[],
  projectIds: Array<string | null> = [],
): Promise<void> {
  try {
    const affected = new Set(userIds)
    const uniqueProjectIds = new Set(projectIds.filter((id): id is string => id !== null))
    for (const projectId of uniqueProjectIds) {
      for (const memberId of await this.projectService.listMemberIds(projectId)) {
        affected.add(memberId)
      }
    }
    await this.taskCache.invalidateUsers([...affected])
  } catch (error) {
    this.logger.warn(
      `任务缓存失效失败: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}
```

- `create`：在 `this.repository.create(...)` 成功之后、`activityRepository.create` 之前调用 `await this.invalidateTaskCaches([userId], [row.projectId])`。
- `update`：在 `this.repository.updateAccessible(...)` 返回 `row` 后、活动记录写入前调用 `await this.invalidateTaskCaches([userId, current.userId], [current.projectId, row.projectId])`。
- `remove`：在 `this.repository.deleteAccessible(...)` 返回 `true` 后、活动记录写入前调用 `await this.invalidateTaskCaches([userId, current.userId], [current.projectId])`。

- [ ] **Step 4: 运行单元测试确认通过**

Run:

```bash
pnpm --filter @repo/server exec vitest run test/modules/tasks/task.service.test.ts test/modules/projects/project.service.test.ts
pnpm --filter @repo/server typecheck
```

Expected: PASS；`TaskModule` / `ProjectModule` / `AppModule` 依赖注入无循环（`CacheModule` 不依赖 Task / Project）。

- [ ] **Step 5: 补充集成测试辅助并编写真实 Redis 一致性集成测试**

`apps/server/test/integration/helpers.ts`：把私有 `loadTestDatabaseUrl` / `dropTestDatabase` / `recreateTestDatabase` 导出为 `loadScopedTestDatabaseUrl(scope)` / `dropScopedTestDatabase(connectionString)` / `recreateScopedTestDatabase(connectionString)`（现有 `loadTasksTestDatabaseUrl` 等包装保持行为不变）；新增 `taskcache` scope 使用的通用导出。更新既有两个集成测试构造：

```ts
const disabledTaskCache = new TaskCacheService(
  new CacheService({ enabled: false, getClient: () => null } as unknown as RedisService),
)
// projects.test.ts: new ProjectService(..., disabledTaskCache) 与 new TaskService(..., disabledTaskCache)
// tasks.test.ts: new ProjectService(..., disabledTaskCache) 与 new TaskService(..., disabledTaskCache)
```

创建 `apps/server/test/integration/task-cache.test.ts`：

- 连接：Postgres 用 `loadScopedTestDatabaseUrl('taskcache')`（`beforeAll` recreate + migrate，`beforeEach` TRUNCATE 六张表并插入 `u1` / `u2` / `u3`，`afterAll` 关闭 pool 并 drop 库）；Redis 用 `new Redis(loadTestRedisUrl(13))`，`beforeAll` 中 `await redis.ping()` 并 `clearRedisPrefix(redis, 'taskflow:')`，`beforeEach` 清 `taskflow:` 前缀，`afterAll` 清理并 `await closeRedisClient(redis)`。
- 组装真实依赖：`const cache = new CacheService({ client: redis })`、`const taskCache = new TaskCacheService(cache)`、真实 `ActivityRepository` / `ProjectRepository` / `ProjectMemberRepository` / `ProjectService(..., taskCache)` / `TaskRepository` / `TaskService(..., taskCache)`。
- 用例与断言：

1. **`list 与 detail 命中缓存，写路径更新后立即失效`**：
   - `const task = await taskService.create('u1', createTaskSchema.parse({ title: '原始标题' }))`
   - `const first = await taskService.get('u1', task.id)`；直接 SQL 更新 `task.title = '直改标题'`（绕过 Service）；`const cached = await taskService.get('u1', task.id)` → `expect(cached.title).toBe('原始标题')`（证明命中缓存，未读 DB 新值）。
   - `const listBefore = await taskService.list('u1', taskListQuerySchema.parse({}))`；直接 SQL 再插入一条 `userId: 'u1'` 的任务；再次 `list` 的 `total` 仍为 `1`（列表命中缓存）。
   - `await taskService.update('u1', task.id, { priority: 'high' })`（触发版本递增）；`const fresh = await taskService.get('u1', task.id)` → 断言 `title === '直改标题'` 且 `priority === 'high'`；`const listAfter = await taskService.list('u1', taskListQuerySchema.parse({}))` → `total === 2`。
2. **`项目成员共享失效：任一成员更新后其他成员读到新数据`**：
   - `u1` 创建项目 `p1`，添加 `u2`；`u1` 在 `p1` 创建任务 `t1`；`u2` 调用 `get` 与 `list` 命中缓存。
   - `u1` 更新 `t1` 的 `title` 为 `'成员更新标题'`；`u2` 的 `get` 返回新标题、`list` 中该项标题也为新标题。
3. **`移除成员 / 删除项目后被影响用户缓存立即失效`**：
   - `u1` 创建 `p1` 并添加 `u2`；`u1` 创建项目任务 `t1`（`assigneeId: 'u2'`）；`u2` 调用 `get('u2', t1.id)` 与 `list` 命中原项目任务缓存。
   - `projectService.removeMember('u1', p1.id, 'u2')` 后：`await expect(taskService.get('u2', t1.id)).rejects.toMatchObject({ status: HttpStatus.NOT_FOUND })`；`const u2List = await taskService.list('u2', taskListQuerySchema.parse({}))` 不含 `t1`；`u1` 的 `get` 中 `assigneeId` 为 `null`（负责人清空后的新数据）。
   - `u1` 先调用 `get` 缓存 `t1`；`projectService.remove('u1', p1.id)` 后：`u1` 的 `get` 404、`list` 为空。
4. **`任务跨项目迁移时两边项目成员缓存均失效`**：
   - `u1` 创建 `p1`（成员 `u1`、`u2`）与 `p2`（成员 `u1`、`u3`），在 `p1` 创建任务 `t1`。
   - `u2` 调用 `get` 缓存 `t1`；`u3` 调用 `list` 缓存空列表；`u1` 调用 `update('u1', t1.id, { projectId: p2.id })`。
   - `u2` 的 `get` 抛 404；`u3` 的 `list` 立即包含 `t1`。
5. **`不存在或不可见任务写入短 TTL 负缓存，版本变化后立即失效`**：
   - `u3`（非 `p1` 成员）调用 `get('u3', t1.id)` 抛出 404；断言 `await redis.get(taskDetailCacheKey('u3', 0, t1.id))` 等于 `'null'`，`await redis.pttl(taskDetailCacheKey('u3', 0, t1.id))` 大于 `0` 且不超过 `6000`。
   - `u1` 调用 `projectService.addMember('u1', p1.id, { email: 'u3@example.com' })` 后，`u3` 的 `get` 直接返回任务（新版本 `taskflow:taskver:u3` 为 1，不再命中旧负缓存）。
   - 对不存在的 `'missing-id'` 重复调用 `get('u1', 'missing-id')` 均抛 404，且负缓存键存在。
6. **`并发慢读回填不覆盖新版本缓存`**（直接用 `TaskCacheService` 与真实 Redis）：
   - 准备 `staleDto` 与 `freshDto`（合法 `TaskDto`）；创建 deferred loader 并用 `started` promise 确认 `readDetail('u1', 't1', loaderSlow)` 已获取版本并进入 loader。
   - 调用 `await taskCache.invalidateUsers(['u1'])`（版本 0 → 1）；随后 resolve loader 为 `staleDto`，等待第一次读取结束。
   - 调用 `const result = await taskCache.readDetail('u1', 't1', async () => freshDto)` → 断言 `result` 等于 `freshDto` 且 fresh loader 被调用一次（新版本 key 不命中旧回填）。
   - 可选补充：`await redis.get(taskDetailCacheKey('u1', 0, 't1'))` 包含 `staleDto.title`，证明旧回填写在旧版本 key 下。
7. **`缓存禁用时读写路径仍完整工作`**：用 `new TaskCacheService(new CacheService({ enabled: false, getClient: () => null } as unknown as RedisService))` 组装一组 `TaskService`（共享同一数据库与 `ProjectService`），`create` / `get` / `list` / `update` / `remove` 均成功且无异常（验证 Redis 不可用降级路径）。

- [ ] **Step 6: 运行集成测试与既有测试**

Run:

```bash
pnpm --filter @repo/server exec vitest run test/integration/task-cache.test.ts
pnpm --filter @repo/server exec vitest run test/integration/tasks.test.ts test/integration/projects.test.ts
pnpm --filter @repo/server exec vitest run test/modules
pnpm --filter @repo/server typecheck
```

Expected: 全部 PASS（需本地 Postgres 与 Redis 运行；`task-cache.test.ts` 仅操作 DB 13 与 `taskflow_taskcache_test`）。

- [ ] **Step 7: 格式化并提交（等待用户确认后执行）**

```bash
pnpm exec biome check --write apps/server/src/modules apps/server/test/modules apps/server/test/integration
git add apps/server/src/modules apps/server/test/modules apps/server/test/integration
git commit -m "feat: 实现写路径任务缓存失效与跨模块一致性"
```

---

### Task 5: P4 整体验收与路线图同步

**Files:**

- Modify: `PROJECT_SPEC.md`（第 2.5、4、11 P4、14 P7.5、23、24 节及头部）

**Interfaces:**

- Consumes: Task 1–4 全部代码与测试
- Produces: 全仓质量门禁通过；`PROJECT_SPEC.md` 中 P4.1–P4.4 全部勾选并补充实现说明；下一阶段切换为 P5

- [ ] **Step 1: 运行全量质量门禁**

Run:

```bash
pnpm exec biome check --write .
pnpm lint
pnpm typecheck
pnpm build
pnpm test
```

Expected: Biome 0 error；全仓 typecheck / build 通过；`@repo/shared`、`@repo/db`、`@repo/server`（含新增 Redis 集成测试；需本地 `taskflow-postgres` 与 `taskflow-redis` 容器运行）、`@repo/web` 测试全部 PASS；不触碰开发库 `taskflow` 与开发 Redis DB 0。

- [ ] **Step 2: 端到端冒烟（确认 Redis 不可用时系统行为）**

1. 启动 `pnpm --filter @repo/server dev`，使用临时账号 `p4-smoke-*@example.com` 登录（复用本地 web 或 Better Auth 接口获取 Cookie），创建一条任务并连续两次 `GET /api/tasks` 与 `GET /api/tasks/:id`。
2. 执行 `docker exec taskflow-redis redis-cli --scan --pattern 'taskflow:*'`（容器内无 redis-cli 时可用 `docker exec taskflow-redis redis-cli` 或宿主可用工具），确认出现 `taskflow:taskver:*` 与任务列表 / 详情缓存 key。
3. 执行 `docker stop taskflow-redis`，再执行 `GET /api/tasks`、`GET /api/tasks/:id`、`POST /api/tasks`、`PATCH /api/tasks/:id`：全部应正常返回 200/201（缓存降级回源，服务端日志仅出现缓存 warn，无 500、无请求挂起）。
4. 执行 `docker start taskflow-redis` 等待 healthy，再次 `GET /api/tasks` 正常；清理临时用户与测试数据，停止 dev 进程。

- [ ] **Step 3: 同步 `PROJECT_SPEC.md` 进度与勾选**

按文件当前内容更新：

1. 头部当前阶段改为：`> 当前阶段：P4 Redis 与缓存已完成 → 下一阶段 P5 — 异步任务与消息处理。`，更新「最后更新」日期。
2. 第 2.5 节：勾选 `Redis`、`ioredis`、`缓存策略`；保留 `BullMQ`、`后台 Worker`、`失败任务处理` 未勾选（P5）。
3. 第 4 节阶段表：P4 状态改为 `已完成`；执行顺序说明更新为 P4 已完成、下一步 P5；P7 行继续标记贯穿。
4. 第 11 节 P4：P4.1–P4.4 所有子项改为 `[x]`，并补充实际落地说明：`REDIS_URL` 可选、`createRedisClient` 失败快速返回与重连退避、`CacheService`/`TaskCacheService`、仅缓存任务列表与详情、key 格式与版本号 `INCR` 失效、TTL 30s/60s/负缓存 5s 与 ±20% 抖动、`SET NX` + Lua 释放锁、写路径受影响用户清单与降级语义、允许陈旧上限；说明「未缓存项目/成员/权限查询」「不使用 SCAN 删除」的原因。
5. 第 14 节 P7.5：将「测试 Redis 连接失败」勾选 `[x]`，注明由 `redis.client.test.ts` / `cache.service.test.ts` / `task-cache.test.ts` 覆盖。
6. 第 23 节：`已完成` 追加 P4 条目（Redis 基础设施、基础缓存操作、任务列表与详情缓存、版本化失效与降级）；当前阶段改为 `## 当前阶段：P4 已完成，准备进入 P5`；「接下来的执行顺序」改为从 P5 开始（P5 → P6 → P9 → P10，P7 贯穿）。
7. 第 24 节：第五步改为 `第五步：引入 Redis 和后台任务（P4 已完成，P5 下一步）。`

- [ ] **Step 4: 格式化文档并最终检查**

Run:

```bash
pnpm exec biome check --write PROJECT_SPEC.md docs/superpowers/plans/2026-12-19-p4-redis-cache.md
pnpm lint
```

Expected: 格式化成功，`pnpm lint` 0 error；`grep -n "P4.*待开始\|P4.1.*\[ \]" PROJECT_SPEC.md` 无残留未完成状态。

- [ ] **Step 5: 提交（等待用户确认后再执行）**

```bash
git add PROJECT_SPEC.md docs/superpowers/plans/2026-12-19-p4-redis-cache.md
git commit -m "docs: 完成 P4 Redis 与缓存并同步开发进度"
```

---

## 执行顺序与依赖关系

1. Task 1 → Task 2 → Task 3 → Task 4 严格顺序执行：Task 2 依赖 `RedisService` 与客户端封装；Task 3 依赖 `CacheService` 的 `getOrSetJson` / `getString` 与已注册的 `CacheModule`；Task 4 依赖 `TaskCacheService` 与 Task 3 的 `TaskService` 构造签名。
2. Task 5 在 Task 1–4 全部通过后执行；每个任务完成后先等待用户审核再提交，不批量合并提交。
3. 若实现中发现签名或 TTL / 失效用户清单需要调整，先同步修改本计划对应任务与 Interfaces，再继续实现，确保前后任务类型与行为一致。
