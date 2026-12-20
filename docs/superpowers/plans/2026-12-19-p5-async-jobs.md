# P5 异步任务与消息处理 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 完成 `PROJECT_SPEC.md` 中 P5.1–P5.4：引入 `bullmq` + `@nestjs/bullmq` 建立独立于缓存客户端的队列基础设施，落地「异步通知（任务分配 / 评论）」「到期任务扫描提醒」「每日任务摘要」三类后台任务，并覆盖重试退避、不可重试错误、任务超时、Worker 中断重复执行、定时任务防重复与多实例安全。

**Architecture:** 采用「全局核心配置 + 业务模块内聚」：`modules/jobs` 只保留与业务无关的 BullMQ 全局根连接配置（`BullModule.forRoot`）、`parseBullConnection` / `parseBullProducerConnection`、`withJobTimeout` 与通用默认作业配置，不包含任何具体队列名、生产者或处理器；各业务模块内聚自己的队列定义、生产者、Worker 处理器与调度器——`modules/notifications` 负责通知表持久化 + 幂等写入 + 通知队列（生产者、`NotificationProcessor`、任务状态相关性查询），`modules/schedules` 负责定时扫描 / 每日摘要服务、`ScheduleProcessor`、`JobSchedulerService` 与日程队列注册。`AppModule` 作为组合根分别注册 `JobsModule.register()`、`NotificationQueueModule.register()`、`ScheduleQueueModule.register()`。`REDIS_URL` 仍为可选配置：未配置时 `JobsModule` 不注册 BullMQ 根配置，通知队列模块仅提供空操作的通知入队器，日程模块不注册队列与调度器，业务请求完全不受影响；配置后 Worker 使用由 `REDIS_URL` 解析出的阻塞连接参数（`maxRetriesPerRequest: null`），业务入队与调度器注册使用独立的快速失败生产者连接，不复用 P4 的缓存客户端。通知投递采用 at-least-once：队列负责重试与调度，通知表通过 `(user_id, dedupe_key)` 唯一约束保证业务效果幂等；任务分配与评论事件在数据库写入成功后尽力入队（Redis 不可用时生产者连接快速失败，入队失败只告警不阻断主流程，Outbox 留待 P6.5 评估）。本期只做后端链路与测试，不新增通知查询 API 与前端展示。

**Tech Stack:** 现有后端栈（TypeScript strict、NestJS 12 + NodeAdapter、Drizzle ORM + PostgreSQL、Zod 4、Vitest、Biome、pnpm Workspace）；本计划新增依赖 `bullmq` 与 `@nestjs/bullmq`（`AGENTS.md` 白名单指定）。

**Spec:** `/Users/wangty/Workspace/taskflow/PROJECT_SPEC.md`（第 2.5、3、4、12 P5、14 P7.5、18.7、23、24 节）；工程规范见 `/Users/wangty/Workspace/taskflow/AGENTS.md`。

## Global Constraints

- 使用 `pnpm`，禁止 `npm` / `yarn`；**仅允许新增 `bullmq` 与 `@nestjs/bullmq`**（`pnpm --filter @repo/server add bullmq @nestjs/bullmq`），禁止引入 `agenda`、`pg-boss`、`nestjs/bull`（旧版）、`cron` 等重叠替代品。
- TypeScript `strict: true`、`noUncheckedIndexedAccess: true`，禁止 `any`；服务端运行时代码一律使用相对路径 + `.js` 后缀导入；跨包仅通过 `@repo/shared`、`@repo/db`。
- BullMQ 连接必须**独立于** P4 缓存客户端（`RedisService`）：缓存客户端是快速失败配置（`enableOfflineQueue: false`、`maxRetriesPerRequest: 1`），BullMQ Worker 需要阻塞命令，`parseBullConnection` 固定 `maxRetriesPerRequest: null`，由 `BullModule` 内部为 Worker 创建独立 ioredis 连接，禁止把 `RedisService.getClient()` 传给 BullMQ；业务请求触发的入队与调度器注册使用独立的生产者快速失败配置 `parseBullProducerConnection`（`enableOfflineQueue: false`、`maxRetriesPerRequest: 1`、`connectTimeout: 1000`），避免 Redis 不可用时 `queue.add` 挂起业务请求。
- `REDIS_URL` 未配置时不得崩溃或阻塞业务：`JobsModule.register()` 不注册 `BullModule.forRoot`；`NotificationQueueModule.register()`（通知业务模块）只提供 `NOTIFICATION_ENQUEUER` 的空操作实现（`enqueue` 返回 `false`）；`ScheduleQueueModule.register()` 不注册队列、Worker 与调度器；配置了 Redis 但入队失败时由 `NotificationQueueService` 捕获并记录 warn，返回 `false`，绝不向业务 Service 抛错或挂起请求。
- 模块边界：`modules/jobs` 为全局队列核心配置，**禁止**引用任何业务模块、队列名、生产者或处理器；每个业务模块内聚自己的队列常量、负载 schema、入队器、生产者、处理器与模块注册逻辑（通知归 `modules/notifications`，定时任务归 `modules/schedules`）。新增队列只在对应业务模块与 `AppModule` 增加注册，不改动 `jobs` 核心配置。
- `BullModule.forRoot` / `registerQueue` 在模块声明期使用已通过 zod 校验的 `env.REDIS_URL` 做条件注册；业务与 Worker 内部禁止直接读 `process.env`。
- 测试隔离：PostgreSQL 集成测试使用以 `_test` 结尾的独立 scope（`notifications` → `taskflow_notifications_test`，`schedule` → `taskflow_schedule_test`），禁止触碰开发库 `taskflow`；Redis 集成测试使用专用逻辑 DB：`jobs.test.ts` → DB 12、`notifications.test.ts` → DB 11、`scheduled-jobs.test.ts` → DB 10，按 `bull:` 前缀清理，测试结束关闭 Queue / Worker / Redis。开发 `.env` 使用 DB 0。
- 通知表迁移走 Drizzle Kit 流程：修改 `packages/db/src/schema` → `pnpm --filter @repo/db db:generate` → 检查 SQL → `pnpm --filter @repo/db db:migrate` → 同步更新 `packages/db/test/database.test.ts` 与 `migration-status.test.ts` 中硬编码的迁移名与表清单。
- 每个任务完成后执行 `pnpm exec biome check --write <files>`、`pnpm --filter @repo/server typecheck` 与对应测试；按任务一个 Conventional Commits 提交，但**不自行执行 `git commit`**，等待用户审核通过后再提交。
- 注释只解释复杂规则、边界条件或非显而易见的 "Why"（如独立连接参数差异、at-least-once 幂等、扫描补偿窗口、调度器幂等 id）。

## 关键设计决策（实现前必读）

1. **连接独立与 Redis 可选**：`parseBullConnection(url)` 把 `redis://` / `rediss://` 解析为 `{ host, port, username, password, db, tls?, maxRetriesPerRequest: null }`，交给 `BullModule.forRoot({ connection })` 供 Worker 使用；生产者侧使用 `parseBullProducerConnection(url)`（在基础配置上覆盖 `enableOfflineQueue: false`、`maxRetriesPerRequest: 1`、`connectTimeout: 1000`），由 `NotificationQueueModule` / `ScheduleQueueModule` 为入队与调度器注册创建独立 `Queue` 连接，保证 Redis 不可用时快速失败而非挂起请求；两者均与缓存连接完全隔离。`env.REDIS_URL` 缺失时 `JobsModule.register()` 不导入 `BullModule.forRoot`（返回空全局模块），`NotificationQueueModule.register()` 返回仅含 `NOTIFICATION_ENQUEUER` 空实现的动态模块，`ScheduleQueueModule.register()` 不注册队列与调度器，P4「Redis 为可选增强」的语义继续成立。
2. **队列职责划分**：两个队列——`taskflow-notifications`（`send-notification`，事件通知与扫描扇出的最终投递）与 `taskflow-schedules`（`due-task-scan`、`daily-summary`，可重复定时任务，单并发 Worker）。定时任务处理器只负责找候选并生成通知负载，最终写入统一由通知队列的 `NotificationProcessor` 完成，保证所有通知走同一条幂等校验/超时/失败处理链路。
3. **幂等策略（at-least-once → 业务 effectively-once）**：通知入队**不设置自定义 `jobId`**。原因：BullMQ 失败任务可长期保留用于排查，自定义 `jobId` 会阻止后续扫描周期对同名通知的重新入队，导致失败通知永久无法恢复。重复投递由两层保护：唯一约束 `(user_id, dedupe_key)` + `onConflictDoNothing` 写入；扫描任务在入队前用 `NotificationService.exists(recipientId, dedupeKey)` 跳过已存在通知，避免每 5 分钟重复堆积相同任务（并发窗口内的重复由数据库唯一约束兜底）。`dedupeKey` 规则：`task_assigned:{taskId}:{updatedAtIso}`、`task_commented:{commentId}`、`task_due_soon:{taskId}:{dueAtIso}`、`task_overdue:{taskId}:{dueAtIso}`、`daily_summary:{userId}:{YYYY-MM-DD}`；唯一索引包含 `user_id`，同一 key 可对不同接收者各自生效。
4. **投递前相关性校验**：通知可能在队列中重试、延迟或扫描后任务被修改。`NotificationProcessor` 在写入前通过 `NotificationJobRepository.findTaskState` 读取任务当前状态，由纯函数 `isNotificationRelevant` 判断：任务不存在、`task_assigned` 的接收者已不是负责人、`task_commented` 的接收者不再是任务归属人/负责人或恰为评论作者、到期提醒任务已完成或 `dueAt` 已变化，均判定为过期通知并抛 `UnrecoverableError`（不重试、保留 failed 记录供排查）；`daily_summary` 无任务关联直接通过。
5. **触发点与失败语义**：任务创建 / 更新在写入数据库、活动记录成功后，若负责人发生变化且新负责人非操作者本人，入队 `task_assigned`；评论创建后通知任务归属人与负责人（去重并排除评论作者），入队 `task_commented`。入队失败（`enqueue` 返回 `false` 或内部异常被捕获）不影响 HTTP 成功；消息丢失风险留待 P6.5 评估 Outbox。通知查询 API / 已读状态与前端展示不在 P5 范围。
6. **重试、不可重试与超时**：默认作业配置 `attempts: 3`、指数退避 `1000ms`（1s → 2s）、`removeOnComplete { age: 3600, count: 1000 }`、`removeOnFail { age: 7 天, count: 5000 }`；瞬态错误（数据库异常、网络错误、超时）直接抛出由 BullMQ 重试；负载 Zod 校验失败、未知 job 名称、相关性失效抛 BullMQ `UnrecoverableError` 立即失败不重试。超时策略：`withJobTimeout(promise, timeoutMs, label)` 用 `Promise.race` 在通知任务 `30s`、定时任务 `60s` 后抛出 `JobTimeoutError`（按可重试处理）；说明：`Promise.race` 不会取消底层数据库查询，但通知写入幂等，重试不会产生重复副作用。Worker 选项：通知 Worker `concurrency: 5`，锁 `30s`，`stalledInterval: 30s`，`maxStalledCount: 1`；Worker 中断后由 BullMQ 重新投递，幂等写入保证不重复。
7. **定时任务防重复与延迟补偿**：调度器使用固定 `schedulerId` 调用 `queue.upsertJobScheduler`，服务重启或多实例启动重复注册都只保留一个调度器（Redis 中 upsert 同一 key）。`due-task-scan` 每 5 分钟运行一次，扫描 `status != 'completed'` 且 `dueAt ∈ [now - 24h, now + 1h]` 的任务，`dueAt <= now` 生成 `task_overdue`，否则生成 `task_due_soon`；24 小时回看窗口用于补偿服务重启 / 延迟期间错过的扫描，已通知项由 dedupeKey 去重。`daily-summary` 使用 cron `0 2 * * *`（UTC）为每个有待办任务（自己创建或被分配）的用户生成摘要，日期取自 `job.timestamp` 的 UTC `YYYY-MM-DD`，重复执行 / 多实例同时执行由 dedupeKey 保证每人每天最多一条。
8. **模块边界（全局核心配置 + 业务模块内聚）**：`modules/jobs/` 只包含 `bull-connection.ts`、`job-timeout.ts`、`jobs.constants.ts`（仅 `DEFAULT_JOB_OPTIONS`、`JOB_TIMEOUT_MS`）与 `jobs.module.ts`（仅 `BullModule.forRoot` 条件注册）；`modules/notifications/` 内聚 `NOTIFICATION_QUEUE`、`NOTIFICATION_JOB_NAMES`、`NOTIFICATION_WORKER_OPTIONS`、负载 schema、`NotificationEnqueuer`、`NotificationQueueService`、`NotificationQueueModule`、通知处理器与查询仓储；`modules/schedules/` 内聚 `SCHEDULE_QUEUE`、`SCHEDULE_JOB_NAMES`、`SCHEDULER_IDS`、扫描 / 摘要常量、服务、处理器、调度器与 `ScheduleQueueModule`。业务模块只在模块声明期读取已校验的 `env.REDIS_URL` 决定是否 `registerQueue`，`jobs` 核心不感知任何业务队列。

## Review Focus

- **Redis 缺省 / 受影响时业务仍然成功**：未配置 `REDIS_URL` 时 `JobsModule` 不注册 BullMQ 根配置、`NotificationQueueModule` 不注册队列且通知入队透明空操作、`ScheduleQueueModule` 不注册调度器；已配置但 `queue.add` 失败时 `NotificationQueueService.enqueue` 捕获返回 `false`，任务分配/评论接口仍正常返回（Task 1/2 单测覆盖）。
- **重复投递不产生重复通知**：同一 `dedupeKey` 的作业被执行两次（模拟 Worker 中断重投）只写入一条通知，第二次执行成功跳过而非抛错（Task 2 集成测试覆盖）。
- **过期通知不打扰用户**：任务已完成 / 已删除 / 负责人已变更 / 截止时间已改后，队列中旧提醒或旧分配通知不会写入，且以不可重试失败结束（Task 2 单测、Task 3 集成测试覆盖）。
- **定时任务不重复创建、重启可补偿**：重复执行调度器注册后 Redis 中仍只有两个固定调度器；扫描重复运行不会重复入队已存在通知；超过扫描间隔后（服务重启）仍能通过回看窗口补发逾期提醒（Task 3 单测与集成测试覆盖）。
- **失败任务可排查、不可重试错误不浪费重试**：重试耗尽后 failed 作业可通过 `queue.getFailed()` 查到且 `failedReason` 保留，处理器 `failed` 事件日志包含 `jobId`、`attemptsMade/attempts`；`UnrecoverableError` 只执行一次（Task 1 集成测试、Task 2 单测覆盖）。
- **超时不会让 Worker 永久挂起**：处理超过 `JOB_TIMEOUT_MS` / `SCHEDULED_JOB_TIMEOUT_MS` 的任务被判定失败并按策略重试，且计时器在正常完成后清理（Task 1 超时单测、Task 2/3 处理器包装覆盖）。

---

## File Structure（新增 / 修改总览）

```text
pnpm-workspace.yaml                          # 修改：allowBuilds.msgpackr-extract: false（pnpm 12 忽略可选原生构建脚本）
pnpm-lock.yaml                               # 修改：新增 bullmq / @nestjs/bullmq
packages/
├── shared/src/
│   ├── schemas/notification.ts              # 新增：NOTIFICATION_TYPES / NotificationData
│   └── index.ts                             # 修改：导出 notification schema
└── db/
    ├── src/schema/notification.ts           # 新增：notification 表 + 枚举 + 唯一索引
    ├── src/schema/index.ts                  # 修改：导出 notification
    ├── drizzle/<新迁移目录>/migration.sql   # 新增：db:generate 生成
    └── test/
        ├── database.test.ts                 # 修改：表清单 + 迁移名/数量
        └── migration-status.test.ts         # 修改：迁移名数组
apps/server/
├── package.json                             # 修改：新增 bullmq、@nestjs/bullmq
├── src/
│   ├── app.module.ts                        # 修改：注册 JobsModule / NotificationQueueModule / ScheduleQueueModule
│   └── modules/
│       ├── jobs/                            # 全局队列核心配置（无业务词汇）
│       │   ├── jobs.constants.ts            # DEFAULT_JOB_OPTIONS、JOB_TIMEOUT_MS
│       │   ├── bull-connection.ts           # parseBullConnection
│       │   ├── job-timeout.ts               # withJobTimeout / JobTimeoutError
│       │   └── jobs.module.ts               # BullModule.forRoot 条件注册
│       ├── notifications/                   # 通知业务内聚
│       │   ├── notification.repository.ts   # 幂等写入 / exists
│       │   ├── notification.service.ts      # 创建与存在性查询
│       │   ├── notifications.module.ts      # 通知持久化与查询仓储装配
│       │   ├── notification-job.repository.ts # 任务状态 / 扫描 / 摘要查询
│       │   ├── notification-relevance.ts    # 纯函数：通知是否仍有效
│       │   └── queue/                       # 通知队列与投递 Worker
│       │       ├── notification-queue.constants.ts # NOTIFICATION_QUEUE / NOTIFICATION_JOB_NAMES / Worker 选项
│       │       ├── notification-job.schema.ts   # 队列负载 Zod schema
│       │       ├── notification-enqueuer.ts     # NOTIFICATION_ENQUEUER + 接口 + 空实现
│       │       ├── notification-queue.service.ts# 队列生产者（失败降级）
│       │       ├── notification-queue.module.ts # 条件注册通知队列 + 全局导出 Token
│       │       └── notification.processor.ts    # send-notification Worker
│       ├── schedules/                       # 定时任务业务内聚
│       │   ├── schedule.constants.ts        # 队列 / 作业 / 调度器名、扫描 / 摘要常量
│       │   ├── due-task-scan.service.ts     # 到期任务扫描扇出
│       │   ├── daily-summary.service.ts     # 每日摘要扇出
│       │   ├── schedule.processor.ts        # 定时任务 Worker 路由
│       │   ├── job-scheduler.service.ts     # upsertJobScheduler 注册
│       │   └── schedule-queue.module.ts     # 条件注册日程队列与调度器
│       ├── tasks/task.service.ts            # 修改：分配通知入队
│       └── comments/comment.service.ts      # 修改：评论通知入队
└── test/
    ├── modules/
    │   ├── jobs/*.test.ts                   # 新增：连接 / 超时
    │   ├── notifications/*.test.ts          # 新增：入队 / 服务 / 处理器
    │   ├── schedules/*.test.ts              # 新增：扫描 / 摘要 / 处理器 / 调度器
    │   ├── tasks/task.service.test.ts       # 修改：构造参数 + 分配通知单测
    │   └── comments/comment.service.test.ts # 修改：构造参数 + 评论通知单测
    └── integration/
        ├── jobs.test.ts                     # 新增：真实 Redis 入队 / 重试 / 不可重试 / 失败排查 / Worker 关闭（DB 12）
        ├── notifications.test.ts            # 新增：真实 DB + Redis 通知端到端 / 幂等（DB 11）
        ├── scheduled-jobs.test.ts           # 新增：扫描 / 摘要 / 调度器幂等（DB 10）
        ├── tasks.test.ts                    # 修改：构造函数注入空通知入队器
        ├── projects.test.ts                 # 修改：同上
        └── task-cache.test.ts               # 修改：同上
PROJECT_SPEC.md                              # Task 4 同步勾选与进度
```

---

### Task 1: P5.1 BullMQ 基础设施（依赖、独立连接、队列生产者、心跳式入队与基础队列行为验证）

**Files:**

- Modify: `apps/server/package.json`（新增 `bullmq`、`@nestjs/bullmq`）
- Modify: `pnpm-workspace.yaml`（`allowBuilds.msgpackr-extract: false`，忽略可选原生构建脚本）
- Modify: `pnpm-lock.yaml`
- Create: `packages/shared/src/schemas/notification.ts`
- Modify: `packages/shared/src/index.ts`
- Create: `apps/server/src/modules/jobs/jobs.constants.ts`
- Create: `apps/server/src/modules/jobs/bull-connection.ts`
- Create: `apps/server/src/modules/jobs/job-timeout.ts`
- Create: `apps/server/src/modules/jobs/jobs.module.ts`
- Create: `apps/server/src/modules/notifications/notification-queue.constants.ts`
- Create: `apps/server/src/modules/notifications/notification-job.schema.ts`
- Create: `apps/server/src/modules/notifications/notification-enqueuer.ts`
- Create: `apps/server/src/modules/notifications/notification-queue.service.ts`
- Create: `apps/server/src/modules/notifications/notification-queue.module.ts`
- Create: `apps/server/src/modules/schedules/schedule.constants.ts`
- Modify: `apps/server/src/app.module.ts`
- Create: `apps/server/test/modules/jobs/bull-connection.test.ts`
- Create: `apps/server/test/modules/jobs/job-timeout.test.ts`
- Create: `apps/server/test/modules/notifications/notification-queue.service.test.ts`
- Create: `apps/server/test/integration/jobs.test.ts`

**Interfaces:**

- Consumes: `env.REDIS_URL`（`string | undefined`）、`@repo/shared` 现有指数导出
- Produces:
  - 共享通知类型：`NOTIFICATION_TYPES`、`notificationTypeSchema`、`NotificationType`、`notificationSummarySchema`、`NotificationSummary`、`notificationDataSchema`、`NotificationData`
  - 全局队列核心（`modules/jobs/`）：`DEFAULT_JOB_OPTIONS`（`attempts: 3` 等）、`JOB_TIMEOUT_MS = 30_000`、`parseBullConnection(url: string): ConnectionOptions`、`JobTimeoutError`、`withJobTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T>`、`JobsModule.register(): DynamicModule`（仅条件注册 `BullModule.forRoot`，不含任何队列）
  - 通知队列（`modules/notifications/`）：`NOTIFICATION_QUEUE = 'taskflow-notifications'`、`NOTIFICATION_JOB_NAMES = { SendNotification: 'send-notification' }`、`NOTIFICATION_WORKER_OPTIONS`（`satisfies NestWorkerOptions`）、`notificationJobPayloadSchema`、`NotificationJobPayload`、`NOTIFICATION_ENQUEUER = Symbol('NOTIFICATION_ENQUEUER')`、`NotificationEnqueuer { enqueue(payload: NotificationJobPayload): Promise<boolean> }`、`disabledNotificationEnqueuer`、`NotificationQueueService implements NotificationEnqueuer`（构造参数 `Queue`）、`NotificationQueueModule.register(): DynamicModule`（全局动态模块，条件注册通知队列并导出 `NOTIFICATION_ENQUEUER`）
  - 日程常量（`modules/schedules/`）：`SCHEDULE_QUEUE = 'taskflow-schedules'`、`SCHEDULE_JOB_NAMES = { DueTaskScan: 'due-task-scan', DailySummary: 'daily-summary' }`、`SCHEDULER_IDS`、`SCHEDULED_JOB_TIMEOUT_MS = 60_000`、`DUE_TASK_SCAN_INTERVAL_MS = 300_000`、`DUE_SOON_WINDOW_MS = 3_600_000`、`OVERDUE_LOOKBACK_MS = 86_400_000`、`DUE_SCAN_BATCH_LIMIT = 500`、`DAILY_SUMMARY_PATTERN = '0 2 * * *'`、`DAILY_SUMMARY_TZ = 'UTC'`

- [x] **Step 1: 安装唯一允许的两个新依赖**

Run:

```bash
pnpm --filter @repo/server add bullmq @nestjs/bullmq
```

Expected: `apps/server/package.json` 的 `dependencies` 出现 `bullmq` 与 `@nestjs/bullmq`，`pnpm-lock.yaml` 更新；不安装其他依赖。若 pnpm 12 因 `msgpackr-extract` 可选原生构建报 `ERR_PNPM_IGNORED_BUILDS`，在 `pnpm-workspace.yaml` 配置 `allowBuilds.msgpackr-extract: false`（回退纯 JS 实现）；锁文件仅合并 `bullmq` / `@nestjs/bullmq` 所需条目，避免重解析既有 peer 快照导致 `drizzle-orm` 双实例。

- [x] **Step 2: 写独立连接解析、超时与队列生产者单元测试**

创建 `apps/server/test/modules/jobs/bull-connection.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { parseBullConnection } from '../../../src/modules/jobs/bull-connection.js'

describe('parseBullConnection', () => {
  it('解析 redis URL 并强制 maxRetriesPerRequest 为 null（与缓存客户端快速失败配置相反）', () => {
    expect(parseBullConnection('redis://user:pass@localhost:6380/2')).toEqual({
      host: 'localhost',
      port: 6380,
      username: 'user',
      password: 'pass',
      db: 2,
      maxRetriesPerRequest: null,
    })
  })

  it('缺省端口 / DB 与 rediss 协议', () => {
    expect(parseBullConnection('redis://localhost')).toEqual({
      host: 'localhost',
      port: 6379,
      username: undefined,
      password: undefined,
      db: 0,
      maxRetriesPerRequest: null,
    })
    expect(parseBullConnection('rediss://redis.example.com/1')).toMatchObject({
      host: 'redis.example.com',
      port: 6379,
      db: 1,
      tls: {},
      maxRetriesPerRequest: null,
    })
  })
})
```

创建 `apps/server/test/modules/jobs/job-timeout.test.ts`：

```ts
import { afterEach, describe, expect, it, vi } from 'vitest'
import { JobTimeoutError, withJobTimeout } from '../../../src/modules/jobs/job-timeout.js'

afterEach(() => {
  vi.useRealTimers()
})

describe('withJobTimeout', () => {
  it('在超时时间内完成时返回原值并清理计时器', async () => {
    vi.useFakeTimers()
    await expect(withJobTimeout(Promise.resolve('ok'), 1000, 'job-1')).resolves.toBe('ok')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('原 Promise 拒绝时透传原始错误', async () => {
    await expect(
      withJobTimeout(Promise.reject(new Error('db down')), 1000, 'job-2'),
    ).rejects.toThrow('db down')
  })

  it('超时后以 JobTimeoutError 拒绝', async () => {
    vi.useFakeTimers()
    const pending = withJobTimeout(new Promise<never>(() => {}), 1000, 'job-3')
    const assertion = expect(pending).rejects.toBeInstanceOf(JobTimeoutError)
    await vi.advanceTimersByTimeAsync(1000)
    await assertion
    await expect(pending).rejects.toThrow('job-3')
  })
})
```

创建 `apps/server/test/modules/notifications/notification-queue.service.test.ts`：

```ts
import type { Queue } from 'bullmq'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_JOB_OPTIONS } from '../../../src/modules/jobs/jobs.constants.js'
import { disabledNotificationEnqueuer } from '../../../src/modules/notifications/notification-enqueuer.js'
import type { NotificationJobPayload } from '../../../src/modules/notifications/notification-job.schema.js'
import { NOTIFICATION_JOB_NAMES } from '../../../src/modules/notifications/notification-queue.constants.js'
import { NotificationQueueService } from '../../../src/modules/notifications/notification-queue.service.js'

const payload: NotificationJobPayload = {
  recipientId: 'u2',
  type: 'task_assigned',
  taskId: 't1',
  dedupeKey: 'task_assigned:t1:2026-12-19T10:00:00.000Z',
  data: { taskId: 't1', title: '任务', actorId: 'u1' },
}

describe('NotificationQueueService', () => {
  it('以默认重试/保留配置入队 send-notification，不设置自定义 jobId', async () => {
    const add = vi.fn().mockResolvedValue({ id: 'j1' })
    const service = new NotificationQueueService({ add } as unknown as Queue)

    await expect(service.enqueue(payload)).resolves.toBe(true)
    expect(add).toHaveBeenCalledWith(
      NOTIFICATION_JOB_NAMES.SendNotification,
      payload,
      DEFAULT_JOB_OPTIONS,
    )
    const options = add.mock.calls[0]?.[2] as Record<string, unknown>
    expect(options.jobId).toBeUndefined()
    expect(options.attempts).toBe(3)
  })

  it('队列异常时捕获并返回 false，不向业务抛错', async () => {
    const add = vi.fn().mockRejectedValue(new Error('redis down'))
    const service = new NotificationQueueService({ add } as unknown as Queue)

    await expect(service.enqueue(payload)).resolves.toBe(false)
  })

  it('未配置 Redis 时的空实现直接返回 false', async () => {
    await expect(disabledNotificationEnqueuer.enqueue(payload)).resolves.toBe(false)
  })
})
```

- [x] **Step 3: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/jobs/bull-connection.test.ts test/modules/jobs/job-timeout.test.ts test/modules/notifications/notification-queue.service.test.ts`

Expected: FAIL（`jobs` / `notifications` 模块文件不存在）。

- [x] **Step 4: 新增共享通知类型、全局队列核心配置与业务模块内聚队列实现并接入 `AppModule`**

`packages/shared/src/schemas/notification.ts` 定义 `NOTIFICATION_TYPES`（`task_assigned`、`task_commented`、`task_due_soon`、`task_overdue`、`daily_summary`）、`notificationTypeSchema`、`notificationSummarySchema`（`todo` / `inProgress` / `overdue` 均为 `z.number().int().nonnegative()`）、`notificationDataSchema`（可选字段：`taskId`、`title`、`actorId`、`commentId`、`dueAt: z.iso.datetime().optional()`、`date: z.iso.date().optional()`、`summary: notificationSummarySchema.optional()`）及 `z.infer` 导出类型；`packages/shared/src/index.ts` 追加 `export * from './schemas/notification.js'`。

全局核心 `jobs/`（不含任何业务词汇）：

`jobs/jobs.constants.ts` 仅导出通用配置，`DEFAULT_JOB_OPTIONS` 使用 `satisfies JobsOptions`，另导出 `JOB_TIMEOUT_MS = 30_000`：

```ts
export const DEFAULT_JOB_OPTIONS = {
  attempts: DEFAULT_JOB_ATTEMPTS,
  backoff: { type: 'exponential', delay: DEFAULT_JOB_BACKOFF_MS },
  removeOnComplete: { age: 3600, count: 1000 },
  removeOnFail: { age: 7 * 24 * 3600, count: 5000 },
} satisfies JobsOptions
```

`jobs/bull-connection.ts`：按 Step 2 测试实现 `parseBullConnection`（`rediss:` 补 `tls: {}`，`maxRetriesPerRequest: null`，注释说明与缓存客户端配置差异及独立连接原因）。

`jobs/job-timeout.ts`：`class JobTimeoutError extends Error`；`withJobTimeout` 创建定时器，在 `Promise.race` 中超时以 `new JobTimeoutError(\`任务执行超时: \${label} (\${timeoutMs}ms)\`)`拒绝，并在`finally`中`clearTimeout`。

`jobs/jobs.module.ts`（全局核心配置，仅注册 BullMQ 根连接，不注册任何队列，后续任务不再修改）：

```ts
@Module({})
export class JobsModule {
  static register(): DynamicModule {
    const redisUrl = env.REDIS_URL
    if (!redisUrl) {
      return { global: true, module: JobsModule }
    }
    return {
      global: true,
      module: JobsModule,
      imports: [BullModule.forRoot({ connection: parseBullConnection(redisUrl) })],
    }
  }
}
```

通知业务 `notifications/`：

`notifications/notification-queue.constants.ts`：`NOTIFICATION_QUEUE = 'taskflow-notifications'`、`NOTIFICATION_JOB_NAMES = { SendNotification: 'send-notification' }`、`NOTIFICATION_WORKER_OPTIONS`（`{ concurrency: 5, lockDuration: 30_000, stalledInterval: 30_000, maxStalledCount: 1 } satisfies NestWorkerOptions`）。

`notifications/notification-job.schema.ts`：

```ts
export const notificationJobPayloadSchema = z.object({
  recipientId: z.string().min(1),
  type: notificationTypeSchema,
  taskId: z.string().min(1).nullable(),
  dedupeKey: z.string().min(1).max(200),
  data: notificationDataSchema,
})
```

`notifications/notification-enqueuer.ts`：导出 token、接口与空实现 `disabledNotificationEnqueuer = { enqueue: async () => false }`。

`notifications/notification-queue.service.ts`：`@Injectable()` 实现接口，构造参数 `@InjectQueue(NOTIFICATION_QUEUE) private readonly queue: Queue`；从 `../jobs/jobs.constants.js` 导入 `DEFAULT_JOB_OPTIONS`；`enqueue` 内 `try { await this.queue.add(NOTIFICATION_JOB_NAMES.SendNotification, payload, DEFAULT_JOB_OPTIONS); return true } catch (error) { this.logger.warn(...); return false }`。

`notifications/notification-queue.module.ts`（通知业务自注册队列，全局导出 Token）：

```ts
@Module({})
export class NotificationQueueModule {
  static register(): DynamicModule {
    if (!env.REDIS_URL) {
      return {
        global: true,
        module: NotificationQueueModule,
        providers: [{ provide: NOTIFICATION_ENQUEUER, useValue: disabledNotificationEnqueuer }],
        exports: [NOTIFICATION_ENQUEUER],
      }
    }
    return {
      global: true,
      module: NotificationQueueModule,
      imports: [BullModule.registerQueue({ name: NOTIFICATION_QUEUE })],
      providers: [
        NotificationQueueService,
        { provide: NOTIFICATION_ENQUEUER, useExisting: NotificationQueueService },
      ],
      exports: [NOTIFICATION_ENQUEUER],
    }
  }
}
```

日程业务 `schedules/`（本任务仅创建常量，Task 3 创建队列模块与处理器）：

`schedules/schedule.constants.ts`：导出 Interfaces 中列出的日程常量（`SCHEDULE_QUEUE`、`SCHEDULE_JOB_NAMES`、`SCHEDULER_IDS`、`SCHEDULED_JOB_TIMEOUT_MS` 及扫描 / 摘要常量）。

`apps/server/src/app.module.ts`：`imports` 追加 `JobsModule.register()` 与 `NotificationQueueModule.register()`（分别作为全局共享连接配置与通知业务队列模块）。

- [x] **Step 5: 编写真实 Redis 队列集成测试（入队、执行、重试、不可重试、失败排查、关闭）**

创建 `apps/server/test/integration/jobs.test.ts`（使用 `loadTestRedisUrl(12)`，测试队列名 `taskflow-jobs-test`，`beforeEach` 用 `clearRedisPrefix(redis, 'bull:taskflow-jobs-test:')` 清理）：

```ts
import { Queue, UnrecoverableError, Worker } from 'bullmq'
import { Redis } from 'ioredis'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseBullConnection } from '../../src/modules/jobs/bull-connection.js'
import { closeRedisClient } from '../../src/modules/redis/redis.client.js'
import { clearRedisPrefix, loadTestRedisUrl } from './helpers.js'

const QUEUE_NAME = 'taskflow-jobs-test'
const redisUrl = loadTestRedisUrl(12)
const connection = parseBullConnection(redisUrl)
const redis = new Redis(redisUrl)
const queue = new Queue(QUEUE_NAME, { connection })
let worker: Worker | null = null

async function startWorker(
  processor: (job: { data: { failTimes?: number } }) => Promise<void>,
): Promise<Worker> {
  worker = new Worker(QUEUE_NAME, processor, {
    connection: parseBullConnection(redisUrl),
    concurrency: 1,
  })
  await worker.waitUntilReady()
  return worker
}

async function waitJobState(jobId: string, state: string): Promise<void> {
  await vi.waitFor(
    async () => {
      const job = await queue.getJob(jobId)
      expect(job).toBeDefined()
      expect(await job?.getState()).toBe(state)
    },
    { timeout: 5000, interval: 20 },
  )
}

beforeAll(async () => {
  await redis.ping()
})

beforeEach(async () => {
  await clearRedisPrefix(redis, `bull:${QUEUE_NAME}:`)
})

afterEach(async () => {
  await worker?.close()
  worker = null
})

afterAll(async () => {
  await queue.close()
  await clearRedisPrefix(redis, `bull:${QUEUE_NAME}:`)
  await closeRedisClient(redis)
})

describe('BullMQ 真实队列行为', () => {
  it('入队后由 Worker 执行并进入 completed', async () => {
    const received: string[] = []
    const w = await startWorker(async (job) => {
      received.push(String((job.data as { value?: string }).value))
    })

    const job = await queue.add('echo', { value: 'hello' })
    await waitJobState(String(job.id), 'completed')
    expect(received).toEqual(['hello'])
    expect(w.isRunning()).toBe(true)
  })

  it('瞬态失败按重试次数重试直至成功', async () => {
    let calls = 0
    await startWorker(async () => {
      calls += 1
      if (calls === 1) throw new Error('temporary failure')
    })

    const job = await queue.add('flaky', {}, { attempts: 3, backoff: { type: 'fixed', delay: 20 } })
    await waitJobState(String(job.id), 'completed')
    expect(calls).toBe(2)
  })

  it('UnrecoverableError 不重试并保留失败原因供排查', async () => {
    let calls = 0
    await startWorker(async () => {
      calls += 1
      throw new UnrecoverableError('invalid payload')
    })

    const job = await queue.add('bad', {}, { attempts: 3, backoff: { type: 'fixed', delay: 10 } })
    await waitJobState(String(job.id), 'failed')
    expect(calls).toBe(1)
    const failed = await queue.getFailed(0, 10)
    expect(failed.map((item) => item.id)).toContain(String(job.id))
    expect(failed.find((item) => item.id === String(job.id))?.failedReason).toContain(
      'invalid payload',
    )
  })

  it('重试耗尽后进入 failed 且不再继续执行', async () => {
    let calls = 0
    await startWorker(async () => {
      calls += 1
      throw new Error('always fails')
    })

    const job = await queue.add(
      'exhausted',
      {},
      { attempts: 2, backoff: { type: 'fixed', delay: 10 } },
    )
    await waitJobState(String(job.id), 'failed')
    expect(calls).toBe(2)
    const failed = await queue.getFailed(0, 10)
    expect(failed.find((item) => item.id === String(job.id))?.failedReason).toContain(
      'always fails',
    )
  })

  it('Worker 优雅关闭后不再处理新任务', async () => {
    let calls = 0
    const w = await startWorker(async () => {
      calls += 1
    })
    await w.close()
    worker = null
    expect(w.isRunning()).toBe(false)

    await queue.add('after-close', {})
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(calls).toBe(0)
  })
})
```

- [x] **Step 6: 运行测试与类型检查确认通过**

Run:

```bash
pnpm --filter @repo/server exec vitest run test/modules/jobs test/modules/notifications test/integration/jobs.test.ts
pnpm --filter @repo/server typecheck
pnpm --filter @repo/shared test
```

Expected: 单测与 5 个真实 Redis 队列测试全部 PASS（需要本地 `taskflow-redis` 容器运行）；typecheck 0 error；shared 测试通过。

- [ ] **Step 7: 格式化并提交（等待用户确认后执行）**

```bash
pnpm exec biome check --write apps/server/src/modules/jobs apps/server/src/modules/notifications apps/server/src/modules/schedules apps/server/src/app.module.ts apps/server/test/modules/jobs apps/server/test/modules/notifications apps/server/test/integration/jobs.test.ts packages/shared/src/schemas/notification.ts packages/shared/src/index.ts
git add apps/server/package.json pnpm-workspace.yaml pnpm-lock.yaml packages/shared/src/schemas/notification.ts packages/shared/src/index.ts apps/server/src/modules/jobs apps/server/src/modules/notifications apps/server/src/modules/schedules apps/server/src/app.module.ts apps/server/test/modules/jobs apps/server/test/modules/notifications apps/server/test/integration/jobs.test.ts
git commit -m "feat: 搭建 BullMQ 作业基础设施"
```

---

### Task 2: P5.2 / P5.3 异步通知（通知表、幂等投递 Worker、任务分配与评论触发、过期校验与非重试错误）

**Files:**

- Create: `packages/db/src/schema/notification.ts`
- Modify: `packages/db/src/schema/index.ts`
- Create: 迁移目录 `packages/db/drizzle/<timestamp>_<name>/migration.sql`（`db:generate` 生成）
- Modify: `packages/db/test/database.test.ts`
- Modify: `packages/db/test/migration-status.test.ts`
- Create: `apps/server/src/modules/notifications/notification.repository.ts`
- Create: `apps/server/src/modules/notifications/notification.service.ts`
- Create: `apps/server/src/modules/notifications/notifications.module.ts`
- Create: `apps/server/src/modules/notifications/notification-job.repository.ts`
- Create: `apps/server/src/modules/notifications/notification-relevance.ts`
- Create: `apps/server/src/modules/notifications/notification.processor.ts`
- Modify: `apps/server/src/modules/notifications/notification-queue.module.ts`
- Modify: `apps/server/src/modules/tasks/task.service.ts`
- Modify: `apps/server/src/modules/comments/comment.service.ts`
- Create: `apps/server/test/modules/notifications/notification.service.test.ts`
- Create: `apps/server/test/modules/notifications/notification.processor.test.ts`
- Modify: `apps/server/test/modules/tasks/task.service.test.ts`
- Modify: `apps/server/test/modules/comments/comment.service.test.ts`
- Modify: `apps/server/test/integration/tasks.test.ts`
- Modify: `apps/server/test/integration/projects.test.ts`
- Modify: `apps/server/test/integration/task-cache.test.ts`
- Create: `apps/server/test/integration/notifications.test.ts`

**Interfaces:**

- Consumes: Task 1 的 `NOTIFICATION_ENQUEUER`、`NotificationEnqueuer`、`NotificationJobPayload`、`NOTIFICATION_JOB_NAMES`、`NOTIFICATION_QUEUE`、`NOTIFICATION_WORKER_OPTIONS`、`DEFAULT_JOB_OPTIONS`、`JOB_TIMEOUT_MS`、`withJobTimeout`、`NotificationQueueService`、`NOTIFICATION_TYPES`
- Produces:
  - `schema.notification`（字段：`id`、`userId`、`type`、`taskId`、`data`、`dedupeKey`、`createdAt`；唯一索引 `(userId, dedupeKey)`）
  - `CreateNotificationRecord { id: string; userId: string; type: NotificationType; taskId: string | null; data: NotificationData; dedupeKey: string }`
  - `NotificationRepository.createIfNew(input: CreateNotificationRecord): Promise<boolean>`、`NotificationRepository.exists(userId: string, dedupeKey: string): Promise<boolean>`
  - `NotificationService.create(payload: NotificationJobPayload): Promise<boolean>`、`NotificationService.exists(userId: string, dedupeKey: string): Promise<boolean>`
  - `NotificationTaskState { id: string; userId: string; assigneeId: string | null; status: TaskStatus; dueAt: Date | null }`
  - `NotificationJobRepository.findTaskState(taskId: string): Promise<NotificationTaskState | null>`（Task 3 再为本类追加扫描 / 摘要方法）
  - `isNotificationRelevant(payload: NotificationJobPayload, task: NotificationTaskState | null): boolean`
  - `NotificationProcessor extends WorkerHost`（`@Processor(NOTIFICATION_QUEUE, NOTIFICATION_WORKER_OPTIONS)`；构造参数 `(notifications: NotificationService, jobRepository: NotificationJobRepository)`）
  - `NotificationsModule`（`imports: [DatabaseModule]`，`providers` / `exports`: `NotificationRepository`、`NotificationService`、`NotificationJobRepository`）
  - `NotificationQueueModule.register()` enabled 分支追加导入 `NotificationsModule` 与提供 `NotificationProcessor`
  - `TaskService` / `CommentService` 构造签名各追加第 5 / 第 4 个参数 `@Inject(NOTIFICATION_ENQUEUER) notifications: NotificationEnqueuer`

- [ ] **Step 1: 新增通知表 Schema 并生成迁移**

`packages/db/src/schema/notification.ts`：

```ts
import { NOTIFICATION_TYPES, type NotificationData } from '@repo/shared'
import { index, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'
import { user } from './auth.js'
import { task } from './task.js'

export const notificationTypeEnum = pgEnum('notification_type', NOTIFICATION_TYPES)

export const notification = pgTable(
  'notification',
  {
    id: text('id').primaryKey(),
    // 接收者用户删除时级联清理其通知
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    type: notificationTypeEnum('type').notNull(),
    // 任务删除后保留历史通知，仅置空关联；任务信息保存在 data 中
    taskId: text('task_id').references(() => task.id, { onDelete: 'set null' }),
    data: jsonb('data').$type<NotificationData>().notNull(),
    // 业务幂等键：同一用户同一 dedupeKey 只允许一条通知，抵御队列重复投递
    dedupeKey: text('dedupe_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('notification_user_id_dedupe_key_uidx').on(table.userId, table.dedupeKey),
    index('notification_user_id_created_at_idx').on(table.userId, table.createdAt),
  ],
)
```

`packages/db/src/schema/index.ts` 追加 `export * from './notification.js'`。

Run:

```bash
pnpm --filter @repo/db db:generate
```

Expected: 生成新迁移目录；检查 `migration.sql` 包含 `CREATE TYPE "public"."notification_type"`、`CREATE TABLE "notification"`（含两个外键）与唯一索引 `notification_user_id_dedupe_key_uidx`。确认无误后执行：

```bash
pnpm --filter @repo/db db:migrate
```

并同步测试中硬编码信息：

- `packages/db/test/database.test.ts`：表清单数组插入 `'notification'`（排序后：`account, activity, comment, notification, project, project_member, session, task, user, verification`）；`migrationNames` 断言新增生成的迁移目录名 `expect(migrationNames).toContain('<生成的迁移目录名>')`；`toHaveLength(7)`。
- `packages/db/test/migration-status.test.ts`：`migrationNames` 数组末尾追加生成的迁移目录名（共 7 项）。

- [ ] **Step 2: 写通知服务、处理器与触发行为单元测试（先失败）**

创建 `apps/server/test/modules/notifications/notification.service.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest'
import type { NotificationRepository } from '../../../src/modules/notifications/notification.repository.js'
import { NotificationService } from '../../../src/modules/notifications/notification.service.js'

const payload = {
  recipientId: 'u2',
  type: 'task_assigned' as const,
  taskId: 't1',
  dedupeKey: 'task_assigned:t1:2026-12-19T10:00:00.000Z',
  data: { taskId: 't1', title: '任务', actorId: 'u1' },
}

describe('NotificationService', () => {
  it('create 生成 uuidv7 并调用幂等写入', async () => {
    const createIfNew = vi.fn().mockResolvedValue(true)
    const service = new NotificationService({
      createIfNew,
      exists: vi.fn(),
    } as unknown as NotificationRepository)

    await expect(service.create(payload)).resolves.toBe(true)
    const record = createIfNew.mock.calls[0]?.[0] as { id: string; userId: string }
    expect(record.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(record).toMatchObject({
      userId: 'u2',
      type: 'task_assigned',
      taskId: 't1',
      dedupeKey: payload.dedupeKey,
      data: payload.data,
    })
  })

  it('exists 透传接收者与 dedupeKey', async () => {
    const exists = vi.fn().mockResolvedValue(true)
    const service = new NotificationService({
      createIfNew: vi.fn(),
      exists,
    } as unknown as NotificationRepository)

    await expect(service.exists('u2', 'k1')).resolves.toBe(true)
    expect(exists).toHaveBeenCalledWith('u2', 'k1')
  })
})
```

创建 `apps/server/test/modules/notifications/notification.processor.test.ts`（使用 `vi.hoisted` mock 通知服务与任务状态仓储）：

```ts
import { UnrecoverableError } from 'bullmq'
import type { Job } from 'bullmq'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isNotificationRelevant } from '../../../src/modules/notifications/notification-relevance.js'
import type { NotificationJobPayload } from '../../../src/modules/notifications/notification-job.schema.js'
import { NotificationProcessor } from '../../../src/modules/notifications/notification.processor.js'

const { createMock, findTaskStateMock } = vi.hoisted(() => ({
  createMock: vi.fn(),
  findTaskStateMock: vi.fn(),
}))
import type { NotificationJobRepository } from '../../../src/modules/notifications/notification-job.repository.js'
import type { NotificationService } from '../../../src/modules/notifications/notification.service.js'

const service = { create: createMock } as unknown as NotificationService
const repository = { findTaskState: findTaskStateMock } as unknown as NotificationJobRepository
const processor = new NotificationProcessor(service, repository)
const jobOf = (name: string, data: unknown): Job =>
  ({ id: 'j1', name, data, opts: { attempts: 3 } }) as unknown as Job

const assignedPayload: NotificationJobPayload = {
  recipientId: 'u2',
  type: 'task_assigned',
  taskId: 't1',
  dedupeKey: 'task_assigned:t1:2026-12-19T10:00:00.000Z',
  data: { taskId: 't1', title: '任务', actorId: 'u1' },
}

beforeEach(() => {
  createMock.mockReset()
  findTaskStateMock.mockReset()
})

describe('isNotificationRelevant', () => {
  const task = {
    id: 't1',
    userId: 'u1',
    assigneeId: 'u2',
    status: 'todo' as const,
    dueAt: new Date('2026-12-19T12:00:00.000Z'),
  }

  it('分配 / 评论 / 到期提醒的当前有效性判定', () => {
    expect(isNotificationRelevant(assignedPayload, task)).toBe(true)
    expect(isNotificationRelevant(assignedPayload, { ...task, assigneeId: 'u3' })).toBe(false)
    expect(isNotificationRelevant(assignedPayload, null)).toBe(false)
    expect(
      isNotificationRelevant(
        {
          ...assignedPayload,
          type: 'task_commented',
          data: { taskId: 't1', title: '任务', commentId: 'c1', actorId: 'u1' },
        },
        task,
      ),
    ).toBe(true)
    expect(
      isNotificationRelevant(
        {
          ...assignedPayload,
          type: 'task_commented',
          data: { taskId: 't1', title: '任务', commentId: 'c1', actorId: 'u2' },
        },
        task,
      ),
    ).toBe(false)
    const duePayload: NotificationJobPayload = {
      ...assignedPayload,
      type: 'task_due_soon',
      data: { taskId: 't1', title: '任务', dueAt: '2026-12-19T12:00:00.000Z' },
    }
    expect(isNotificationRelevant(duePayload, task)).toBe(true)
    expect(isNotificationRelevant(duePayload, { ...task, status: 'completed' })).toBe(false)
    expect(
      isNotificationRelevant(duePayload, {
        ...task,
        dueAt: new Date('2026-12-19T13:00:00.000Z'),
      }),
    ).toBe(false)
    expect(
      isNotificationRelevant(
        { ...assignedPayload, type: 'daily_summary', taskId: null, data: { date: '2026-12-19' } },
        null,
      ),
    ).toBe(true)
  })
})

describe('NotificationProcessor.process', () => {
  it('未知任务类型 / 非法负载 / 任务失效均抛 UnrecoverableError 且不写库', async () => {
    await expect(processor.process(jobOf('unknown', {}))).rejects.toBeInstanceOf(UnrecoverableError)
    await expect(
      processor.process(jobOf('send-notification', { recipientId: '' })),
    ).rejects.toBeInstanceOf(UnrecoverableError)
    findTaskStateMock.mockResolvedValue(null)
    await expect(
      processor.process(jobOf('send-notification', assignedPayload)),
    ).rejects.toBeInstanceOf(UnrecoverableError)
    expect(createMock).not.toHaveBeenCalled()
  })

  it('有效且未重复的通知写入成功；重复通知跳过不报错', async () => {
    findTaskStateMock.mockResolvedValue({
      id: 't1',
      userId: 'u1',
      assigneeId: 'u2',
      status: 'todo',
      dueAt: null,
    })
    createMock.mockResolvedValueOnce(true).mockResolvedValueOnce(false)

    await expect(
      processor.process(jobOf('send-notification', assignedPayload)),
    ).resolves.toBeUndefined()
    await expect(
      processor.process(jobOf('send-notification', assignedPayload)),
    ).resolves.toBeUndefined()
    expect(createMock).toHaveBeenCalledTimes(2)
  })

  it('写入时瞬态异常原样抛出以便 BullMQ 重试', async () => {
    findTaskStateMock.mockResolvedValue({
      id: 't1',
      userId: 'u1',
      assigneeId: 'u2',
      status: 'todo',
      dueAt: null,
    })
    createMock.mockRejectedValue(new Error('db down'))
    await expect(processor.process(jobOf('send-notification', assignedPayload))).rejects.toThrow(
      'db down',
    )
  })
})
```

- [ ] **Step 3: 更新任务与评论服务单测，覆盖通知触发与入队失败不阻断**

修改 `apps/server/test/modules/tasks/task.service.test.ts`：

- 新增 `enqueueMock`（`vi.hoisted` 中）并构造 `const notificationEnqueuer = { enqueue: enqueueMock } as unknown as NotificationEnqueuer`，`new TaskService(repository, projectService, activityRepository, taskCache, notificationEnqueuer)`；`beforeEach` 重置并 `enqueueMock.mockResolvedValue(true)`。
- 新增用例（写入 `describe('TaskService 通知触发')`）：
  1. `create` 带 `projectId` + `assigneeId: 'u2'`（mock `isMemberMock` 返回 true）→ `enqueueMock` 收到 `{ recipientId: 'u2', type: 'task_assigned', taskId: <生成 id>, dedupeKey: \`task_assigned:\${id}:\${baseRow.updatedAt.toISOString()}\`, data: { taskId: id, title: '写计划', actorId: 'u1' } }`。
  2. `create` 无负责人或负责人是创建者自身 → 不调用 `enqueueMock`。
  3. `update` 把负责人从 `null` 改为 `'u2'` → 入队一次 `task_assigned`；再次更新相同负责人或改为 `null` → 不入队；改为操作者 `'u1'`（创建者）→ 不入队。
  4. `enqueueMock.mockResolvedValue(false)`（模拟入队失败）时 `update` 仍返回更新后的 DTO 而不抛错。

修改 `apps/server/test/modules/comments/comment.service.test.ts`：

- 新增 `enqueueMock` 并作为第 4 个参数传入 `CommentService`；`beforeEach` 默认 `mockResolvedValue(true)`。
- 新增用例：
  1. 任务 `userId: 'u1'`, `assigneeId: 'u2'`，u3 评论（`getTaskMock` 返回该任务）→ 为 `u1`、`u2` 各入队一条 `task_commented`，`dedupeKey` 均为 `task_commented:${commentId}`，`data` 含 `{ taskId, title, commentId, actorId: 'u3' }`。
  2. 任务归属人即评论作者（`u1` 评论且 `assigneeId: null`）→ 不入队。
  3. 任务归属人 === 负责人且非评论作者 → 只入队一条（接收者去重）。
  4. `enqueueMock.mockResolvedValue(false)` 时 `create` 仍正常返回评论 DTO。

- [ ] **Step 4: 运行新增测试确认失败**

Run:

```bash
pnpm --filter @repo/server exec vitest run test/modules/notifications test/modules/tasks/task.service.test.ts test/modules/comments/comment.service.test.ts
```

Expected: FAIL（通知模块、处理器、服务构造签名尚未实现）。

- [ ] **Step 5: 实现通知持久化、投递 Worker 与任务 / 评论触发**

`notifications/notification.repository.ts`：`createIfNew` 使用 `db.insert(schema.notification).values(input).onConflictDoNothing().returning({ id: schema.notification.id })`，返回 `rows.length > 0`；`exists(userId, dedupeKey)` 按 `(userId, dedupeKey)` 查询返回布尔。

`notifications/notification.service.ts`：`create(payload)` 调 `repository.createIfNew({ id: uuidv7(), userId: payload.recipientId, type: payload.type, taskId: payload.taskId, data: payload.data, dedupeKey: payload.dedupeKey })`；`exists(userId, dedupeKey)` 透传仓储。

`notifications/notifications.module.ts`：`imports: [DatabaseModule]`，`providers: [NotificationRepository, NotificationService, NotificationJobRepository]`，`exports: [NotificationRepository, NotificationService, NotificationJobRepository]`。

`notifications/notification-relevance.ts`：导出 `isNotificationRelevant(payload, task)`，规则与 Review Focus / 设计决策 4 一致（`daily_summary` 要求 `taskId === null` 且直接 true；其余任务类型要求 `task` 非空且 `payload.taskId` 非空；`task_assigned` 校验当前 `assigneeId === recipientId`；`task_commented` 校验 `actorId !== recipientId` 且接收者为当前 `userId` 或 `assigneeId`；`task_due_soon` / `task_overdue` 校验 `status !== 'completed'` 且 `task.dueAt?.toISOString() === payload.data.dueAt`）。

`notifications/notification-job.repository.ts`：`findTaskState(taskId)` 从 `schema.task` 查询 `id / userId / assigneeId / status / dueAt`，匹配不到返回 `null`。

`notifications/notification.processor.ts`：实现 Interfaces 中签名；从 `./notification-queue.constants.js` 导入 `NOTIFICATION_QUEUE`、`NOTIFICATION_WORKER_OPTIONS`、`NOTIFICATION_JOB_NAMES`，从 `../jobs/jobs.constants.js` 导入 `JOB_TIMEOUT_MS`，从 `../jobs/job-timeout.js` 导入 `withJobTimeout`；`process(job)` 依次：`job.name !== NOTIFICATION_JOB_NAMES.SendNotification` → `UnrecoverableError`；`notificationJobPayloadSchema.safeParse(job.data)` 失败 → `UnrecoverableError`；按 `payload.taskId` 查询任务状态；`!isNotificationRelevant(...)` → `UnrecoverableError`（消息包含 `type`、`taskId`）；`await withJobTimeout(this.notifications.create(payload), JOB_TIMEOUT_MS, \`notification job \${job.id ?? 'unknown'}\`)`；返回 `false`时`logger.debug`记录跳过。附加`@OnWorkerEvent('failed')`方法记录`warn`日志（含`job.id`、`job.attemptsMade`、`job.opts.attempts`、`error.message`）。

`notifications/notification-queue.module.ts` 修改 enabled 分支：`imports` 增加 `NotificationsModule`，`providers` 增加 `NotificationProcessor`（`BullModule.registerQueue({ name: NOTIFICATION_QUEUE })`、`NotificationQueueService` 与 Token 导出保持不变；未配置 Redis 的空操作分支不变）。全局 `JobsModule` 不做修改。

`tasks/task.service.ts`：

- 构造参数追加 `@Inject(NOTIFICATION_ENQUEUER) private readonly notifications: NotificationEnqueuer`（从 `nestjs/common` 导入 `Inject`，从 `../notifications/notification-enqueuer.js` 导入 token 与接口，从 `../notifications/notification-job.schema.js` 按需导入类型）。
- `create` 在活动记录写入后：`if (row.assigneeId !== null && row.assigneeId !== userId)` 入队 `task_assigned`，`dedupeKey: \`task_assigned:\${row.id}:\${row.updatedAt.toISOString()}\``，`data: { taskId: row.id, title: row.title, actorId: userId }`。
- `update` 在活动记录写入后：`if (row.assigneeId !== null && row.assigneeId !== current.assigneeId && row.assigneeId !== userId)` 入队同样结构（使用更新后的 `row`）。

`comments/comment.service.ts`：

- 构造参数追加 `@Inject(NOTIFICATION_ENQUEUER) private readonly notifications: NotificationEnqueuer`（token / 接口从 `../notifications/notification-enqueuer.js` 导入，负载类型从 `../notifications/notification-job.schema.js` 按需导入）。
- `create` 在活动记录写入后：构造 `Set([task.userId, ...(task.assigneeId ? [task.assigneeId] : [])])`，删除 `userId` 后逐个 `enqueue({ recipientId, type: 'task_commented', taskId: task.id, dedupeKey: \`task_commented:\${created.id}\`, data: { taskId: task.id, title: task.title, commentId: created.id, actorId: userId } })`。

同步修改既有集成测试构造参数：`apps/server/test/integration/tasks.test.ts`、`projects.test.ts`、`task-cache.test.ts` 中所有 `new TaskService(...)` / `new CommentService(...)` 追加空入队器 `{ enqueue: async () => true } as unknown as NotificationEnqueuer`（可在各自文件顶部定义一个 `const notificationEnqueuer = { enqueue: async () => true } as unknown as NotificationEnqueuer` 复用，包括 `task-cache.test.ts` 中第二组 `disabledTaskService` 构造）。

- [ ] **Step 6: 编写通知端到端集成测试（真实 Postgres + 真实 Redis + 真实 Worker）**

创建 `apps/server/test/integration/notifications.test.ts`：

- 连接：`const databaseUrl = loadScopedTestDatabaseUrl('notifications')`；`createDatabase(databaseUrl)`；`loadTestRedisUrl(11)`；`connection = parseBullConnection(redisUrl)`；`queue = new Queue(NOTIFICATION_QUEUE, { connection })`；`worker = new Worker(NOTIFICATION_QUEUE, async (job) => processor.process(job), { connection: parseBullConnection(redisUrl), concurrency: 1 })`；`beforeAll` 重建库 + `migrate` + `await worker.waitUntilReady()` + 清理 `bull:` 前缀；`afterAll` 关闭 worker / queue / redis、删库。`NotificationQueueService`、`NotificationProcessor`、`NotificationJobRepository`、`NotificationService` 等从 `src/modules/notifications/...` 导入，`parseBullConnection` 从 `src/modules/jobs/bull-connection.js` 导入。
- 组合服务：`ActivityRepository`、`NotificationRepository`、`NotificationService`、`NotificationJobRepository`、`NotificationProcessor`、`NotificationQueueService`、禁用缓存的 `TaskCacheService`、`ProjectService`、`TaskService`（注入真实 `NotificationQueueService`）、`CommentService`。
- `beforeEach`：`TRUNCATE TABLE "notification", "activity", "comment", "task", "project_member", "project", "user" RESTART IDENTITY CASCADE`；插入 `u1` / `u2` / `u3`。
- 用例：
  1. **任务分配触发**：创建项目（u1 owner）并加入 u2；创建项目任务（owner u1，无负责人）；`taskService.update('u1', task.id, { assigneeId: 'u2' })`；`vi.waitFor` 查询 `schema.notification` 直到出现 `userId: 'u2', type: 'task_assigned'`，断言 `data` 含 `{ taskId, title, actorId: 'u1' }`、`dedupeKey` 为 `task_assigned:${task.id}:${updatedAt}` 且不存在 u1 的通知。
  2. **评论通知触发**：同上项目任务（owner u1、assignee u2）；`commentService.create('u2', task.id, { content: '进展如何' })` → 等待 u1 收到 `task_commented` 且 u2 没有；再 `commentService.create('u1', ...)` → u2 收到一条 `task_commented`。
  3. **重复投递幂等**：任务分配给 u2 后，直接构造相同 `NotificationJobPayload` 连续调用 `processor.process(job)` 两次（模拟 Worker 崩溃重投）；断言 `notification` 表中该 dedupeKey 仅 1 条，两次调用均 resolve。
  4. **队列端到端重复执行**：向队列 `queue.add(NOTIFICATION_JOB_NAMES.SendNotification, payload)` 两次（同一负载）；等待处理后仍只有 1 条通知。

Expected: 测试全部 PASS；若本地 Redis 未启动则提示先执行 `docker compose -f docker-compose.dev.yml up -d redis`。

- [ ] **Step 7: 运行测试与类型检查**

Run:

```bash
pnpm --filter @repo/db test
pnpm --filter @repo/server exec vitest run test/modules/notifications test/modules/jobs test/modules/tasks/task.service.test.ts test/modules/comments/comment.service.test.ts test/integration/notifications.test.ts test/integration/tasks.test.ts test/integration/projects.test.ts test/integration/task-cache.test.ts
pnpm --filter @repo/server typecheck
```

Expected: DB 测试（含新迁移表清单与迁移名）PASS；服务端上述单测与集成测试全部 PASS；typecheck 0 error。

- [ ] **Step 8: 格式化并提交（等待用户确认后执行）**

```bash
pnpm exec biome check --write packages/db packages/shared apps/server/src/modules/notifications apps/server/src/modules/tasks/task.service.ts apps/server/src/modules/comments/comment.service.ts apps/server/test/modules apps/server/test/integration
git add packages/db packages/shared apps/server/src/modules/notifications apps/server/src/modules/tasks/task.service.ts apps/server/src/modules/comments/comment.service.ts apps/server/test
git commit -m "feat: 实现异步通知与通知投递任务"
```

---

### Task 3: P5.2 / P5.4 定时任务（到期任务扫描提醒、每日摘要、调度器幂等注册与延迟补偿）

**Files:**

- Modify: `apps/server/src/modules/notifications/notification-job.repository.ts`
- Create: `apps/server/src/modules/schedules/due-task-scan.service.ts`
- Create: `apps/server/src/modules/schedules/daily-summary.service.ts`
- Create: `apps/server/src/modules/schedules/schedule.processor.ts`
- Create: `apps/server/src/modules/schedules/job-scheduler.service.ts`
- Create: `apps/server/src/modules/schedules/schedule-queue.module.ts`
- Modify: `apps/server/src/app.module.ts`（注册 `ScheduleQueueModule.register()`）
- Create: `apps/server/test/modules/schedules/due-task-scan.service.test.ts`
- Create: `apps/server/test/modules/schedules/daily-summary.service.test.ts`
- Create: `apps/server/test/modules/schedules/schedule.processor.test.ts`
- Create: `apps/server/test/modules/schedules/job-scheduler.service.test.ts`
- Create: `apps/server/test/integration/scheduled-jobs.test.ts`

**Interfaces:**

- Consumes: Task 1/2 的 `NotificationEnqueuer`、`NotificationJobPayload`、`NotificationService.exists`、`NotificationService.create`、`NotificationJobRepository.findTaskState`、Task 1 的通知队列常量 / 通用配置（`DEFAULT_JOB_OPTIONS`、`withJobTimeout`）与日程常量（`SCHEDULE_QUEUE`、`SCHEDULE_JOB_NAMES`、`SCHEDULER_IDS`、`SCHEDULED_JOB_TIMEOUT_MS` 等）、真实队列 / Worker 测试辅助
- Produces:
  - `DueTaskCandidate { id: string; userId: string; assigneeId: string | null; title: string; dueAt: Date }`
  - `UserOpenTaskSummary { userId: string; todo: number; inProgress: number; overdue: number }`
  - `NotificationJobRepository.findDueTaskCandidates(now: Date, options: { lookbackMs: number; aheadMs: number; limit: number }): Promise<DueTaskCandidate[]>`
  - `NotificationJobRepository.listUserOpenTaskSummaries(now: Date): Promise<UserOpenTaskSummary[]>`
  - `DueTaskScanService.run(now: Date): Promise<{ scanned: number; enqueued: number }>`（构造参数 `(repository, notifications: NotificationService, @Inject(NOTIFICATION_ENQUEUER) enqueuer)`）
  - `DailySummaryService.run(now: Date, date: string): Promise<{ users: number; enqueued: number }>`（构造参数同上）
  - `ScheduleProcessor extends WorkerHost`（`@Processor(SCHEDULE_QUEUE, { concurrency: 1 })`；构造参数 `(dueTaskScan: DueTaskScanService, dailySummary: DailySummaryService)`）
  - `JobSchedulerService implements OnApplicationBootstrap`（构造参数 `@InjectQueue(SCHEDULE_QUEUE) queue: Queue`）
  - `ScheduleQueueModule.register(): DynamicModule`（全局动态模块，条件注册 `SCHEDULE_QUEUE`、扫描 / 摘要服务、处理器与调度器；`REDIS_URL` 缺失时不注册队列与调度器）

- [ ] **Step 1: 写扫描、摘要、调度处理器与注册器单元测试（先失败）**

创建 `apps/server/test/modules/schedules/due-task-scan.service.test.ts`：

- 固定 `now = new Date('2026-12-19T12:00:00.000Z')`；mock `repository.findDueTaskCandidates`、`notifications.exists`、`enqueuer.enqueue`。
- 用例：
  1. 断言以 `{ lookbackMs: OVERDUE_LOOKBACK_MS, aheadMs: DUE_SOON_WINDOW_MS, limit: DUE_SCAN_BATCH_LIMIT }` 调用仓储；候选 1：`{ id: 't1', userId: 'u1', assigneeId: 'u2', title: '快到期', dueAt: new Date('2026-12-19T12:30:00.000Z') }` 生成 `task_due_soon`，`dedupeKey: 'task_due_soon:t1:2026-12-19T12:30:00.000Z'`，分别向 u1、u2 入队，`data: { taskId: 't1', title: '快到期', dueAt: '2026-12-19T12:30:00.000Z' }`；候选 2：`dueAt = 2026-12-19T10:00:00.000Z` 生成 `task_overdue`，`dedupeKey: 'task_overdue:t2:2026-12-19T10:00:00.000Z'`。
  2. 负责人与归属人相同 → 仅入队一次（接收者去重）。
  3. `notifications.exists` 返回 `true` 的通知跳过不入队；`exists` 收到 `(recipientId, dedupeKey)`。
  4. 返回 `{ scanned: 候选数, enqueued: 成功入队数 }`，`enqueue` 返回 `false` 不计入 `enqueued` 且不抛错。
  5. 边界：`dueAt === now` 视为 `task_overdue`。

创建 `apps/server/test/modules/schedules/daily-summary.service.test.ts`：

- mock 仓储返回 `[{ userId: 'u1', todo: 2, inProgress: 1, overdue: 1 }, { userId: 'u3', todo: 1, inProgress: 0, overdue: 0 }]`；调用 `run(new Date('2026-12-19T02:00:00.000Z'), '2026-12-19')`。
- 断言每用户入队一次：`{ recipientId: 'u1', type: 'daily_summary', taskId: null, dedupeKey: 'daily_summary:u1:2026-12-19', data: { date: '2026-12-19', summary: { todo: 2, inProgress: 1, overdue: 1 } } }`；`exists('u1', 'daily_summary:u1:2026-12-19')` 在入队前被调用；返回 `{ users: 2, enqueued: 2 }`；`exists` 为 true 或 `enqueue` 为 false 时计数与调用正确。

创建 `apps/server/test/modules/schedules/schedule.processor.test.ts`：

- mock `dueTaskScan.run`、`dailySummary.run`；构造 `Job` 最小对象 `{ id: 'j1', name, timestamp: Date.parse('2026-12-19T02:00:00.000Z'), data: {} }`。
- 用例：`name: SCHEDULE_JOB_NAMES.DueTaskScan` → 调用 `dueTaskScan.run(Date)` 一次；`name: SCHEDULE_JOB_NAMES.DailySummary` → 调用 `dailySummary.run(new Date('2026-12-19T02:00:00.000Z'), '2026-12-19')`；未知 job name → 抛 `UnrecoverableError`。

创建 `apps/server/test/modules/schedules/job-scheduler.service.test.ts`：

- mock `queue.upsertJobScheduler`；调用 `onApplicationBootstrap()` 两次：
  - 断言调用参数包括 `(SCHEDULER_IDS.DueTaskScan, { every: DUE_TASK_SCAN_INTERVAL_MS }, { name: SCHEDULE_JOB_NAMES.DueTaskScan, opts: DEFAULT_JOB_OPTIONS })` 与 `(SCHEDULER_IDS.DailySummary, { pattern: DAILY_SUMMARY_PATTERN, tz: DAILY_SUMMARY_TZ }, { name: SCHEDULE_JOB_NAMES.DailySummary, opts: DEFAULT_JOB_OPTIONS })`；
  - `upsertJobScheduler` reject 时 `onApplicationBootstrap` 仍 resolve（不阻断启动）。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/schedules/due-task-scan.service.test.ts test/modules/schedules/daily-summary.service.test.ts test/modules/schedules/schedule.processor.test.ts test/modules/schedules/job-scheduler.service.test.ts`

Expected: FAIL（对应文件不存在）。

- [ ] **Step 3: 实现扫描 / 摘要查询、服务、定时 Worker、注册器与日程队列模块**

`notifications/notification-job.repository.ts` 追加：

- `findDueTaskCandidates`：条件 `ne(status, 'completed')`、`isNotNull(dueAt)`、`gte(dueAt, now - lookbackMs)`、`lte(dueAt, now + aheadMs)`；按 `dueAt asc, id asc` 排序并 `limit`；select `id / userId / assigneeId / title / dueAt`，过滤掉 `dueAt === null` 的行并返回 `DueTaskCandidate[]`。
- `listUserOpenTaskSummaries`：在 `status != 'completed'` 下做两次分组统计后按 `userId` 合并（避免同一任务同时归属与分配给同一人导致重复计数）：
  1. 归属人维度：`group by task.userId`，字段 `todo = count(*) filter (where status = 'todo')::int`、`inProgress = count(*) filter (where status = 'in_progress')::int`、`overdue = count(*) filter (where dueAt is not null and dueAt < now)::int`。
  2. 负责人维度：额外条件 `assigneeId is not null and assigneeId != userId`，`group by task.assigneeId`，同样三个计数。
     合并为 `Map<userId, UserOpenTaskSummary>` 后按 `userId` 升序返回；数值使用 `Number(...)` 归一。

`schedules/due-task-scan.service.ts`：

```ts
async run(now: Date): Promise<{ scanned: number; enqueued: number }> {
  const candidates = await this.repository.findDueTaskCandidates(now, {
    lookbackMs: OVERDUE_LOOKBACK_MS,
    aheadMs: DUE_SOON_WINDOW_MS,
    limit: DUE_SCAN_BATCH_LIMIT,
  })
  let enqueued = 0
  for (const candidate of candidates) {
    const dueAt = candidate.dueAt.toISOString()
    const overdue = candidate.dueAt.getTime() <= now.getTime()
    const type = overdue ? 'task_overdue' : 'task_due_soon'
    const dedupeKey = `${type}:${candidate.id}:${dueAt}`
    const recipients =
      candidate.assigneeId && candidate.assigneeId !== candidate.userId
        ? [candidate.userId, candidate.assigneeId]
        : [candidate.userId]
    for (const recipientId of recipients) {
      if (await this.notifications.exists(recipientId, dedupeKey)) continue
      const ok = await this.enqueuer.enqueue({
        recipientId,
        type,
        taskId: candidate.id,
        dedupeKey,
        data: { taskId: candidate.id, title: candidate.title, dueAt },
      })
      if (ok) enqueued += 1
    }
  }
  return { scanned: candidates.length, enqueued }
}
```

`schedules/daily-summary.service.ts`：按 Interfaces 实现；每个 summary 构造 `dedupeKey = \`daily_summary:\${item.userId}:\${date}\``，`exists`为 true 跳过，否则入队`type: 'daily_summary', taskId: null, data: { date, summary: { todo, inProgress, overdue } }`；返回 `{ users: summaries.length, enqueued }`。

`schedules/schedule.processor.ts`：`@Processor(SCHEDULE_QUEUE, { concurrency: 1 })`；`process(job)` 中 `SCHEDULE_JOB_NAMES.DueTaskScan` → `withJobTimeout(this.dueTaskScan.run(new Date()), SCHEDULED_JOB_TIMEOUT_MS, ...)`；`SCHEDULE_JOB_NAMES.DailySummary` → 取 `const jobTime = new Date(job.timestamp)`，`date = jobTime.toISOString().slice(0, 10)`，`withJobTimeout(this.dailySummary.run(jobTime, date), SCHEDULED_JOB_TIMEOUT_MS, ...)`；其它名称抛 `UnrecoverableError`；附加 `@OnWorkerEvent('failed')` warn 日志（包含 job id / name / attemptsMade / error.message）。

`schedules/job-scheduler.service.ts`：

```ts
@Injectable()
export class JobSchedulerService implements OnApplicationBootstrap {
  private readonly logger = new Logger(JobSchedulerService.name)
  constructor(@InjectQueue(SCHEDULE_QUEUE) private readonly queue: Queue) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.queue.upsertJobScheduler(
        SCHEDULER_IDS.DueTaskScan,
        { every: DUE_TASK_SCAN_INTERVAL_MS },
        { name: SCHEDULE_JOB_NAMES.DueTaskScan, opts: DEFAULT_JOB_OPTIONS },
      )
      await this.queue.upsertJobScheduler(
        SCHEDULER_IDS.DailySummary,
        { pattern: DAILY_SUMMARY_PATTERN, tz: DAILY_SUMMARY_TZ },
        { name: SCHEDULE_JOB_NAMES.DailySummary, opts: DEFAULT_JOB_OPTIONS },
      )
      this.logger.log('定时任务调度器已注册')
    } catch (error) {
      // 调度器注册失败不阻断应用启动；扫描窗口（逾期回看 24h）可在恢复后补偿漏扫
      this.logger.warn(
        `定时任务调度器注册失败: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }
}
```

`schedules/schedule-queue.module.ts`（日程业务自注册队列）：

```ts
@Module({})
export class ScheduleQueueModule {
  static register(): DynamicModule {
    if (!env.REDIS_URL) {
      return { global: true, module: ScheduleQueueModule }
    }
    return {
      global: true,
      module: ScheduleQueueModule,
      imports: [BullModule.registerQueue({ name: SCHEDULE_QUEUE }), NotificationsModule],
      providers: [DueTaskScanService, DailySummaryService, ScheduleProcessor, JobSchedulerService],
    }
  }
}
```

`apps/server/src/app.module.ts`：`imports` 追加 `ScheduleQueueModule.register()`。导入对应关系：`DEFAULT_JOB_OPTIONS` 来自 `../jobs/jobs.constants.js`，`NOTIFICATION_ENQUEUER` / `NotificationJobPayload` / `NotificationService` / `NotificationJobRepository` 来自 `../notifications/...`，日程常量来自 `./schedule.constants.js`。

- [ ] **Step 4: 运行单元测试确认通过**

Run: `pnpm --filter @repo/server exec vitest run test/modules/schedules`

Expected: `schedules` 下全部单测 PASS。

- [ ] **Step 5: 编写定时任务集成测试（真实 DB + 真实 Redis 队列 / Worker / 调度器）**

创建 `apps/server/test/integration/scheduled-jobs.test.ts`（Postgres scope `schedule`；Redis DB 10）：

- 初始化为真实 `NotificationQueueService` + `NotificationProcessor` + Worker + `NotificationRepository` / `NotificationService` / `NotificationJobRepository` / `DueTaskScanService` / `DailySummaryService`；`beforeAll` 重建库 + 迁移 + `worker.waitUntilReady()` + 清理 `bull:` 前缀；`afterAll` 关闭 worker / queue / redis 并删库；`beforeEach` TRUNCATE `notification, activity, comment, task, project_member, project, user` CASCADE 并插入 `u1` / `u2` / `u3`。
- 固定 `now = new Date('2026-12-19T12:00:00.000Z')`。
- 用例：
  1. **到期扫描端到端与去重**：直接插入 3 条任务——t1（u1，`dueAt = 12:30`，todo）、t2（u2 owner，assignee u3，`dueAt = 10:00`，in_progress）、t3（u1，`dueAt = 12:30`，completed）。调用 `dueTaskScan.run(now)`：等待通知表中出现 t1 的 `task_due_soon`（u1 一条）、t2 的 `task_overdue`（u2、u3 各一条）；t3 无通知；总数 3。再次调用 `dueTaskScan.run(now)` 后等待短暂时间，通知总数仍为 3（`exists` 跳过，不重复入队）。
  2. **逾期补偿（延迟 / 重启）**：额外插入 t4（u1，`dueAt = now - 23h`，todo，处于 24h 回看窗口内）；调用 `dueTaskScan.run(now)` 后等待生成一条 `task_overdue`（`dedupeKey: task_overdue:t4:<iso>`）；插入 `dueAt = now - 25h` 的 t5 则不会被扫描。
  3. **负责人与归属人相同去重**：插入 t6（u2 owner 且 assignee u2，`dueAt = 12:30`）；扫描后等待 `task_due_soon` 通知，u2 仅 1 条。
  4. **每日摘要与幂等**：用真实 `ProjectService`/`TaskService`（或直接插入 project/project_member/task）准备：u1 自建 todo 任务、u1 自建 in_progress 逾期任务、u3 项目任务（assignee u1）todo。调用 `dailySummary.run(now, '2026-12-19')` 并等待通知：u1 一条 `daily_summary`，`data.summary` 为 `{ todo: 2, inProgress: 1, overdue: 1 }`；u3 一条 `daily_summary`，summary `{ todo: 1, inProgress: 0, overdue: 0 }`；u2 无摘要。再次调用同样参数后仍各只有 1 条（`dedupeKey: daily_summary:u1:2026-12-19`）。
  5. **调度器注册幂等（重启 / 多实例）**：构造真实 `Queue(SCHEDULE_QUEUE)` 与 `JobSchedulerService`，连续调用两次 `onApplicationBootstrap()`；断言 `(await queue.getJobSchedulers()).map((item) => item.key).sort()` 恰好为两个固定 `SCHEDULER_IDS` 值（长度 2，无重复；BullMQ 6 的 `getJobSchedulers()` 用 `key` 保存调度器 id，`id` 字段为空）；关闭 queue。

- [ ] **Step 6: 运行测试与类型检查**

Run:

```bash
pnpm --filter @repo/server exec vitest run test/modules/schedules test/modules/notifications test/integration/scheduled-jobs.test.ts
pnpm --filter @repo/server typecheck
```

Expected: 全部 PASS；typecheck 0 error。

- [ ] **Step 7: 格式化并提交（等待用户确认后执行）**

```bash
pnpm exec biome check --write apps/server/src/modules/schedules apps/server/src/modules/notifications apps/server/src/app.module.ts apps/server/test/modules/schedules apps/server/test/integration/scheduled-jobs.test.ts
git add apps/server/src/modules/schedules apps/server/src/modules/notifications apps/server/src/app.module.ts apps/server/test/modules/schedules apps/server/test/integration/scheduled-jobs.test.ts
git commit -m "feat: 实现到期提醒与每日摘要定时任务"
```

---

### Task 4: P5 整体验收与路线图同步

**Files:**

- Modify: `PROJECT_SPEC.md`（第 2.3、2.5、4、12 P5、14 P7.5、23、24 节及头部）

**Interfaces:**

- Consumes: Task 1–3 全部代码与测试
- Produces: 全仓质量门禁通过；`PROJECT_SPEC.md` 中 P5.1–P5.4 全部勾选并补充实现说明；下一阶段切换为 P6

- [ ] **Step 1: 运行全量质量门禁**

Run:

```bash
pnpm exec biome check --write .
pnpm lint
pnpm typecheck
pnpm build
pnpm test
```

Expected: Biome 0 error；全仓 typecheck / build 通过；`@repo/shared`、`@repo/db`、`@repo/server`（含新增 Redis 集成测试，需本地 `taskflow-postgres` 与 `taskflow-redis` 容器运行）、`@repo/web` 测试全部 PASS；不触碰开发库 `taskflow` 与开发 Redis DB 0。

- [ ] **Step 2: 端到端冒烟（确认队列与调度器真实工作、Redis 不可用时降级）**

1. 启动 `pnpm --filter @repo/server dev`，使用临时账号通过现有登录/项目/任务接口（或本地 web）创建一个项目、加入第二名成员，并创建一条项目任务后 `PATCH /api/tasks/:id` 将负责人分配给该成员。
2. 查询开发库 `notification` 表（`psql "$DATABASE_URL" -c "SELECT user_id, type, dedupe_key, data FROM notification ORDER BY created_at DESC LIMIT 5"`），确认出现 `task_assigned` 记录；`docker exec taskflow-redis redis-cli -n 0 --scan --pattern 'bull:taskflow-*'` 确认存在通知与调度队列的 key。
3. 调用一次评论接口，确认任务归属人收到 `task_commented` 通知（评论者本人不产生通知）。
4. 执行 `docker stop taskflow-redis`，随后创建/更新任务与评论：HTTP 请求应正常成功，服务端日志仅出现通知入队 warn（无 500、无请求挂起）；执行 `docker start taskflow-redis` 恢复。
5. 清理冒烟产生的临时数据（任务 / 评论 / 通知 / 项目成员 / 项目 / 临时用户），停止 dev 进程。

- [ ] **Step 3: 同步 `PROJECT_SPEC.md` 进度与勾选**

按文件当前内容更新：

1. 头部当前阶段改为：`> 当前阶段：P5 异步任务与消息处理已完成 → 下一阶段 P6 — 可靠性与并发控制。`，更新「最后更新」日期。
2. 第 2.5 节勾选 `BullMQ`、`后台 Worker`、`失败任务处理`。
3. 第 4 节阶段表：P5 状态改为 `已完成`；执行顺序说明更新为 P5 已完成、下一步 P6；第 4 节下方「P1.1 … P8.1–P8.5 已完成，下一步从 P5.1 开始」改为 P5 已完成、下一步从 P6 开始。
4. 第 12 节 P5：P5.1–P5.4 所有子项改为 `[x]`，补充实现说明：`bullmq` + `@nestjs/bullmq`、独立连接 `parseBullConnection`（`maxRetriesPerRequest: null`）、`REDIS_URL` 缺省时队列禁用、`taskflow-notifications` / `taskflow-schedules` 队列与 `NotificationProcessor` / `ScheduleProcessor`、通知表 `(user_id, dedupe_key)` 幂等与相关性校验、重试 3 次指数退避 / `UnrecoverableError` / 超时 30s / 60s / failed 保留排查、`upsertJobScheduler` 固定 id（`due-task-scan` 每 5 分钟 + 24h 回看 / `daily-summary` UTC 02:00）、入队失败降级与 Outbox 留待 P6.5；注明选择「异步通知 / 到期任务检查 / 任务摘要生成」三项、未实现「后台数据处理」和通知查询 API 的原因。
5. 第 14 节 P7.3 / P7.5：勾选「测试后台任务重试」「测试重复执行」，注明由 `jobs.test.ts` / `notifications.test.ts` / `scheduled-jobs.test.ts` 覆盖。
6. 第 23 节：`已完成` 追加 P5 条目（BullMQ 基础设施、异步通知、到期扫描与每日摘要、失败重试与幂等）；当前阶段改为 `## 当前阶段：P5 已完成，准备进入 P6`；「接下来的执行顺序」改为从 P6 开始（P6 → P9 → P10，P7 贯穿）。
7. 第 24 节：第六步改为 `第六步：深入解决事务、并发、幂等性和故障恢复问题（P6 下一步）。`，并将第五步标注 P5 已完成。
8. 第 2.5 / 18.7 节中如有通知表描述，补充实际 `notification` 表字段（`userId`、`type`、`taskId`、`data`、`dedupeKey`、`createdAt`），注明已读状态随通知查询 API 后续引入。

- [ ] **Step 4: 格式化文档并最终检查**

Run:

```bash
pnpm exec biome check --write PROJECT_SPEC.md docs/superpowers/plans/2026-12-19-p5-async-jobs.md
pnpm lint
```

Expected: 格式化成功，`pnpm lint` 0 error；`grep -n "P5.*待开始\|P5\.[1-4].*\[ \]" PROJECT_SPEC.md` 无残留未完成状态。

- [ ] **Step 5: 提交（等待用户确认后再执行）**

```bash
git add PROJECT_SPEC.md docs/superpowers/plans/2026-12-19-p5-async-jobs.md
git commit -m "docs: 完成 P5 异步任务与消息处理并同步开发进度"
```

---

## 执行顺序与依赖关系

1. Task 1 → Task 2 → Task 3 → Task 4 严格顺序执行：Task 2 依赖 Task 1 的 `NOTIFICATION_ENQUEUER`、队列生产者与 `NotificationJobPayload`；Task 3 依赖 Task 2 的 `NotificationService`、`NotificationJobRepository` 与通知队列；Task 4 依赖全部任务通过。
2. 每个任务完成后先等待用户审核再提交，不自行 `git commit`，不批量合并提交；新增依赖仅 `bullmq` 与 `@nestjs/bullmq`。
3. 若实现中发现 BullMQ 版本 API 差异（如 `upsertJobScheduler` 的 repeat 选项 `tz`、`getJobSchedulers` 返回结构），先同步修订本计划对应任务与 Interfaces 再继续实现，确保前后任务类型与行为一致；不得回退到已禁止的旧版 `@nestjs/bull` 或自定义 `cron`/`setInterval` 调度。
