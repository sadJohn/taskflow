# P6 可靠性与并发控制实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 完成 `PROJECT_SPEC.md` 中 P6.1–P6.5：为需要原子性的业务写路径加上数据库事务、用行锁解决任务并发更新与状态机不变量、为任务 / 项目创建引入 `Idempotency-Key` 幂等契约、为认证与敏感操作配置限流，并通过 Transactional Outbox 保证业务事务产生的通知事件不因入队失败丢失。

**Architecture:** 以「事务边界上移到 Service + Repository 接收 `DbExecutor`」实现原子性：任务创建 / 更新 / 删除与评论创建把业务行、活动记录（以及 Outbox 事件）放进同一个 Drizzle 事务，缓存失效与队列发布严格放在事务提交之后；任务更新在事务内用 `SELECT ... FOR UPDATE` 串行化同一任务并发写，重读最新状态后重新校验状态机与成员资格，冲突返回既有 409 / 400 / 404 语义。幂等通过 `idempotency_key` 表 `(user_id, scope, key)` 唯一约束与「幂等行与业务写入同事务」实现，并发同键请求由唯一索引阻塞等待，首请求失败回滚后重试可重新执行。限流分为两层：认证接口交由 Better Auth 内存限流（IP 维度），敏感业务操作由 Nest `RateLimitGuard` 按用户维度进程内固定窗口限流；不引入 Redis 分布式限流。通知事件改为写入 `notification_outbox` 后，事务提交后立即尝试发布并由定时任务周期兜底补发，利用现有通知 `(user_id, dedupe_key)` 唯一约束与相关性校验保证 at-least-once 投递、业务效果幂等。

**Tech Stack:** 现有 Monorepo 栈（TypeScript strict、NestJS 12 + NodeAdapter、Drizzle ORM + PostgreSQL、Zod 4、BullMQ + `@nestjs/bullmq`、Vitest、Biome、TanStack Query / Router、ky、i18next）；**不新增任何依赖**。

**Spec:** `/Users/wangty/Workspace/taskflow/PROJECT_SPEC.md` 第 13 节 P6、第 14 节 P7.5、第 18/19 节、第 23/24 节；工程规范见 `/Users/wangty/Workspace/taskflow/AGENTS.md`。

## Global Constraints

- 使用 `pnpm`，禁止 `npm` / `yarn`；**本阶段不新增任何依赖**，限流使用进程内存存储（Better Auth 默认 memory + 自写内存 Guard），不引入 Redis 分布式限流、不加 `rate-limiter-flexible` 等替代库。
- TypeScript `strict: true`、`noUncheckedIndexedAccess: true`，禁止 `any`；服务端运行时代码一律使用相对路径 + `.js` 后缀导入；跨包仅通过 `@repo/shared`、`@repo/db`（依赖方向：`apps/server → packages/db → packages/shared`）。
- 共享契约优先：`Idempotency-Key` header 常量、header 校验 schema、新增错误码与 `messageKey` 先定义在 `packages/shared`，服务端与前端共同消费；后端错误文案同时补齐 `apps/server/src/common/i18n/messages.ts` 的 `zh-CN` / `en-US`，前端可读文案补齐 `apps/web/src/i18n/locales/zh-CN.json` 与 `en-US.json`（`locales.test.ts` 校验 Key 一致）。
- 事务内禁止执行 Redis / 队列等外部网络请求：缓存版本递增、通知 Outbox 即时发布、旧的直接入队都必须在 `DatabaseTransactionService.run()` 返回之后执行；事务回调抛错时不得产生任何外部副作用。
- 并发控制不全局切换隔离级别（保持 PostgreSQL 默认 `READ COMMITTED`），只在必要处使用：任务更新 `SELECT ... FOR UPDATE` 行锁、通知已读 `WHERE read_at IS NULL` 条件更新、`project_member` 复合主键 `ON CONFLICT DO NOTHING`、`notification` `(user_id, dedupe_key)` 唯一约束；其余项目元数据部分更新按最后写入生效，不做额外锁。
- 幂等语义：同一用户、同一作用域、同一 `Idempotency-Key`：同请求体重放首次结果且不重复产生业务数据或外部副作用；请求体不同返回 409（`ErrorCode.IdempotencyKeyConflict` + `MessageKey.IdempotencyKeyConflict`）；并发同键只执行一次；业务执行失败事务回滚后同一 key 可重试。`Idempotency-Key` 为可选 HTTP Header，缺省时行为与现状一致（但仍走事务）。
- 限流响应：认证接口由 Better Auth 返回 `429`（无 our envelope，前端已有 `HTTP_429` 映射）；业务接口由 `RateLimitGuard` 抛 `BusinessException(ErrorCode.TooManyRequests, MessageKey.TooManyRequests, undefined, 429)` 并设置 `Retry-After` 响应头，走全局异常过滤器输出标准 `ApiResponse`。
- Outbox 评估结论（P6.5）：任务分配与评论事件属于「数据库提交成功后必须送达通知」的业务事件，Redis 不可用或进程在提交与入队之间崩溃会导致事件静默丢失，当前业务不接受该丢失，因此引入 Outbox。定时扫描 / 每日摘要仍由可重复调度任务直接入队（下次扫描 / 回看窗口可补偿，通知幂等键兜底），本期不迁移到 Outbox。
- 迁移走 Drizzle Kit 流程：修改 `packages/db/src/schema` → `pnpm --filter @repo/db db:generate` → 检查 SQL → `pnpm --filter @repo/db db:migrate` → 同步更新 `packages/db/test/database.test.ts`（表清单、迁移名、数量）与 `packages/db/test/migration-status.test.ts`（迁移名数组）中硬编码值。执行时记录实际生成的迁移目录名。
- 测试隔离：PostgreSQL 集成测试使用独立 `_test` scope（新增 `idempotency` → `taskflow_idempotency_test`、`outbox` → `taskflow_outbox_test`），禁止触碰开发库 `taskflow` 与开发 Redis DB 0；需要 Redis 的集成测试继续使用既有专用 DB 编号。
- 每个任务完成后执行 `pnpm exec biome check --write <files>`、对应 typecheck / 测试；按任务一个 Conventional Commits 提交，但**不自行执行 `git commit`**，等待用户审核通过后再提交。
- 注释只解释复杂规则、边界条件或非显而易见的 “Why”（如行锁串行化、幂等行与业务同事务、Outbox at-least-once 与去重、内存限流适用边界）。

## 关键设计决策（实现前必读）

1. **事务执行器与分层**：`packages/db` 导出 `DbTransaction = Parameters<Parameters<Database['transaction']>[0]>[0]` 与 `DbExecutor = Database | DbTransaction`（两者均继承 Drizzle `PgAsyncDatabase`，查询构造 API 一致）。新增 `DatabaseTransactionService.run<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T>` 作为 Service 层唯一事务入口；Repository 方法增加可选 `executor: DbExecutor = this.db` 参数，事务内传入 `tx`，事务外保持默认 `this.db`；`ProjectRepository.createWithOwner` 去掉内部 `db.transaction` 改为接受 `executor`，由 `ProjectService.create` 通过事务服务包裹，避免嵌套事务落到另一条连接。
2. **原子写路径清单**：任务创建 = `task` + `task_created` 活动（+ outbox）；任务更新 = `task` + `task_updated` 活动（+ outbox）；任务删除 = `task` 删除 + `task_deleted` 活动；评论创建 = `comment` + `comment_created` 活动（+ outbox）；项目创建 = `project` + owner `project_member`（既有语义，改为 Service 级事务）；成员移除 = 删除 `project_member` + 清空该项目内该用户负责任务（保持既有 Repository 事务）。缓存失效与通知发布全部在事务提交后执行。
3. **任务并发更新策略**：PostgreSQL 默认 `READ COMMITTED` 下「先读后写」存在 check-then-act 竞态（如请求 A 把 `todo → in_progress` 提交后，请求 B 基于旧 `todo` 校验通过再把状态写回 `todo`，绕过状态机）。`TaskService.update` 在事务内先 `findAccessibleByIdForUpdate`（`SELECT ... FOR UPDATE`）锁定任务行，再基于锁后最新行做归属、成员资格（复用同一 `tx` 查询 `project_member`）、负责人资格与 `canTransitionTaskStatus` 校验，然后更新并写活动。并发请求被串行化：后到请求看到最新状态，非法流转返回既有 409 `INVALID_TASK_STATUS_TRANSITION`，负责人不再是项目成员返回 400 `INVALID_TASK_ASSIGNEE`（`messageKey: task.error.assignee_not_member`），任务已删除 / 不可见返回 404；不同字段的并发部分更新各自只更新传入列，不会互相覆盖。
4. **幂等实现（单事务占位 + 唯一约束）**：`idempotency_key` 表字段 `id, user_id, scope, key, request_hash, response_data(jsonb, nullable), created_at`，唯一索引 `(user_id, scope, key)`。`IdempotencyService.execute` 在一个事务内：先 `INSERT ... ON CONFLICT DO NOTHING RETURNING id` 抢占键（并发同键的 INSERT 会被唯一索引阻塞到首事务提交 / 回滚）；抢到则执行 `run(tx)` 并把可序列化的响应 DTO 写回 `response_data` 后提交；未抢到则读取已提交行，`request_hash` 不同抛 409，相同返回 `response_data` 且 `replayed: true`，业务 Service 据此跳过缓存失效 / Outbox 发布等后置副作用。业务失败时整个事务（含幂等行）回滚，因此不会留下卡死的 processing 状态。请求哈希使用稳定键序 JSON 的 SHA-256。本期只覆盖「任务创建」「项目创建」；普通任务更新、评论创建不要求独立幂等键（任务与通知已有自身约束 / 去重）。
5. **限流设计**：认证接口配置 Better Auth 内置限流：`enabled: true`、`storage: 'memory'`、默认 `window: 10s / max: 100`，自定义规则 `POST /api/auth/sign-in/email` 60s / 5 次、`POST /api/auth/sign-up/email` 60s / 3 次；按 IP + path 计数（Better Auth 行为）。业务敏感操作使用 `@RateLimit({ name: 'project-member-add', limit: 10, windowMs: 60_000 })` + `RateLimitGuard`：在 `AuthGuard` 之后执行，按 `options.name + 当前用户 id` 固定窗口计数，超限设置 `Retry-After` 并抛 429 标准业务异常；桶 Map 超过 10_000 时惰性清理过期项。选择添加项目成员（按邮箱查用户，可被用于账号枚举与批量拉人）作为敏感操作限流示例。仅在多实例需要共享限流状态时再切换 Redis。
6. **Outbox 设计**：通知队列负载 schema 移到 `@repo/shared`（`notificationJobPayloadSchema` / `NotificationJobPayload`），服务端 `notification-job.schema.ts` 改为重导出保持既有 import 兼容。新增 `notification_outbox` 表（`id, payload jsonb, attempts int default 0, last_error text, published_at timestamptz nullable, created_at timestamptz`，索引 `(published_at, created_at)`）。`NotificationOutboxRepository` 放在 `NotificationsModule` 并导出；`NotificationOutboxService`（`stage(executor, payload)`、`publish(ids)`、`flushPending(limit=100)`）放在 `NotificationQueueModule` 并在 Redis 启用 / 未启用两个分支都提供与导出，避免 `NotificationsModule ↔ NotificationQueueModule` 循环依赖；未配置 Redis 时注入空操作 enqueuer，事件保留 pending 等待未来启用 Redis 后由 relay 补发。任务 / 评论在业务事务内调用 `stage(tx, payload)` 收集 outbox id，提交后调用 `publish(ids)` 立即尝试入队（失败仅记录 `attempts` / `last_error` 并保留 pending，不抛错）；`taskflow-schedules` 增加每 10s 的 `outbox-relay` 调度任务（固定 `schedulerId` 幂等，`ScheduleProcessor` 调用 `flushPending()`）兜底补发。多实例 / 重复发布产生的重复作业由既有通知唯一约束与投递前相关性校验消化，接受 at-least-once。
7. **测试策略**：事务提交 / 回滚 / 异常在服务层集成测试用「注入失败的活动 / Outbox 仓储」强制事务内抛错，断言业务行与活动 / Outbox 行均未落库且无外部副作用；并发更新用原始 `db.transaction` 持有行锁 / 未提交更新制造确定性交错，避免依赖随机 sleep 顺序；幂等并发用 deferred barrier 让两个 `execute` 同时进入并由唯一索引阻塞；Outbox 失败恢复用可控 fake enqueuer + `flushPending()` 验证 pending → published。

## Review Focus

- **并发状态机不变量**：两个请求先后更新同一任务（前一个把 `todo` 推进到 `in_progress`，后一个基于旧状态提交 `status: 'todo'`）时，后到请求必须阻塞等待并看到最新状态后返回 409，数据库最终状态不得倒退回 `todo`（Task 2 集成测试覆盖）。
- **事务回滚不泄漏外部副作用**：任务 / 评论事务内活动或 Outbox 写入抛错时，业务行不得留下，且缓存版本递增、Outbox 发布、通知入队均不得执行；提交前也不得执行（Task 1、3、6 单测与集成测试覆盖）。
- **幂等键冲突与并发重放**：同 key 同请求只执行一次业务且返回同一资源、后置副作用只发生一次；同 key 不同请求体返回 409 `IDEMPOTENCY_KEY_CONFLICT` 且不创建第二条数据；同 key 并发只有一个请求真正执行；首次失败回滚后同 key 可成功重试（Task 4 集成测试覆盖）。
- **Outbox 在入队失败 / 进程崩溃窗口不丢通知**：入队返回 false 或抛错时业务写成功且 outbox 行保持 pending，随后 `flushPending()` 能补发并标记 published；重复发布不会产生重复通知（Task 6 单测与集成测试覆盖）。
- **限流边界与隔离**：登录接口超过阈值返回 429；添加项目成员超过阈值返回标准 429 envelope 与 `Retry-After`，不同用户桶互不影响，窗口过期后恢复；未带限流元数据的路由不被 Guard 影响（Task 5 单测与配置测试覆盖）。

---

## File Structure（新增 / 修改总览）

```text
packages/shared/src/
  errors/error-codes.ts                 # Task 4/5：IdempotencyKeyConflict、TooManyRequests
  errors/message-keys.ts                # Task 4/5：对应 messageKey
  schemas/idempotency.ts                # Task 4：IDEMPOTENCY_KEY_HEADER、idempotencyKeySchema
  schemas/notification.ts               # Task 6：notificationJobPayloadSchema / NotificationJobPayload
  index.ts                              # Task 4：导出 idempotency schema
packages/db/src/
  client.ts                             # Task 1：DbTransaction / DbExecutor
  index.ts                              # Task 1：导出 DbExecutor / DbTransaction
  schema/idempotency.ts                 # Task 4：idempotency_key 表
  schema/notification-outbox.ts         # Task 6：notification_outbox 表
  schema/index.ts                       # Task 4/6：导出新表
  drizzle/<idempotency-migration>/      # Task 4：db:generate 生成
  drizzle/<outbox-migration>/           # Task 6：db:generate 生成
  test/database.test.ts                 # Task 4/6：表清单、迁移名、数量
  test/migration-status.test.ts         # Task 4/6：迁移名数组
apps/server/src/
  main.ts                               # Task 4/5：CORS allowedHeaders 增加 Idempotency-Key、exposedHeaders 增加 Retry-After
  common/i18n/messages.ts               # Task 4/5：中英文文案
  common/decorators/rate-limit.decorator.ts   # Task 5
  common/guards/rate-limit.guard.ts           # Task 5
  modules/database/database-transaction.service.ts # Task 1
  modules/database/database.module.ts          # Task 1：提供/导出事务服务
  modules/idempotency/
    idempotency.module.ts               # Task 4
    idempotency.repository.ts           # Task 4
    idempotency.service.ts              # Task 4
    request-hash.ts                     # Task 4
  modules/notifications/
    notifications.module.ts             # Task 6：提供/导出 NotificationOutboxRepository
    outbox/
      notification-outbox.repository.ts # Task 6
      notification-outbox.service.ts    # Task 6
    queue/notification-job.schema.ts    # Task 6：改为重导出 shared schema
    queue/notification-queue.module.ts  # Task 6：两个分支均提供/导出 OutboxService
  modules/schedules/
    schedule.constants.ts               # Task 6：OutboxRelay 作业与调度器常量
    schedule.processor.ts               # Task 6：outbox-relay 路由
    job-scheduler.service.ts            # Task 6：注册 outbox-relay 调度器
  modules/auth/auth-config.ts           # Task 5：resolveAuthRateLimitOptions
  modules/auth/auth.ts                  # Task 5：应用 rateLimit 配置
  modules/tasks/task.repository.ts      # Task 1/2：executor 参数、FOR UPDATE 查询
  modules/tasks/task.service.ts         # Task 1/2/4/6：事务、行锁、幂等、Outbox
  modules/tasks/task.controller.ts      # Task 4：Idempotency-Key header
  modules/tasks/task.module.ts          # Task 4：导入 IdempotencyModule
  modules/comments/comment.repository.ts # Task 3：executor 参数
  modules/comments/comment.service.ts   # Task 3/6：事务、Outbox
  modules/projects/project.repository.ts # Task 2/3：executor、createWithOwner 去内部事务
  modules/projects/project.service.ts   # Task 2/3/4：executor 透传、事务、幂等
  modules/projects/project.controller.ts # Task 4/5：Idempotency-Key、RateLimit
  modules/projects/project.module.ts    # Task 4/5：IdempotencyModule、RateLimitGuard
  modules/activities/activity.repository.ts # Task 1：executor 参数
apps/server/test/
  modules/tasks/task.service.test.ts    # Task 1/2/4/6
  modules/tasks/task.controller.test.ts # Task 4
  modules/comments/comment.service.test.ts # Task 3/6
  modules/projects/project.service.test.ts # Task 2/3/4
  modules/projects/project.controller.test.ts # Task 4
  modules/idempotency/request-hash.test.ts # Task 4
  modules/notifications/notification-outbox.service.test.ts # Task 6
  modules/schedules/schedule.processor.test.ts # Task 6
  modules/schedules/job-scheduler.service.test.ts # Task 6
  modules/auth/auth-config.test.ts      # Task 5
  common/guards/rate-limit.guard.test.ts # Task 5
  integration/tasks.test.ts             # Task 1/2/3/4/6
  integration/projects.test.ts          # Task 2/3/4/6
  integration/task-cache.test.ts        # Task 1/3/4/6
  integration/notifications.test.ts     # Task 1/3/4/6
  integration/notification-api.test.ts  # Task 2
  integration/idempotency.test.ts       # Task 4
  integration/notification-outbox.test.ts # Task 6
apps/web/src/
  lib/idempotency.ts                    # Task 4
  lib/api-client.ts                     # Task 5：429 fallback 文案
  features/tasks/task-api.ts            # Task 4
  features/tasks/task-hooks.ts          # Task 4
  features/tasks/components/task-form-dialog.tsx # Task 4
  features/projects/project-api.ts      # Task 4
  features/projects/project-hooks.ts    # Task 4
  features/projects/components/project-form-dialog.tsx # Task 4
  i18n/locales/zh-CN.json               # Task 4/5
  i18n/locales/en-US.json               # Task 4/5
apps/web/test/
  lib/idempotency.test.ts               # Task 4
  features/tasks/task-api.test.ts       # Task 4
  features/projects/project-api.test.ts # Task 4
PROJECT_SPEC.md                         # Task 7
```

---

### Task 1: 事务基础设施与任务写路径原子性（P6.1）

**Files:**

- Modify: `packages/db/src/client.ts`、`packages/db/src/index.ts`
- Create: `apps/server/src/modules/database/database-transaction.service.ts`
- Modify: `apps/server/src/modules/database/database.module.ts`
- Modify: `apps/server/src/modules/tasks/task.repository.ts`、`apps/server/src/modules/activities/activity.repository.ts`
- Modify: `apps/server/src/modules/tasks/task.service.ts`
- Modify: `apps/server/test/modules/tasks/task.service.test.ts`
- Modify: `apps/server/test/integration/tasks.test.ts`、`apps/server/test/integration/projects.test.ts`、`apps/server/test/integration/task-cache.test.ts`、`apps/server/test/integration/notifications.test.ts`

**Interfaces:**

- Consumes: `Database`、`schema.task`、`schema.activity`、现有 `TaskService` / `TaskRepository` / `ActivityRepository` / `TaskCacheService` / `NotificationEnqueuer`
- Produces:
  - `DbTransaction`、`DbExecutor`（`@repo/db`）
  - `DatabaseTransactionService.run<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T>`
  - `TaskRepository` 方法新增可选 `executor: DbExecutor = this.db`；`ActivityRepository.create(input, executor: DbExecutor = this.db)`
  - `TaskService` 构造函数：`(repository, projectService, activityRepository, taskCache, transactions, @Inject(NOTIFICATION_ENQUEUER) notifications)`
  - 任务 create / update / remove 三项写操作与活动记录同事务、缓存失效与入队均在提交后

- [ ] **Step 1: 导出事务执行器类型并新增事务服务**

`packages/db/src/client.ts` 在 `export type Database = ...` 后新增：

```ts
export type DbTransaction = Parameters<Parameters<Database['transaction']>[0]>[0]
export type DbExecutor = Database | DbTransaction
```

`packages/db/src/index.ts` 改为同时导出 `type DbExecutor, type DbTransaction`。

Create `apps/server/src/modules/database/database-transaction.service.ts`：

```ts
import { Inject, Injectable } from '@nestjs/common'
import type { Database, DbTransaction } from '@repo/db'
import { DATABASE } from './database.constants.js'

@Injectable()
export class DatabaseTransactionService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  run<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T> {
    return this.db.transaction(fn)
  }
}
```

`apps/server/src/modules/database/database.module.ts` 的 `providers` 增加 `DatabaseTransactionService`，`exports` 增加 `DatabaseTransactionService`（保留 `DATABASE`）。

- [ ] **Step 2: 修改仓储层接受事务执行器**

`apps/server/src/modules/tasks/task.repository.ts` 导入 `type DbExecutor`，把 `create`、`findAccessibleById`、`updateAccessible`、`deleteAccessible` 的 `this.db` 替换为参数 `executor: DbExecutor = this.db`，例如：

```ts
async create(input: CreateTaskRecord, executor: DbExecutor = this.db): Promise<TaskRow> {
  const [row] = await executor.insert(schema.task).values(input).returning()
  if (!row) {
    throw new Error('任务创建未返回记录')
  }
  return row
}
```

`updateAccessible(id, userId, patch, executor: DbExecutor = this.db)` 与 `deleteAccessible(id, userId, executor: DbExecutor = this.db)` 同样用 `executor` 代替 `this.db`。`listVisibleToUser` 不参与单任务写事务，保持 `this.db` 与 `visibleToUserCondition` 不变。

`apps/server/src/modules/activities/activity.repository.ts` 的 `create(input, executor: DbExecutor = this.db)` 使用 `executor.insert(schema.activity)...`。

- [ ] **Step 3: 重写 `TaskService` 三项写操作的事务边界**

导入 `type DbExecutor` 与 `DatabaseTransactionService`，构造函数在 `taskCache` 之后加入 `private readonly transactions: DatabaseTransactionService`（`notifications` 保持最后）。

`create`：校验仍在事务前（Task 2 将移入事务并使用同一 `tx`），随后：

```ts
const row = await this.transactions.run(async (tx) => {
  const created = await this.repository.create(
    {
      id: uuidv7(),
      userId,
      projectId,
      assigneeId,
      title: input.title,
      description: input.description ?? null,
      status: input.status,
      priority: input.priority,
      dueAt: input.dueAt ? new Date(input.dueAt) : null,
    },
    tx,
  )
  await this.activityRepository.create(
    {
      id: uuidv7(),
      projectId: created.projectId,
      taskId: created.id,
      actorId: userId,
      type: 'task_created',
      data: { taskId: created.id, title: created.title },
    },
    tx,
  )
  return created
})
await this.invalidateTaskCaches([userId], [row.projectId])
await this.enqueueTaskAssignedNotification(userId, row)
return toTaskDto(row)
```

`update`：把当前读取、校验、更新与 `task_updated` 活动写入放进同一个 `transactions.run`，事务返回 `{ current, row }`；提交后再执行 `invalidateTaskCaches([userId, current.userId], [current.projectId, row.projectId])` 与负责人变更通知入队。校验失败（非法状态、负责人不合法）在事务内抛 `BusinessException`，不写任何行、不触发后置副作用；`updateAccessible` 返回 `null` 时抛 404。`activity` 写入参数与现在一致但补上 `tx`。

`remove`：`findAccessibleById(id, userId, tx)`、`deleteAccessible(id, userId, tx)` 与 `task_deleted` 活动写入同事务；事务返回被删除的 `current`；提交后再 `invalidateTaskCaches([userId, current.userId], [current.projectId])`。删除时 `deleteAccessible` 返回 `false` 抛 404 且不写活动。

`list`、`get`、`listActivities` 只读路径不变。

- [ ] **Step 4: 更新单元测试并补充事务行为测试**

`apps/server/test/modules/tasks/task.service.test.ts`：

1. 构造事务桩：

```ts
const tx = { id: 'tx' } as unknown as DbTransaction
const transactions = {
  run: vi.fn(async (fn: (t: DbTransaction) => Promise<unknown>) => fn(tx)),
} as unknown as DatabaseTransactionService
```

把 `transactions` 作为第 5 个构造参数传入；所有现有仓储 / 活动断言补齐执行器参数（如 `expect(createMock).toHaveBeenCalledWith(expect.objectContaining({ ... }), tx)`、`expect(activityCreateMock).toHaveBeenCalledWith(expect.objectContaining({ ... }), tx)`）。

2. 新增用例：
   - 「create / update / remove 的业务写入与活动写入共享同一事务执行器」：分别断言 `createMock/updateAccessibleMock/deleteAccessibleMock` 与 `activityCreateMock` 均收到 `tx`。
   - 「事务内活动写入失败时不执行缓存失效与通知入队」：`activityCreateMock.mockRejectedValueOnce(new Error('activity failed'))`，`await expect(service.create(...)).rejects.toThrow('activity failed')`，断言 `invalidateUsersMock`、`enqueueMock` 未调用；`update` 同理。
   - 「外部副作用在事务完成后才执行」：给 `transactions.run` 一个 deferred promise，调用 `service.create` 后先断言 `enqueueMock` 未被调用，release 后 `await` 完成再断言入队一次。
   - 「非法状态流转不写活动与不触发副作用」：保持既有 409 断言并补充 `activityCreateMock` / `updateAccessibleMock` 未调用（`findAccessibleByIdForUpdate` 在 Task 2 引入后调整方法名）。

- [ ] **Step 5: 更新集成测试构造与事务回滚用例**

所有手工实例化 `TaskService` 的集成测试（`tasks.test.ts`、`projects.test.ts`、`task-cache.test.ts`、`notifications.test.ts`）在 `taskCache` 后传入 `new DatabaseTransactionService(db)`；现有的 `service.create/update/remove` 调用行为预期不变。

在 `apps/server/test/integration/tasks.test.ts` 新增回滚用例：

```ts
it('活动写入失败时事务回滚，任务与活动都不落库且不通知', async () => {
  let enqueueCalls = 0
  const failingActivity = {
    create: async () => {
      throw new Error('activity insert failed')
    },
    listByTask: activityRepository.listByTask,
  } as unknown as ActivityRepository
  const failingService = new TaskService(
    new TaskRepository(db),
    projectService,
    failingActivity,
    disabledTaskCache,
    new DatabaseTransactionService(db),
    { enqueue: async () => { enqueueCalls += 1; return true } } as unknown as NotificationEnqueuer,
  )

  await expect(
    failingService.create('u1', { title: '回滚任务', status: 'todo', priority: 'medium' }),
  ).rejects.toThrow('activity insert failed')

  expect(await db.select().from(schema.task)).toHaveLength(0)
  expect(await db.select().from(schema.activity)).toHaveLength(0)
  expect(enqueueCalls).toBe(0)
})
```

另加一条更新回滚用例：先正常创建任务，再用 `failingActivity` 调 `failingService.update('u1', task.id, { title: '不应生效' })`，断言 reject 后数据库任务标题保持原值、无 `task_updated` 活动。

Run:

```bash
pnpm --filter @repo/server test -- test/modules/tasks/task.service.test.ts test/integration/tasks.test.ts
```

Expected: PASS（其余集成测试同步更新构造后一并运行 `pnpm --filter @repo/server test -- test/integration/projects.test.ts test/integration/task-cache.test.ts test/integration/notifications.test.ts` 也应 PASS）。

- [ ] **Step 6: 格式化并提交（等待用户确认）**

```bash
pnpm exec biome check --write packages/db/src/client.ts packages/db/src/index.ts apps/server/src/modules/database apps/server/src/modules/tasks/task.repository.ts apps/server/src/modules/tasks/task.service.ts apps/server/src/modules/activities/activity.repository.ts apps/server/test/modules/tasks/task.service.test.ts apps/server/test/integration
pnpm --filter @repo/server typecheck
git add packages/db apps/server/src/modules/database apps/server/src/modules/tasks apps/server/src/modules/activities apps/server/test/modules/tasks apps/server/test/integration
git commit -m "feat: 为任务写路径引入数据库事务"
```

---

### Task 2: 任务并发更新控制（P6.2）

**Files:**

- Modify: `apps/server/src/modules/tasks/task.repository.ts`（新增 `findAccessibleByIdForUpdate`）
- Modify: `apps/server/src/modules/projects/project.repository.ts`（`findRole` 接受 executor）
- Modify: `apps/server/src/modules/projects/project.service.ts`（`assertMember` / `isMember` 接受 executor）
- Modify: `apps/server/src/modules/tasks/task.service.ts`（行锁、事务内校验）
- Modify: `apps/server/test/modules/tasks/task.service.test.ts`
- Modify: `apps/server/test/modules/projects/project.service.test.ts`
- Modify: `apps/server/test/integration/tasks.test.ts`、`apps/server/test/integration/projects.test.ts`、`apps/server/test/integration/notification-api.test.ts`

**Interfaces:**

- Consumes: Task 1 的 `DbExecutor`、`DatabaseTransactionService`、事务化仓储
- Produces:
  - `TaskRepository.findAccessibleByIdForUpdate(id: string, userId: string, executor: DbExecutor): Promise<TaskRow | null>`
  - `ProjectRepository.findRole(projectId, userId, executor: DbExecutor = this.db)`
  - `ProjectService.assertMember(projectId, userId, executor?: DbExecutor): Promise<ProjectRole>`
  - `ProjectService.isMember(projectId, userId, executor?: DbExecutor): Promise<boolean>`
  - `TaskService.update` 使用行锁串行化；`TaskService.create` 的成员 / 负责人校验也使用事务执行器

- [ ] **Step 1: 仓储与 ProjectService 透传事务执行器**

`TaskRepository` 新增：

```ts
async findAccessibleByIdForUpdate(
  id: string,
  userId: string,
  executor: DbExecutor,
): Promise<TaskRow | null> {
  const [row] = await executor
    .select()
    .from(schema.task)
    .where(and(eq(schema.task.id, id), this.visibleToUserCondition(userId)))
    .limit(1)
    .for('update')
  return row ?? null
}
```

注意 `visibleToUserCondition` 中 `this.db.select(...)` 子查询不访问外部数据，保留即可；若 Drizzle 对 `.limit(1).for('update')` 顺序报错则改为 `.for('update').limit(1)`（以类型检查与生成 SQL `LIMIT 1 FOR UPDATE` 为准）。

`ProjectRepository.findRole(projectId, userId, executor: DbExecutor = this.db)` 使用 `executor`。`ProjectService`：

```ts
async assertMember(projectId: string, userId: string, executor?: DbExecutor): Promise<ProjectRole> {
  const role = await this.repository.findRole(projectId, userId, executor)
  if (!role) {
    throw this.projectNotFound()
  }
  return role
}

async isMember(projectId: string, userId: string, executor?: DbExecutor): Promise<boolean> {
  return (await this.repository.findRole(projectId, userId, executor)) !== null
}
```

更新 `project.service.test.ts` 中既有 `findRoleMock` 断言，允许第三个参数 `undefined` 或 `tx`（使用 `toHaveBeenCalledWith(projectId, userId, undefined)` 或在测试桩中兼容）。

- [ ] **Step 2: 改造 `TaskService.update` 为事务内行锁更新**

`TaskService.update` 完整流程（替换 Task 1 的事务体）：

```ts
async update(userId: string, id: string, input: UpdateTaskInput): Promise<TaskDto> {
  const { current, row } = await this.transactions.run(async (tx) => {
    // 先锁定任务行，串行化同一任务的并发更新；后续校验基于锁后最新状态
    const current = await this.repository.findAccessibleByIdForUpdate(id, userId, tx)
    if (!current) {
      throw this.taskNotFound()
    }
    const projectChanged = input.projectId !== undefined && input.projectId !== current.projectId
    const nextProjectId = input.projectId === undefined ? current.projectId : input.projectId
    let nextAssigneeId =
      input.assigneeId === undefined ? current.assigneeId : input.assigneeId
    // 跨项目移动或移出项目时，原负责人可能已不属于目标项目，未显式指定则自动清空
    if (projectChanged && input.assigneeId === undefined) {
      nextAssigneeId = null
    }
    if (projectChanged && nextProjectId !== null) {
      await this.projectService.assertMember(nextProjectId, userId, tx)
    }
    await this.assertValidAssignee(nextProjectId, nextAssigneeId, tx)
    if (input.status !== undefined && !canTransitionTaskStatus(current.status, input.status)) {
      throw new BusinessException(
        ErrorCode.InvalidTaskStatusTransition,
        MessageKey.InvalidTaskStatusTransition,
        { from: current.status, to: input.status },
        HttpStatus.CONFLICT,
      )
    }
    const patch = toUpdateRecord(input)
    if (nextAssigneeId !== current.assigneeId) {
      patch.assigneeId = nextAssigneeId
    }
    const row = await this.repository.updateAccessible(id, userId, patch, tx)
    if (!row) {
      throw this.taskNotFound()
    }
    const changes = diffTaskChanges(current, patch, row)
    if (changes.length > 0) {
      await this.activityRepository.create(
        {
          id: uuidv7(),
          projectId: row.projectId,
          taskId: row.id,
          actorId: userId,
          type: 'task_updated',
          data: { taskId: row.id, title: row.title, changes },
        },
        tx,
      )
    }
    return { current, row }
  })

  await this.invalidateTaskCaches(
    [userId, current.userId],
    [current.projectId, row.projectId],
  )
  if (row.assigneeId !== current.assigneeId) {
    await this.enqueueTaskAssignedNotification(userId, row)
  }
  return toTaskDto(row)
}
```

`assertValidAssignee(projectId, assigneeId, executor?: DbExecutor)` 使用 `await this.projectService.isMember(projectId, assigneeId, executor)`。`create` 把 `assertMember` / `assertValidAssignee` 移入 `transactions.run` 回调并传入 `tx`，然后写任务与活动；这样创建时分配负责人也与成员移除并发保持一致。

并发冲突响应保持既有语义：后到请求在行锁释放后读到最新状态，非法状态流转 409 `INVALID_TASK_STATUS_TRANSITION`；目标项目成员资格 / 负责人资格失败 404 `PROJECT_NOT_FOUND` 或 400 `INVALID_TASK_ASSIGNEE`；任务被并发删除返回 404。`ProjectService.update` 等元数据部分更新不做额外锁（不同字段各自更新，最后写入生效）。

- [ ] **Step 3: 更新任务 / 项目单元测试**

`task.service.test.ts`：

- 仓储桩新增 `findAccessibleByIdForUpdate: findAccessibleByIdForUpdateMock`；所有 update 测试改为 mock 该方法返回值，现有 `findAccessibleByIdMock` 仅用于 `get/listActivities`。
- 断言 update 路径：`findAccessibleByIdForUpdateMock` 收到 `(id, userId, tx)`；`assertMemberMock` / `isMemberMock` 收到 `tx`；`updateAccessibleMock` 与 `activityCreateMock` 收到 `tx`。
- 新增用例：「非法状态流转在事务内抛出 409，且不调用 updateAccessible / 活动 / 缓存失效 / 通知入队」。
- 新增用例：「负责人不再属于项目时返回 400 且不更新」：`isMemberMock` 返回 false，断言 `updateAccessibleMock` 未调用。
- 调整 create 相关断言：`assertMemberMock` / `isMemberMock` 现收到 `tx`。

- [ ] **Step 4: 编写确定性并发集成测试**

在 `apps/server/test/integration/tasks.test.ts`：

1. **行锁阻止并发状态回退**（前一个事务模拟请求 A 提交 `todo → in_progress`）：

```ts
it('并发更新同一任务时后到请求基于最新状态校验，非法回退返回 409', async () => {
  const task = await service.create('u1', {
    title: '并发任务',
    status: 'todo',
    priority: 'medium',
  })

  let markUpdated!: () => void
  const updated = new Promise<void>((resolve) => {
    markUpdated = resolve
  })
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const firstRequest = db.transaction(async (tx) => {
    await tx
      .update(schema.task)
      .set({ status: 'in_progress' })
      .where(eq(schema.task.id, task.id))
    markUpdated()
    await gate
  })

  await updated
  const secondRequest = expect(
    service.update('u1', task.id, { status: 'todo' }),
  ).rejects.toMatchObject({
    code: ErrorCode.InvalidTaskStatusTransition,
    messageKey: MessageKey.InvalidTaskStatusTransition,
    status: HttpStatus.CONFLICT,
  })
  // 给第二个请求时间进入行锁等待
  await new Promise((resolve) => setTimeout(resolve, 100))
  release()
  await firstRequest
  await secondRequest

  const [row] = await db.select().from(schema.task).where(eq(schema.task.id, task.id))
  expect(row?.status).toBe('in_progress')
  const activities = await db
    .select()
    .from(schema.activity)
    .where(eq(schema.activity.taskId, task.id))
  expect(activities.filter((item) => item.type === 'task_updated')).toHaveLength(0)
})
```

2. **并发部分更新不互相覆盖**：

```ts
const created = await service.create('u1', {
  title: '原标题',
  status: 'todo',
  priority: 'medium',
})
await Promise.all([
  service.update('u1', created.id, { title: '并发新标题' }),
  service.update('u1', created.id, { priority: 'urgent' }),
])
await expect(service.get('u1', created.id)).resolves.toMatchObject({
  title: '并发新标题',
  priority: 'urgent',
})
```

3. **并发推进与无操作更新不破坏状态机**：

```ts
const created = await service.create('u1', {
  title: '状态并发',
  status: 'todo',
  priority: 'medium',
})
const results = await Promise.allSettled([
  service.update('u1', created.id, { status: 'in_progress' }),
  service.update('u1', created.id, { status: 'in_progress' }),
])
expect(results.filter((item) => item.status === 'fulfilled').length).toBeGreaterThanOrEqual(1)
await expect(service.get('u1', created.id)).resolves.toMatchObject({ status: 'in_progress' })
```

（若两个 `todo → in_progress` 并发，行锁下两个都合法，均成功且最终 `in_progress`；该用例验证无 500 且最终状态正确。）

4. **成员移除与任务分配并发时保持「负责人必须是项目成员」不变量**：

```ts
it('并发移除成员与分配任务后不会留下非成员负责人', async () => {
  const project = await projectService.create(
    'u1',
    createProjectSchema.parse({ name: '并发移除项目' }),
  )
  await projectService.addMember('u1', project.id, { email: 'u2@example.com' })
  const task = await service.create('u1', {
    title: '并发分配任务',
    status: 'todo',
    priority: 'medium',
    projectId: project.id,
  })

  await Promise.allSettled([
    projectService.removeMember('u1', project.id, 'u2'),
    service.update('u1', task.id, { assigneeId: 'u2' }),
  ])

  const [finalTask] = await db.select().from(schema.task).where(eq(schema.task.id, task.id))
  expect(finalTask?.assigneeId).toBeNull()
  const members = await db
    .select()
    .from(schema.projectMember)
    .where(
      and(
        eq(schema.projectMember.projectId, project.id),
        eq(schema.projectMember.userId, 'u2'),
      ),
    )
  expect(members).toHaveLength(0)
})
```

无论两事务交错顺序如何：若成员移除已提交则任务更新校验失败（400 `ErrorCode.InvalidTaskAssignee` / `MessageKey.TaskAssigneeNotMember`）；若任务更新先提交，成员移除事务内的「清空该项目内该用户负责任务」语句会在行锁释放后把 `assigneeId` 置空，最终不变量始终成立。另保留一条非并发用例断言成员被移除后再分配该用户返回 400 `ErrorCode.InvalidTaskAssignee` / `MessageKey.TaskAssigneeNotMember`。

在 `apps/server/test/integration/projects.test.ts` 增加并发重复添加成员用例：

```ts
it('并发重复添加同一成员只有一次成功，另一次返回 409', async () => {
  const project = await service.create('u1', createProjectSchema.parse({ name: '并发成员项目' }))
  const results = await Promise.allSettled([
    service.addMember('u1', project.id, { email: 'u2@example.com' }),
    service.addMember('u1', project.id, { email: 'u2@example.com' }),
  ])
  expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(1)
  const rejected = results.find((item) => item.status === 'rejected')
  expect(rejected).toMatchObject({
    status: 'rejected',
    reason: { code: ErrorCode.ProjectMemberExists, status: HttpStatus.CONFLICT },
  })
  const members = await db
    .select()
    .from(schema.projectMember)
    .where(eq(schema.projectMember.projectId, project.id))
  expect(members.filter((item) => item.userId === 'u2')).toHaveLength(1)
})
```

在 `apps/server/test/integration/notification-api.test.ts` 增加并发标记已读用例：同一未读通知 `Promise.all([service.markRead('u1', 'n1'), service.markRead('u1', 'n1')])`，断言两个返回 `readAt` 相同且数据库只有一次写入结果。

- [ ] **Step 5: 运行测试与格式化**

Run:

```bash
pnpm --filter @repo/server test -- test/modules/tasks/task.service.test.ts test/modules/projects/project.service.test.ts test/integration/tasks.test.ts test/integration/projects.test.ts test/integration/notification-api.test.ts
pnpm exec biome check --write apps/server/src/modules/tasks apps/server/src/modules/projects apps/server/test/modules/tasks apps/server/test/modules/projects apps/server/test/integration
```

Expected: PASS。

- [ ] **Step 6: 提交（等待用户确认）**

```bash
git add apps/server/src/modules/tasks apps/server/src/modules/projects apps/server/test/modules/tasks apps/server/test/modules/projects apps/server/test/integration
git commit -m "feat: 任务更新使用行锁与事务内校验防止并发覆盖"
```

---

### Task 3: 评论与项目写入事务边界（P6.1）

**Files:**

- Modify: `apps/server/src/modules/comments/comment.repository.ts`、`apps/server/src/modules/comments/comment.service.ts`
- Modify: `apps/server/src/modules/projects/project.repository.ts`、`apps/server/src/modules/projects/project.service.ts`
- Modify: `apps/server/test/modules/comments/comment.service.test.ts`
- Modify: `apps/server/test/modules/projects/project.service.test.ts`
- Modify: `apps/server/test/integration/tasks.test.ts`、`apps/server/test/integration/projects.test.ts`、`apps/server/test/integration/notifications.test.ts`

**Interfaces:**

- Consumes: Task 1 的 `DbExecutor` / `DatabaseTransactionService`，Task 2 的 `ProjectService` 方法
- Produces:
  - `CommentRepository.create(input, executor: DbExecutor = this.db)`、`findWithAuthorById(id, executor: DbExecutor = this.db)`
  - `CommentService` 构造函数：`(taskService, repository, activityRepository, transactions, notifications)`
  - `ProjectRepository.createWithOwner(input, executor: DbExecutor = this.db)`（不再内部开启事务）
  - `ProjectService` 构造函数：`(repository, memberRepository, activityRepository, taskCache, transactions)`

- [ ] **Step 1: 评论写入与活动记录同事务**

`CommentRepository.create`、`findWithAuthorById` 接受 `executor: DbExecutor = this.db` 并用 `executor` 执行查询。

`CommentService` 构造函数在 `activityRepository` 后加入 `private readonly transactions: DatabaseTransactionService`，再保留 `@Inject(NOTIFICATION_ENQUEUER)`。`create` 改为：

```ts
async create(userId: string, taskId: string, input: CreateCommentInput): Promise<CommentDto> {
  const task = await this.taskService.get(userId, taskId)
  const row = await this.transactions.run(async (tx) => {
    const created = await this.repository.create(
      {
        id: uuidv7(),
        taskId: task.id,
        authorId: userId,
        content: input.content,
      },
      tx,
    )
    const row = await this.repository.findWithAuthorById(created.id, tx)
    if (!row) {
      throw new Error('评论读取未返回记录')
    }
    await this.activityRepository.create(
      {
        id: uuidv7(),
        projectId: task.projectId,
        taskId: task.id,
        actorId: userId,
        type: 'comment_created',
        data: {
          taskId: task.id,
          title: task.title,
          commentId: created.id,
        },
      },
      tx,
    )
    return row
  })

  // 事务提交后再执行通知入队，避免在事务中做网络请求
  const recipients = new Set([task.userId, ...(task.assigneeId ? [task.assigneeId] : [])])
  recipients.delete(userId)
  for (const recipientId of recipients) {
    await this.notifications.enqueue({
      recipientId,
      type: 'task_commented',
      taskId: task.id,
      dedupeKey: `task_commented:${row.id}`,
      data: {
        taskId: task.id,
        title: task.title,
        commentId: row.id,
        actorId: userId,
      },
    })
  }
  return toCommentDto(row)
}
```

（注意 `dedupeKey` / `data.commentId` 仍使用 `row.id`，与既有通知幂等键一致。）

- [ ] **Step 2: 项目创建事务边界上移到 Service**

`ProjectRepository.createWithOwner(input, executor: DbExecutor = this.db)` 去掉内部 `this.db.transaction(...)`：直接用 `executor.insert(schema.project)...` 与 `executor.insert(schema.projectMember)...`，保持两个「未返回记录」的 Error 语义。

`ProjectService` 构造函数在 `taskCache` 后加入 `private readonly transactions: DatabaseTransactionService`。`create`：

```ts
async create(userId: string, input: CreateProjectInput): Promise<ProjectDto> {
  return this.transactions.run(async (tx) => {
    const row = await this.repository.createWithOwner(
      {
        id: uuidv7(),
        ownerId: userId,
        name: input.name.trim(),
        description: input.description ?? null,
        status: input.status,
      },
      tx,
    )
    return toProjectDto({ ...row, role: 'owner' })
  })
}
```

`ProjectService.removeMember` 继续使用 `ProjectMemberRepository.removeMember` 内部事务（成员删除 + 清空负责人），不重复嵌套事务。

- [ ] **Step 3: 更新评论 / 项目单元测试**

`comment.service.test.ts` 加入事务桩（同 Task 1 模式）并传入构造函数；断言 `create` / `findWithAuthorById` / `activityCreate` 均收到 `tx`；新增：
- 「活动写入失败时评论事务回滚、不通知入队」：`activityCreateMock.mockRejectedValueOnce(...)`，`expect(service.create(...)).rejects...`，断言 `enqueueMock` 未调用。
- 「通知入队在事务完成后执行」：deferred `transactions.run`，提交前 `enqueueMock` 未调用，resolve 后调用一次（两位接收者则两次）。

`project.service.test.ts` 加入事务桩并传入构造函数；`create` 测试断言 `createWithOwnerMock` 第二个参数为 `tx`；新增「`transactions.run` 抛错时不返回 DTO」或「`createWithOwner` 抛错时错误透传」用例。

- [ ] **Step 4: 集成测试更新与回滚验证**

更新 `tasks.test.ts`、`projects.test.ts`、`notifications.test.ts` 中 `ProjectService` 与 `CommentService` 构造参数（加入 `new DatabaseTransactionService(db)`）。

在 `tasks.test.ts` 新增评论回滚用例：

```ts
it('评论活动写入失败时评论与活动都不落库且不发送通知', async () => {
  const task = await service.create('u1', {
    title: '评论回滚任务',
    status: 'todo',
    priority: 'medium',
  })
  let enqueueCalls = 0
  const failingCommentActivity = {
    create: async () => {
      throw new Error('activity insert failed')
    },
    listByTask: activityRepository.listByTask,
    listByProject: activityRepository.listByProject,
  } as unknown as ActivityRepository
  const failingCommentService = new CommentService(
    service,
    new CommentRepository(db),
    failingCommentActivity,
    new DatabaseTransactionService(db),
    { enqueue: async () => { enqueueCalls += 1; return true } } as unknown as NotificationEnqueuer,
  )

  await expect(
    failingCommentService.create('u2', task.id, { content: '回滚评论' }),
  ).rejects.toThrow('activity insert failed')
  expect(await db.select().from(schema.comment)).toHaveLength(0)
  expect(await db.select().from(schema.activity).where(eq(schema.activity.type, 'comment_created'))).toHaveLength(0)
  expect(enqueueCalls).toBe(0)
})
```

（需在文件头导入 `CommentService`、`CommentRepository`；检查 `CommentRepository` 是否已导入。）

Run:

```bash
pnpm --filter @repo/server test -- test/modules/comments/comment.service.test.ts test/modules/projects/project.service.test.ts test/integration/tasks.test.ts test/integration/projects.test.ts test/integration/notifications.test.ts
pnpm exec biome check --write apps/server/src/modules/comments apps/server/src/modules/projects apps/server/test/modules/comments apps/server/test/modules/projects apps/server/test/integration
```

Expected: PASS。

- [ ] **Step 5: 提交（等待用户确认）**

```bash
git add apps/server/src/modules/comments apps/server/src/modules/projects apps/server/test/modules/comments apps/server/test/modules/projects apps/server/test/integration
git commit -m "feat: 评论与项目写入纳入事务边界"
```

---

### Task 4: 幂等创建：任务与项目（P6.3）

**Files:**

- Create: `packages/shared/src/schemas/idempotency.ts`
- Modify: `packages/shared/src/errors/error-codes.ts`、`packages/shared/src/errors/message-keys.ts`、`packages/shared/src/index.ts`
- Create: `packages/shared/test/schemas/idempotency.test.ts`
- Create: `packages/db/src/schema/idempotency.ts`
- Modify: `packages/db/src/schema/index.ts`
- Create: `packages/db/drizzle/<idempotency-migration>/`（`db:generate` 生成）
- Modify: `packages/db/test/database.test.ts`、`packages/db/test/migration-status.test.ts`
- Modify: `apps/server/src/common/i18n/messages.ts`
- Create: `apps/server/src/modules/idempotency/idempotency.repository.ts`、`request-hash.ts`、`idempotency.service.ts`、`idempotency.module.ts`
- Modify: `apps/server/src/modules/tasks/task.service.ts`、`task.controller.ts`、`task.module.ts`
- Modify: `apps/server/src/modules/projects/project.service.ts`、`project.controller.ts`、`project.module.ts`
- Modify: `apps/server/src/main.ts`
- Create/modify tests: `apps/server/test/modules/idempotency/request-hash.test.ts`、`apps/server/test/integration/idempotency.test.ts`、`apps/server/test/modules/tasks/task.controller.test.ts`、`apps/server/test/modules/projects/project.controller.test.ts`、以及所有构造 `TaskService` / `ProjectService` 的测试
- Create: `apps/web/src/lib/idempotency.ts`、`apps/web/test/lib/idempotency.test.ts`
- Modify: `apps/web/src/features/tasks/task-api.ts`、`task-hooks.ts`、`components/task-form-dialog.tsx`
- Modify: `apps/web/src/features/projects/project-api.ts`、`project-hooks.ts`、`components/project-form-dialog.tsx`
- Modify: `apps/web/test/features/tasks/task-api.test.ts`、`apps/web/test/features/projects/project-api.test.ts`
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`en-US.json`

**Interfaces:**

- Consumes: Task 1/2/3 的事务化 Service 与 `DbExecutor`；`DatabaseTransactionService`
- Produces:
  - `IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key'`、`IDEMPOTENCY_KEY_MAX_LENGTH = 128`、`idempotencyKeySchema`
  - `ErrorCode.IdempotencyKeyConflict = 'IDEMPOTENCY_KEY_CONFLICT'`、`MessageKey.IdempotencyKeyConflict = 'idempotency.error.key_conflict'`
  - `schema.idempotencyKey` 表 `idempotency_key`
  - `IdempotencyRepository.insertIfAbsent(input, executor)` / `findByKey(userId, scope, key, executor)` / `saveResponse(id, responseData, executor)`
  - `hashIdempotencyRequest(request: unknown): string`
  - `IdempotencyService.execute<T>(params): Promise<{ value: T; replayed: boolean }>`
  - `IdempotencyModule`
  - `TaskService.create(userId, input, idempotencyKey?: string)`（构造函数在 `transactions` 后加入 `idempotency`）
  - `ProjectService.create(userId, input, idempotencyKey?: string)`（构造函数在 `transactions` 后加入 `idempotency`）
  - 前端 `resolveIdempotencyKey(previous, fingerprint)` 与创建 API 支持发送 `Idempotency-Key`

- [ ] **Step 1: 共享契约与错误码**

Create `packages/shared/src/schemas/idempotency.ts`：

```ts
import { z } from 'zod'

export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key'
export const IDEMPOTENCY_KEY_MAX_LENGTH = 128

// 只接受可见 ASCII 非空白字符，避免 Header 中的空白 / 控制字符进入唯一键
export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(IDEMPOTENCY_KEY_MAX_LENGTH)
  .regex(/^[\x21-\x7E]+$/)
```

`packages/shared/src/errors/error-codes.ts` 增加 `IdempotencyKeyConflict: 'IDEMPOTENCY_KEY_CONFLICT'`；`message-keys.ts` 增加 `IdempotencyKeyConflict: 'idempotency.error.key_conflict'`；`apps/server/src/common/i18n/messages.ts` 增加：

- `zh-CN`：`'idempotency.error.key_conflict': '幂等键已被使用且请求内容不一致'`
- `en-US`：`'idempotency.error.key_conflict': 'The idempotency key was already used with a different request'`

`apps/web/src/i18n/locales/zh-CN.json` / `en-US.json` 增加相同 Key 的前端兜底文案（`请求内容不一致，请刷新后重试` / `Request content changed, please refresh and retry`），确保 `locales.test.ts` 通过。

Create `packages/shared/test/schemas/idempotency.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import {
  IDEMPOTENCY_KEY_MAX_LENGTH,
  idempotencyKeySchema,
} from '../../src/schemas/idempotency.js'

describe('idempotencyKeySchema', () => {
  it('接受 UUID 并去除首尾空白', () => {
    expect(idempotencyKeySchema.parse('  550e8400-e29b-41d4-a716-446655440000  ')).toBe(
      '550e8400-e29b-41d4-a716-446655440000',
    )
  })

  it('拒绝空值、超长与非可见 ASCII', () => {
    expect(idempotencyKeySchema.safeParse('').success).toBe(false)
    expect(idempotencyKeySchema.safeParse('   ').success).toBe(false)
    expect(
      idempotencyKeySchema.safeParse('a'.repeat(IDEMPOTENCY_KEY_MAX_LENGTH + 1)).success,
    ).toBe(false)
    expect(idempotencyKeySchema.safeParse('a b').success).toBe(false)
    expect(idempotencyKeySchema.safeParse('a\nb').success).toBe(false)
  })
})
```

`packages/shared/src/index.ts` 增加 `export * from './schemas/idempotency.js'`。

Run: `pnpm --filter @repo/shared test -- test/schemas/idempotency.test.ts`（Expected: PASS）。

- [ ] **Step 2: 数据库表与迁移**

Create `packages/db/src/schema/idempotency.ts`：

```ts
import { index, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'
import { user } from './auth.js'

export const idempotencyKey = pgTable(
  'idempotency_key',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    // 业务作用域（如 task.create / project.create），与 userId、key 共同定位幂等记录
    scope: text('scope').notNull(),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    responseData: jsonb('response_data'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // 同一用户同一作用域同一幂等键只允许一条记录，并发提交由唯一索引串行化
    uniqueIndex('idempotency_key_user_scope_key_uidx').on(
      table.userId,
      table.scope,
      table.key,
    ),
    index('idempotency_key_created_at_idx').on(table.createdAt),
  ],
)
```

`packages/db/src/schema/index.ts` 增加 `export * from './idempotency.js'`。

Run:

```bash
pnpm --filter @repo/db db:generate
pnpm --filter @repo/db db:migrate
```

检查生成 SQL 包含 `CREATE TABLE "idempotency_key"`、唯一索引与外键，记录迁移目录名 `<idempotency-migration>`。同步测试硬编码值：

- `packages/db/test/database.test.ts`：表清单按字母序加入 `'idempotency_key'`；`toContain` 迁移名增加 `<idempotency-migration>`；`toHaveLength(8)` 改为 `9`。
- `packages/db/test/migration-status.test.ts`：`migrationNames` 数组末尾加入 `<idempotency-migration>`。

Run: `pnpm --filter @repo/db test`（Expected: PASS）。

- [ ] **Step 3: 服务端幂等仓储 / 哈希 / 服务 / 模块**

`apps/server/src/modules/idempotency/request-hash.ts`：

```ts
import { createHash } from 'node:crypto'

// 稳定键序序列化，保证对象属性顺序不同但语义相同的请求得到同一哈希
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null'
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
  return `{${entries
    .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
    .join(',')}}`
}

export function hashIdempotencyRequest(request: unknown): string {
  return createHash('sha256').update(canonicalJson(request)).digest('hex')
}
```

`idempotency.repository.ts`：

```ts
import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import { and, eq } from 'drizzle-orm'
import { DATABASE } from '../database/database.constants.js'

export type IdempotencyKeyRow = typeof schema.idempotencyKey.$inferSelect

export interface CreateIdempotencyRecord {
  id: string
  userId: string
  scope: string
  key: string
  requestHash: string
}

@Injectable()
export class IdempotencyRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async insertIfAbsent(input: CreateIdempotencyRecord, executor: DbExecutor): Promise<boolean> {
    const rows = await executor
      .insert(schema.idempotencyKey)
      .values(input)
      .onConflictDoNothing()
      .returning({ id: schema.idempotencyKey.id })
    return rows.length > 0
  }

  async findByKey(
    userId: string,
    scope: string,
    key: string,
    executor: DbExecutor,
  ): Promise<IdempotencyKeyRow | null> {
    const [row] = await executor
      .select()
      .from(schema.idempotencyKey)
      .where(
        and(
          eq(schema.idempotencyKey.userId, userId),
          eq(schema.idempotencyKey.scope, scope),
          eq(schema.idempotencyKey.key, key),
        ),
      )
      .limit(1)
    return row ?? null
  }

  async saveResponse(id: string, responseData: unknown, executor: DbExecutor): Promise<void> {
    const [row] = await executor
      .update(schema.idempotencyKey)
      .set({ responseData })
      .where(eq(schema.idempotencyKey.id, id))
      .returning({ id: schema.idempotencyKey.id })
    if (!row) {
      throw new Error('幂等记录保存响应未返回记录')
    }
  }
}
```

`idempotency.service.ts`：

```ts
import { HttpStatus, Injectable } from '@nestjs/common'
import { ErrorCode, MessageKey } from '@repo/shared'
import type { DbExecutor } from '@repo/db'
import { uuidv7 } from 'uuidv7'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { DatabaseTransactionService } from '../database/database-transaction.service.js'
import { IdempotencyRepository } from './idempotency.repository.js'
import { hashIdempotencyRequest } from './request-hash.js'

export const IDEMPOTENCY_SCOPES = {
  TaskCreate: 'task.create',
  ProjectCreate: 'project.create',
} as const

export type IdempotencyScope = (typeof IDEMPOTENCY_SCOPES)[keyof typeof IDEMPOTENCY_SCOPES]

export interface IdempotencyExecuteParams<T> {
  userId: string
  scope: IdempotencyScope
  key: string
  request: unknown
  run: (tx: DbExecutor) => Promise<T>
}

export interface IdempotencyResult<T> {
  value: T
  replayed: boolean
}

@Injectable()
export class IdempotencyService {
  constructor(
    private readonly repository: IdempotencyRepository,
    private readonly transactions: DatabaseTransactionService,
  ) {}

  async execute<T>(params: IdempotencyExecuteParams<T>): Promise<IdempotencyResult<T>> {
    const requestHash = hashIdempotencyRequest(params.request)
    return this.transactions.run(async (tx) => {
      const id = uuidv7()
      const inserted = await this.repository.insertIfAbsent(
        {
          id,
          userId: params.userId,
          scope: params.scope,
          key: params.key,
          requestHash,
        },
        tx,
      )
      if (!inserted) {
        // 并发同键的 INSERT 会被唯一索引阻塞到首事务提交；此时读取到的是已提交结果
        const existing = await this.repository.findByKey(
          params.userId,
          params.scope,
          params.key,
          tx,
        )
        if (!existing) {
          throw new Error('幂等记录缺失')
        }
        if (existing.requestHash !== requestHash) {
          throw new BusinessException(
            ErrorCode.IdempotencyKeyConflict,
            MessageKey.IdempotencyKeyConflict,
            undefined,
            HttpStatus.CONFLICT,
          )
        }
        return { value: existing.responseData as T, replayed: true }
      }
      const value = await params.run(tx)
      await this.repository.saveResponse(id, value, tx)
      return { value, replayed: false }
    })
  }
}
```

`idempotency.module.ts`：`imports: [DatabaseModule]`，providers / exports `IdempotencyRepository`、`IdempotencyService`（导出 Service 即可，Repository 可一并导出）。

- [ ] **Step 4: 接入任务 / 项目创建与控制器 Header**

`TaskService` 构造函数在 `transactions` 后加 `private readonly idempotency: IdempotencyService`。`create(userId, input, idempotencyKey?: string)` 改为：

```ts
async create(
  userId: string,
  input: CreateTaskInput,
  idempotencyKey?: string,
): Promise<TaskDto> {
  const createInTx = async (tx: DbExecutor): Promise<TaskDto> => {
    const projectId = input.projectId ?? null
    const assigneeId = input.assigneeId ?? null
    if (projectId !== null) {
      await this.projectService.assertMember(projectId, userId, tx)
    }
    await this.assertValidAssignee(projectId, assigneeId, tx)
    const created = await this.repository.create(
      {
        id: uuidv7(),
        userId,
        projectId,
        assigneeId,
        title: input.title,
        description: input.description ?? null,
        status: input.status,
        priority: input.priority,
        dueAt: input.dueAt ? new Date(input.dueAt) : null,
      },
      tx,
    )
    await this.activityRepository.create(
      {
        id: uuidv7(),
        projectId: created.projectId,
        taskId: created.id,
        actorId: userId,
        type: 'task_created',
        data: { taskId: created.id, title: created.title },
      },
      tx,
    )
    return toTaskDto(created)
  }

  let dto: TaskDto
  if (idempotencyKey !== undefined) {
    const result = await this.idempotency.execute({
      userId,
      scope: IDEMPOTENCY_SCOPES.TaskCreate,
      key: idempotencyKey,
      request: input,
      run: createInTx,
    })
    // 重放请求只返回首次结果，不重复执行缓存失效与通知等后置副作用
    if (result.replayed) return result.value
    dto = result.value
  } else {
    dto = await this.transactions.run(createInTx)
  }
  await this.invalidateTaskCaches([userId], [dto.projectId])
  await this.enqueueTaskAssignedNotification(userId, dto)
  return dto
}
```

把 `enqueueTaskAssignedNotification(actorId, task: TaskDto)` 改为接收 `TaskDto`（使用 `task.assigneeId`、`task.updatedAt` 等 DTO 字段构造原有 payload），避免依赖内部 `TaskRow`。

`ProjectService` 构造函数在 `transactions` 后加 `idempotency`；`create(userId, input, idempotencyKey?: string)`：

```ts
async create(
  userId: string,
  input: CreateProjectInput,
  idempotencyKey?: string,
): Promise<ProjectDto> {
  const createInTx = async (tx: DbExecutor): Promise<ProjectDto> => {
    const row = await this.repository.createWithOwner(
      {
        id: uuidv7(),
        ownerId: userId,
        name: input.name.trim(),
        description: input.description ?? null,
        status: input.status,
      },
      tx,
    )
    return toProjectDto({ ...row, role: 'owner' })
  }
  if (idempotencyKey === undefined) {
    return this.transactions.run(createInTx)
  }
  const result = await this.idempotency.execute({
    userId,
    scope: IDEMPOTENCY_SCOPES.ProjectCreate,
    key: idempotencyKey,
    request: input,
    run: createInTx,
  })
  return result.value
}
```

控制器：

```ts
@Post()
async create(
  @CurrentUser() user: SessionUser,
  @Headers('idempotency-key', new ZodValidationPipe(idempotencyKeySchema.optional()))
  idempotencyKey: string | undefined,
  @Body(new ZodValidationPipe(createTaskSchema)) body: CreateTaskInput,
): Promise<TaskDto> {
  return this.taskService.create(user.id, body, idempotencyKey)
}
```

`ProjectController.create` 同模式（`createProjectSchema`、`projectService.create`）。`headers` 参数从 `@nestjs/common` 导入；`idempotencyKeySchema` 从 `@repo/shared` 导入。若 Nest 对 `@Headers` 参数 pipe 不生效，则改为在 Controller 内用 `idempotencyKeySchema.optional().safeParse(rawHeader)`，失败抛 `new ValidationException(result.error.issues)` 并保留同样语义。

`TaskModule` 与 `ProjectModule` 的 `imports` 增加 `IdempotencyModule`；`ProjectModule` 已有 `DatabaseModule`。`apps/server/src/main.ts` 导入 `IDEMPOTENCY_KEY_HEADER` 并把 `enableCors` 的 `allowedHeaders` 扩展为 `['Content-Type', 'Authorization', REQUEST_ID_HEADER, IDEMPOTENCY_KEY_HEADER]`，`exposedHeaders` 增加 `'Retry-After'`（Task 5 也用）。

- [ ] **Step 5: 前端发送幂等键**

Create `apps/web/src/lib/idempotency.ts`：

```ts
export interface PendingSubmission {
  key: string
  fingerprint: string
}

/**
 * 同一份提交内容重试时复用同一个幂等键，内容变化后生成新键；
 * 用于网络响应丢失后的安全重试。
 */
export function resolveIdempotencyKey(
  previous: PendingSubmission | null,
  fingerprint: string,
): PendingSubmission {
  if (previous && previous.fingerprint === fingerprint) {
    return previous
  }
  return { key: crypto.randomUUID(), fingerprint }
}
```

`task-api.ts`：

```ts
export function createTask(input: CreateTaskInput, idempotencyKey: string): Promise<TaskDto> {
  return request<TaskDto>('tasks', {
    method: 'POST',
    json: input,
    headers: { 'Idempotency-Key': idempotencyKey },
  })
}
```

`task-hooks.ts` 的 `useCreateTask` 改为 `mutationFn: ({ input, idempotencyKey }: { input: CreateTaskInput; idempotencyKey: string }) => createTask(input, idempotencyKey)`。`TaskFormDialog` 用 `useRef<PendingSubmission | null>(null)`，`onSubmit` 创建分支：

```ts
const input = toCreateTaskInput(values)
const submission = resolveIdempotencyKey(pendingKeyRef.current, JSON.stringify(input))
pendingKeyRef.current = submission
try {
  await createMutation.mutateAsync({ input, idempotencyKey: submission.key })
  pendingKeyRef.current = null
  toastSuccess('tasks.toast.created')
  onOpenChange(false)
} catch (error) {
  toastError(error)
}
```

编辑分支保持不变。`project-api.ts` / `project-hooks.ts` / `ProjectFormDialog.tsx` 以同样方式发送 `Idempotency-Key`（`resolveIdempotencyKey` 可复用同一 helper）。

更新 `apps/web/test/features/tasks/task-api.test.ts`、`project-api.test.ts` 的 `createTask/createProject` 调用传 key，并断言 `request.headers.get('Idempotency-Key')` 为传入值。新增 `apps/web/test/lib/idempotency.test.ts`：相同 fingerprint 复用 key，不同 fingerprint 生成新 UUID，UUID 符合格式。

- [ ] **Step 6: 服务端测试：哈希、控制器转发、幂等集成**

Create `apps/server/test/modules/idempotency/request-hash.test.ts`：断言 `{ a: 1, b: 2 }` 与 `{ b: 2, a: 1 }` 哈希一致；嵌套对象 / 数组值变化哈希不同；`undefined` 属性被忽略。

Create `apps/server/test/modules/tasks/task.controller.test.ts` 与 `project.controller.test.ts`（参考 `notification.controller.test.ts` 风格）：mock Service，调用 `controller.create(user, 'key-1', body)` 断言 Service 收到 `(user.id, body, 'key-1')`；`idempotencyKey` 为 `undefined` 时同样透传。

Create `apps/server/test/integration/idempotency.test.ts`（scope `idempotency`，`loadScopedTestDatabaseUrl('idempotency')`、`recreateScopedTestDatabase`、`dropScopedTestDatabase`，migrate，beforeEach `TRUNCATE TABLE "idempotency_key", "activity", "comment", "task", "project_member", "project", "user" RESTART IDENTITY CASCADE` 并插入 u1/u2）：

```ts
const service = new IdempotencyService(
  new IdempotencyRepository(db),
  new DatabaseTransactionService(db),
)
```

用例：

1. 「同 key 同请求只执行一次并重放结果」：`let calls = 0; const run = async () => { calls += 1; return { id: 'r1', createdAt: '...' } }`；两次 `execute({ userId:'u1', scope:'task.create', key:'k1', request:{ title:'任务', priority:'medium' }, run })`，第一次 `replayed: false`、第二次 `replayed: true`，`calls === 1`，两次 `value` 相等；数据库 idempotency_key 只有 1 行且 `responseData` 等于结果。
2. 「同 key 不同请求返回 409 且不执行」：第一次成功，第二次 `request: { title: '不同' }`，断言 rejects `{ code: ErrorCode.IdempotencyKeyConflict, messageKey: MessageKey.IdempotencyKeyConflict, status: HttpStatus.CONFLICT }`，`calls === 1`。
3. 「同 key 并发提交只执行一次」：使用 deferred barrier 让 `run` 在首次执行内等待；同时发起两个 `execute`；`await vi.waitFor(() => expect(calls).toBe(1))`；release；`const results = await Promise.all([first, second])`；断言 `calls === 1`、两结果 value 相等、`replayed` 组合为一次 false 一次 true。
4. 「执行失败回滚后同 key 可重试」：第一次 `run` 抛错，断言 rejects；数据库 idempotency_key 0 行；第二次同 key 成功，`calls === 2`，row 1 行。
5. 「不同用户 / 作用域隔离」：相同 key 不同 userId / scope 各自执行且互不影响。

在 `tasks.test.ts` / `projects.test.ts` 增加创建幂等集成用例：给现有 `TaskService`/`ProjectService` 构造传入真实 `IdempotencyService`（需 `IdempotencyModule` 等价手工装配）；两次同 key 同请求创建返回相同 `id`，task/project 行数 1、activity 行数 1；同 key 不同标题创建 rejects 409。更新所有既有测试中 `TaskService`/`ProjectService` 构造参数，追加 `{} as unknown as IdempotencyService`（无 key 路径不会调用）或真实实现。

Run:

```bash
pnpm --filter @repo/shared test
pnpm --filter @repo/db test
pnpm --filter @repo/server test -- test/modules/idempotency test/modules/tasks test/modules/projects test/integration/idempotency.test.ts test/integration/tasks.test.ts test/integration/projects.test.ts test/integration/task-cache.test.ts test/integration/notifications.test.ts
pnpm --filter @repo/web test -- test/lib/idempotency.test.ts test/features/tasks/task-api.test.ts test/features/projects/project-api.test.ts test/i18n/locales.test.ts
```

Expected: PASS。

- [ ] **Step 7: 格式化并提交（等待用户确认）**

```bash
pnpm exec biome check --write packages/shared packages/db apps/server/src apps/server/test apps/web/src apps/web/test
git add packages/shared packages/db apps/server/src apps/server/test apps/web/src apps/web/test
git commit -m "feat: 为任务与项目创建增加幂等键支持"
```

---

### Task 5: 限流：认证接口与敏感操作（P6.4）

**Files:**

- Modify: `packages/shared/src/errors/error-codes.ts`、`packages/shared/src/errors/message-keys.ts`
- Modify: `apps/server/src/common/i18n/messages.ts`
- Modify: `apps/server/src/modules/auth/auth-config.ts`、`apps/server/src/modules/auth/auth.ts`
- Create: `apps/server/src/common/decorators/rate-limit.decorator.ts`、`apps/server/src/common/guards/rate-limit.guard.ts`
- Modify: `apps/server/src/modules/projects/project.controller.ts`、`apps/server/src/modules/projects/project.module.ts`
- Modify: `apps/web/src/lib/api-client.ts`、`apps/web/src/i18n/locales/zh-CN.json`、`en-US.json`
- Modify/Create tests: `apps/server/test/modules/auth/auth-config.test.ts`、`apps/server/test/common/guards/rate-limit.guard.test.ts`

**Interfaces:**

- Consumes: 现有 `AuthGuard`、`BusinessException`、`AllExceptionsFilter`、前端 `api-client` 429 处理
- Produces:
  - `ErrorCode.TooManyRequests = 'TOO_MANY_REQUESTS'`、`MessageKey.TooManyRequests = 'common.too_many_requests'`
  - `resolveAuthRateLimitOptions(): BetterAuthRateLimitOptions`（`enabled: true`、`storage: 'memory'`、`window: 10`、`max: 100`、`/sign-in/email` 60/5、`/sign-up/email` 60/3）
  - `RATE_LIMIT_METADATA_KEY`、`RateLimitOptions`、`RateLimit(options)` 装饰器
  - `RateLimitGuard`（用户维度内存固定窗口，429 + `Retry-After`）
  - `POST /api/projects/:id/members` 应用 `@RateLimit({ name: 'project-member-add', limit: 10, windowMs: 60_000 })` 与 `@UseGuards(RateLimitGuard)`

- [ ] **Step 1: 共享错误码、文案与前端 fallback**

`error-codes.ts` 增加 `TooManyRequests: 'TOO_MANY_REQUESTS'`；`message-keys.ts` 增加 `TooManyRequests: 'common.too_many_requests'`；服务端 messages 增加 `zh-CN: 'common.too_many_requests': '操作过于频繁，请稍后再试'`、`en-US: 'Too many requests, please try again later'`；前端两个 locale 的 `common` 下增加 `too_many_requests` 相同文案。`apps/web/src/lib/api-client.ts` 的 `fallbackMessage` 增加 `if (status === 429) return translateKey('common.too_many_requests')`。

- [ ] **Step 2: 配置 Better Auth 登录 / 注册限流**

`auth-config.ts` 增加：

```ts
import type { BetterAuthRateLimitOptions } from 'better-auth'

export const AUTH_SIGN_IN_RATE_LIMIT = { window: 60, max: 5 } as const
export const AUTH_SIGN_UP_RATE_LIMIT = { window: 60, max: 3 } as const

export function resolveAuthRateLimitOptions(): BetterAuthRateLimitOptions {
  return {
    // 显式启用：Better Auth 默认仅在生产环境开启限流
    enabled: true,
    // 单实例内存计数；多实例共享限流状态时再引入 secondaryStorage / Redis
    storage: 'memory',
    window: 10,
    max: 100,
    customRules: {
      '/sign-in/email': { ...AUTH_SIGN_IN_RATE_LIMIT },
      '/sign-up/email': { ...AUTH_SIGN_UP_RATE_LIMIT },
    },
  }
}
```

`auth.ts` 的 `betterAuth` 配置增加 `rateLimit: resolveAuthRateLimitOptions()`。在 `auth-config.test.ts` 增加测试断言 `resolveAuthRateLimitOptions()` 返回 `enabled: true`、`storage: 'memory'`、自定义规则 window/max 精确值，并补充导出函数类型可编译。

- [ ] **Step 3: 实现 `@RateLimit` 与 `RateLimitGuard`**

Create `apps/server/src/common/decorators/rate-limit.decorator.ts`：

```ts
import { SetMetadata } from '@nestjs/common'

export const RATE_LIMIT_METADATA_KEY = 'taskflow:rate-limit'

export interface RateLimitOptions {
  name: string
  limit: number
  windowMs: number
}

export const RateLimit = (options: RateLimitOptions) =>
  SetMetadata(RATE_LIMIT_METADATA_KEY, options)
```

Create `apps/server/src/common/guards/rate-limit.guard.ts`：

```ts
import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { NodeResponse } from '@nestjs/platform-node'
import { ErrorCode, MessageKey } from '@repo/shared'
import type { AuthenticatedRequest } from '../decorators/current-user.decorators.js'
import {
  RATE_LIMIT_METADATA_KEY,
  type RateLimitOptions,
} from '../decorators/rate-limit.decorator.js'
import { BusinessException } from '../exceptions/business.exception.js'

interface RateLimitBucket {
  count: number
  resetAt: number
}

export const MAX_RATE_LIMIT_BUCKETS = 10_000

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, RateLimitBucket>()

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const options = this.reflector.getAllAndOverride<RateLimitOptions | undefined>(
      RATE_LIMIT_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    )
    if (!options) return true

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>()
    const subject = request.user?.id ?? 'anonymous'
    const now = Date.now()
    if (this.buckets.size > MAX_RATE_LIMIT_BUCKETS) {
      this.pruneExpired(now)
    }

    const bucketKey = `${options.name}:${subject}`
    const existing = this.buckets.get(bucketKey)
    const bucket =
      existing && now < existing.resetAt
        ? existing
        : { count: 0, resetAt: now + options.windowMs }

    if (bucket.count >= options.limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
      context
        .switchToHttp()
        .getResponse<NodeResponse>()
        .setHeader('Retry-After', String(retryAfterSeconds))
      this.buckets.set(bucketKey, bucket)
      throw new BusinessException(
        ErrorCode.TooManyRequests,
        MessageKey.TooManyRequests,
        undefined,
        HttpStatus.TOO_MANY_REQUESTS,
      )
    }

    bucket.count += 1
    this.buckets.set(bucketKey, bucket)
    return true
  }

  private pruneExpired(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (now >= bucket.resetAt) {
        this.buckets.delete(key)
      }
    }
  }
}
```

- [ ] **Step 4: 应用敏感操作限流**

`ProjectController.addMember` 增加：

```ts
@Post(':id/members')
@UseGuards(RateLimitGuard)
@RateLimit({ name: 'project-member-add', limit: 10, windowMs: 60_000 })
async addMember(...)
```

确保 `@UseGuards(RateLimitGuard)` 生效于类级 `@UseGuards(AuthGuard)` 之后（Nest 先执行类级守卫，再执行方法级守卫，`RateLimitGuard` 可读取 `request.user.id`）。`ProjectModule` 的 `providers` 增加 `RateLimitGuard`。

- [ ] **Step 5: 限流单元测试**

Create `apps/server/test/common/guards/rate-limit.guard.test.ts`：构造带假 `Reflector` 的 Guard：

```ts
const options: RateLimitOptions = { name: 'member-add', limit: 2, windowMs: 60_000 }
const reflector = {
  getAllAndOverride: vi.fn().mockReturnValue(options),
} as unknown as Reflector
const guard = new RateLimitGuard(reflector)
```

提供 context 工厂（`switchToHttp().getRequest()` 返回带 `user.id` 的请求、`getResponse()` 返回 `{ setHeader: vi.fn() }`）。用例：

- 未配置 metadata（`getAllAndOverride` 返回 undefined）时返回 true，不创建桶。
- 同一用户前 2 次通过，第 3 次抛 `BusinessException`，`getStatus() === 429`、`code === ErrorCode.TooManyRequests`、`messageKey === MessageKey.TooManyRequests`，且 `response.setHeader('Retry-After', '60')` 被调用。
- 另一个用户拥有独立计数，仍可通过 2 次。
- 使用 `vi.useFakeTimers()` 推进 60_000ms 后原用户恢复可调用；测试结束 `vi.useRealTimers()`。
- 桶数量超过 `MAX_RATE_LIMIT_BUCKETS` 时清理过期桶（可构造多个过期 key 后触发 canActivate 验证清理逻辑，或单独测 `pruneExpired` 行为）。

- [ ] **Step 6: 运行测试与格式化**

Run:

```bash
pnpm --filter @repo/shared test
pnpm --filter @repo/server test -- test/modules/auth/auth-config.test.ts test/common/guards/rate-limit.guard.test.ts
pnpm --filter @repo/web test -- test/i18n/locales.test.ts test/lib/api-error.test.ts
pnpm exec biome check --write packages/shared apps/server/src apps/server/test apps/web/src apps/web/test
```

Expected: PASS。

- [ ] **Step 7: 提交（等待用户确认）**

```bash
git add packages/shared apps/server/src/common apps/server/src/modules/auth apps/server/src/modules/projects apps/server/test apps/web/src
git commit -m "feat: 增加认证接口与敏感操作限流"
```

---

### Task 6: Outbox：通知事件与数据库事务一致（P6.5）

**Files:**

- Modify: `packages/shared/src/schemas/notification.ts`（移入 `notificationJobPayloadSchema` / `NotificationJobPayload`）
- Modify: `packages/shared/test/schemas/notification.test.ts`
- Modify: `apps/server/src/modules/notifications/queue/notification-job.schema.ts`（改为重导出 shared）
- Create: `packages/db/src/schema/notification-outbox.ts`
- Modify: `packages/db/src/schema/index.ts`
- Create: `packages/db/drizzle/<outbox-migration>/`（`db:generate` 生成）
- Modify: `packages/db/test/database.test.ts`、`packages/db/test/migration-status.test.ts`
- Create: `apps/server/src/modules/notifications/outbox/notification-outbox.repository.ts`、`notification-outbox.service.ts`
- Modify: `apps/server/src/modules/notifications/notifications.module.ts`、`apps/server/src/modules/notifications/queue/notification-queue.module.ts`
- Modify: `apps/server/src/modules/tasks/task.service.ts`、`apps/server/src/modules/comments/comment.service.ts`
- Modify: `apps/server/src/modules/schedules/schedule.constants.ts`、`schedule.processor.ts`、`job-scheduler.service.ts`
- Create: `apps/server/test/modules/notifications/notification-outbox.service.test.ts`
- Create: `apps/server/test/integration/notification-outbox.test.ts`
- Modify: `apps/server/test/modules/tasks/task.service.test.ts`、`apps/server/test/modules/comments/comment.service.test.ts`、`apps/server/test/modules/schedules/schedule.processor.test.ts`、`job-scheduler.service.test.ts`、`apps/server/test/integration/tasks.test.ts`、`projects.test.ts`、`task-cache.test.ts`、`notifications.test.ts`、`scheduled-jobs.test.ts`

**Interfaces:**

- Consumes: Task 1/2/4 的事务化任务 / 评论写入、现有 `NOTIFICATION_ENQUEUER` / `NotificationQueueService` / `NotificationProcessor` / 通知唯一约束与相关性校验、`ScheduleQueueModule` 调度机制
- Produces:
  - shared：`notificationJobPayloadSchema`、`NotificationJobPayload`
  - `schema.notificationOutbox`（`notification_outbox` 表）
  - `NotificationOutboxRepository.create(input, executor = this.db)` / `findByIds(ids)` / `listPending(limit)` / `markPublished(id, publishedAt)` / `markFailed(id, error)`
  - `NotificationOutboxService.stage(executor, payload): Promise<string>`、`publish(ids: string[]): Promise<void>`、`flushPending(limit = 100): Promise<{ published: number; failed: number }>`
  - 任务 / 评论服务改用 `outbox.stage(tx, payload)` + 提交后 `outbox.publish(ids)`；移除 `NOTIFICATION_ENQUEUER` 注入
  - `SCHEDULE_JOB_NAMES.OutboxRelay = 'outbox-relay'`、`SCHEDULER_IDS.OutboxRelay = 'outbox-relay-scheduler'`、`OUTBOX_RELAY_INTERVAL_MS = 10_000`

- [ ] **Step 1: 通知负载 schema 移入 shared**

在 `packages/shared/src/schemas/notification.ts` 增加：

```ts
export const notificationJobPayloadSchema = z.object({
  recipientId: z.string().min(1),
  type: notificationTypeSchema,
  taskId: z.string().min(1).nullable(),
  dedupeKey: z.string().min(1).max(200),
  data: notificationDataSchema,
})

export type NotificationJobPayload = z.infer<typeof notificationJobPayloadSchema>
```

`apps/server/src/modules/notifications/queue/notification-job.schema.ts` 改为：

```ts
export {
  notificationJobPayloadSchema,
  type NotificationJobPayload,
} from '@repo/shared'
```

（现有 `import type { NotificationJobPayload } from './notification-job.schema.js'` 与 `import { notificationJobPayloadSchema } ...` 无需改动。）在 `packages/shared/test/schemas/notification.test.ts` 增加 payload schema 解析合法负载、拒绝缺少 `recipientId` / 非法 `type` 的测试。

- [ ] **Step 2: Outbox 表与迁移**

Create `packages/db/src/schema/notification-outbox.ts`：

```ts
import type { NotificationJobPayload } from '@repo/shared'
import { index, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core'

export const notificationOutbox = pgTable(
  'notification_outbox',
  {
    id: text('id').primaryKey(),
    payload: jsonb('payload').$type<NotificationJobPayload>().notNull(),
    attempts: integer('attempts').default(0).notNull(),
    lastError: text('last_error'),
    // NULL 表示尚未成功发布到队列；发布成功后写入时间且不再重复发布
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('notification_outbox_pending_idx').on(table.publishedAt, table.createdAt),
  ],
)
```

`packages/db/src/schema/index.ts` 增加 `export * from './notification-outbox.js'`。

Run:

```bash
pnpm --filter @repo/db db:generate
pnpm --filter @repo/db db:migrate
```

检查生成 SQL 仅包含 `notification_outbox` 表与索引；记录迁移目录名 `<outbox-migration>`。更新 `packages/db/test/database.test.ts`：表清单加入 `'notification_outbox'`；迁移名 `toContain` 增加 `<outbox-migration>`；`toHaveLength(9)` 改为 `10`。`migration-status.test.ts` 数组追加 `<outbox-migration>`。Run: `pnpm --filter @repo/db test`（Expected: PASS）。

- [ ] **Step 3: Outbox 仓储与服务**

Create `apps/server/src/modules/notifications/outbox/notification-outbox.repository.ts`：

```ts
import { Inject, Injectable } from '@nestjs/common'
import { type Database, type DbExecutor, schema } from '@repo/db'
import type { NotificationJobPayload } from '@repo/shared'
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { DATABASE } from '../../database/database.constants.js'

export type NotificationOutboxRow = typeof schema.notificationOutbox.$inferSelect

export interface CreateNotificationOutboxRecord {
  id: string
  payload: NotificationJobPayload
}

@Injectable()
export class NotificationOutboxRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async create(
    input: CreateNotificationOutboxRecord,
    executor: DbExecutor = this.db,
  ): Promise<string> {
    const [row] = await executor
      .insert(schema.notificationOutbox)
      .values(input)
      .returning({ id: schema.notificationOutbox.id })
    if (!row) {
      throw new Error('通知 Outbox 创建未返回记录')
    }
    return row.id
  }

  async findByIds(ids: string[], executor: DbExecutor = this.db): Promise<NotificationOutboxRow[]> {
    if (ids.length === 0) return []
    return executor
      .select()
      .from(schema.notificationOutbox)
      .where(inArray(schema.notificationOutbox.id, ids))
  }

  async listPending(limit: number, executor: DbExecutor = this.db): Promise<NotificationOutboxRow[]> {
    return executor
      .select()
      .from(schema.notificationOutbox)
      .where(isNull(schema.notificationOutbox.publishedAt))
      .orderBy(asc(schema.notificationOutbox.createdAt), asc(schema.notificationOutbox.id))
      .limit(limit)
  }

  async markPublished(
    id: string,
    publishedAt: Date,
    executor: DbExecutor = this.db,
  ): Promise<boolean> {
    const rows = await executor
      .update(schema.notificationOutbox)
      .set({ publishedAt, lastError: null })
      .where(
        and(
          eq(schema.notificationOutbox.id, id),
          isNull(schema.notificationOutbox.publishedAt),
        ),
      )
      .returning({ id: schema.notificationOutbox.id })
    return rows.length > 0
  }

  async markFailed(id: string, error: string, executor: DbExecutor = this.db): Promise<void> {
    await executor
      .update(schema.notificationOutbox)
      .set({
        attempts: sql`${schema.notificationOutbox.attempts} + 1`,
        lastError: error.slice(0, 500),
      })
      .where(eq(schema.notificationOutbox.id, id))
  }
}
```

Create `apps/server/src/modules/notifications/outbox/notification-outbox.service.ts`：

```ts
import { Inject, Injectable, Logger } from '@nestjs/common'
import type { DbExecutor } from '@repo/db'
import type { NotificationJobPayload } from '@repo/shared'
import { uuidv7 } from 'uuidv7'
import type { NotificationEnqueuer } from '../queue/notification-enqueuer.js'
import { NOTIFICATION_ENQUEUER } from '../queue/notification-enqueuer.js'
import {
  NotificationOutboxRepository,
  type NotificationOutboxRow,
} from './notification-outbox.repository.js'

export const OUTBOX_BATCH_LIMIT = 100

@Injectable()
export class NotificationOutboxService {
  private readonly logger = new Logger(NotificationOutboxService.name)

  constructor(
    private readonly repository: NotificationOutboxRepository,
    @Inject(NOTIFICATION_ENQUEUER) private readonly enqueuer: NotificationEnqueuer,
  ) {}

  async stage(executor: DbExecutor, payload: NotificationJobPayload): Promise<string> {
    return this.repository.create({ id: uuidv7(), payload }, executor)
  }

  /** 事务提交后的即时发布尝试；失败不抛错，由 flushPending 定时补偿 */
  async publish(ids: string[]): Promise<void> {
    if (ids.length === 0) return
    try {
      const rows = await this.repository.findByIds(ids)
      await this.deliver(rows)
    } catch (error) {
      this.logger.warn(
        `通知 Outbox 即时发布失败: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  async flushPending(
    limit = OUTBOX_BATCH_LIMIT,
  ): Promise<{ published: number; failed: number }> {
    const rows = await this.repository.listPending(limit)
    return this.deliver(rows)
  }

  private async deliver(
    rows: NotificationOutboxRow[],
  ): Promise<{ published: number; failed: number }> {
    let published = 0
    let failed = 0
    for (const row of rows) {
      if (row.publishedAt !== null) continue
      try {
        const ok = await this.enqueuer.enqueue(row.payload)
        if (ok) {
          await this.repository.markPublished(row.id, new Date())
          published += 1
        } else {
          await this.repository.markFailed(row.id, '通知入队返回 false')
          failed += 1
        }
      } catch (error) {
        // 单条失败不影响同批其他事件；保留 pending 等待下次 relay
        await this.repository.markFailed(
          row.id,
          error instanceof Error ? error.message : String(error),
        )
        failed += 1
      }
    }
    return { published, failed }
  }
}
```

- [ ] **Step 4: 模块装配（避免循环依赖）**

`NotificationsModule` 的 `providers` 与 `exports` 增加 `NotificationOutboxRepository`。

`NotificationQueueModule.register()` 两个分支都 `imports: [NotificationsModule]`（含未配置 Redis 分支），都提供并导出 `NotificationOutboxService` 与 `NOTIFICATION_ENQUEUER`：

```ts
const redisUrl = env.REDIS_URL
if (!redisUrl) {
  return {
    global: true,
    module: NotificationQueueModule,
    imports: [NotificationsModule],
    providers: [
      NotificationOutboxService,
      { provide: NOTIFICATION_ENQUEUER, useValue: disabledNotificationEnqueuer },
    ],
    exports: [NOTIFICATION_ENQUEUER, NotificationOutboxService],
  }
}
return {
  global: true,
  module: NotificationQueueModule,
  imports: [BullModule.registerQueue({ name: NOTIFICATION_QUEUE }), NotificationsModule],
  providers: [
    {
      provide: NOTIFICATION_PRODUCER_QUEUE,
      useFactory: () =>
        new Queue(NOTIFICATION_QUEUE, {
          connection: parseBullProducerConnection(redisUrl),
        }),
    },
    NotificationQueueService,
    NotificationProcessor,
    NotificationOutboxService,
    { provide: NOTIFICATION_ENQUEUER, useExisting: NotificationQueueService },
  ],
  exports: [NOTIFICATION_ENQUEUER, NotificationOutboxService],
}
```

`NotificationOutboxService` 只依赖 `NotificationOutboxRepository`（来自被导入的 `NotificationsModule`）与同模块的 `NOTIFICATION_ENQUEUER`，不引入循环依赖。

- [ ] **Step 5: 任务 / 评论改用 Outbox**

`TaskService` 构造函数把 `@Inject(NOTIFICATION_ENQUEUER) notifications: NotificationEnqueuer` 替换为 `private readonly outbox: NotificationOutboxService`（放在 `idempotency` 后）。删除 `enqueueTaskAssignedNotification`，新增：

```ts
private async stageTaskAssigned(
  tx: DbExecutor,
  actorId: string,
  task: TaskDto,
): Promise<string | null> {
  if (task.assigneeId === null || task.assigneeId === actorId) return null
  return this.outbox.stage(tx, {
    recipientId: task.assigneeId,
    type: 'task_assigned',
    taskId: task.id,
    dedupeKey: `task_assigned:${task.id}:${task.updatedAt}`,
    data: { taskId: task.id, title: task.title, actorId },
  })
}
```

`create`：`createInTx` 内用 `const outboxIds: string[] = []`（closure）收集 `stageTaskAssigned(tx, userId, dto)` 返回值；有 id 则 push。`idempotency.execute` 重放时直接 return（不发布）；无 key 或首次创建在 `transactions.run` / `execute` 返回后，先 `invalidateTaskCaches`，再 `await this.outbox.publish(outboxIds)`。注意 create 的 `createInTx` 需要在返回 DTO 前拿到 `created` 对应的 DTO 供 `stageTaskAssigned` 使用；`toTaskDto(created)` 即可。Outbox id 收集在闭包中只在真正执行 `run` 的请求填充，重放请求为空。

`update`：事务内更新任务与活动后，若 `row.assigneeId !== current.assigneeId`，用 `toTaskDto(row)` 调 `stageTaskAssigned(tx, userId, dto)` 并把返回 id push 到事务外声明的 `outboxIds`；事务提交后 `invalidateTaskCaches(...)` 再 `await this.outbox.publish(outboxIds)`。`remove` 不变。

`CommentService` 构造函数用 `outbox: NotificationOutboxService` 替换 `@Inject(NOTIFICATION_ENQUEUER) notifications`；`create` 在事务内计算通知 payload（保留现有 `recipients` 计算与 `dedupeKey: task_commented:${row.id}` 以及 `data.commentId`），对每个 recipient 调用 `await this.outbox.stage(tx, payload)` 收集 ids；提交后 `await this.outbox.publish(ids)`。移除原有循环内 `enqueue` 调用。

- [ ] **Step 6: 定时兜底 relay 调度任务**

`schedule.constants.ts`：

```ts
export const SCHEDULE_JOB_NAMES = {
  DueTaskScan: 'due-task-scan',
  DailySummary: 'daily-summary',
  OutboxRelay: 'outbox-relay',
} as const

export const SCHEDULER_IDS = {
  DueTaskScan: 'due-task-scan-scheduler',
  DailySummary: 'daily-summary-scheduler',
  OutboxRelay: 'outbox-relay-scheduler',
} as const

export const OUTBOX_RELAY_INTERVAL_MS = 10_000
```

`ScheduleProcessor` 构造函数增加 `private readonly outbox: NotificationOutboxService`（构造参数顺序：`dueTaskScan, dailySummary, outbox`）；`process` 增加：

```ts
case SCHEDULE_JOB_NAMES.OutboxRelay:
  await withJobTimeout(this.outbox.flushPending(), SCHEDULED_JOB_TIMEOUT_MS, label)
  return
```

`JobSchedulerService.onApplicationBootstrap` 增加第三个 `upsertJobScheduler`：

```ts
await this.queue.upsertJobScheduler(
  SCHEDULER_IDS.OutboxRelay,
  { every: OUTBOX_RELAY_INTERVAL_MS },
  { name: SCHEDULE_JOB_NAMES.OutboxRelay, opts: DEFAULT_JOB_OPTIONS },
)
```

`ScheduleQueueModule` 的 `ScheduleProcessor` 可解析全局导出的 `NotificationOutboxService`（`AppModule` 中 `NotificationQueueModule` 已先于 `ScheduleQueueModule` 注册）；如果启动时报依赖解析失败，先在 `ScheduleQueueModule` 的 `imports` 中确认 `NotificationsModule` 已存在并保持 `AppModule` 注册顺序。

- [ ] **Step 7: 测试更新与新增**

`apps/server/test/modules/notifications/notification-outbox.service.test.ts`（mock repository + enqueuer）：

- `stage` 生成 uuidv7 id 并调用 `repository.create({ id, payload }, tx)`。
- `flushPending`：返回待发布行；enqueue 成功调用 `markPublished`；enqueue 返回 false 调用 `markFailed` 并保持 pending；enqueue 抛错被捕获并 `markFailed`，返回统计 `{ published, failed }`。
- `publish(ids)`：`ids` 为空直接返回且不查库；`repository.findByIds` 抛错时捕获不抛出。
- 已 `publishedAt` 非空的行被跳过。

`apps/server/test/modules/tasks/task.service.test.ts`、`comment.service.test.ts`：构造参数将 `NotificationEnqueuer` 替换为 `outbox` 桩（`stageMock`、`publishMock`）；原「未分配不通知 / 分配后入队通知 / 评论通知接收者」用例改为断言 `stageMock` 收到 `(tx, payload)` 并 `publishMock` 收到返回 id 数组，且仍在事务提交后调用；原「入队返回 false 仍成功」语义改由 outbox 单测 / 集成覆盖。新增「事务回滚时不调用 `stage` / `publish`」用例（可让 `activityCreateMock` 抛错后断言 `publishMock` 未调用、`stageMock` 调用但事务未提交）。

`apps/server/test/modules/schedules/schedule.processor.test.ts`：构造 `ScheduleProcessor` 增加 outbox 桩 `{ flushPending: flushPendingMock }`，增加 `outbox-relay` 作业调用 `flushPending` 的用例；未知 job 仍 `UnrecoverableError`。

`apps/server/test/modules/schedules/job-scheduler.service.test.ts`：断言 `upsertJobScheduler` 共 6 次（两次启动 × 3 个调度器），补充第三个调度器参数 `SCHEDULER_IDS.OutboxRelay / { every: OUTBOX_RELAY_INTERVAL_MS } / { name: SCHEDULE_JOB_NAMES.OutboxRelay, opts: DEFAULT_JOB_OPTIONS }`。

更新所有实例化 `TaskService` / `CommentService` 的现有测试（`tasks.test.ts`、`projects.test.ts`、`task-cache.test.ts`、`notifications.test.ts`）：构造参数中 `notificationEnqueuer` 改为 outbox 实例。不需要断言通知的集成测试可传无副作用桩：

```ts
const outbox = {
  stage: async () => 'outbox-id',
  publish: async () => undefined,
} as unknown as NotificationOutboxService
```

`notifications.test.ts` 使用真实 `NotificationOutboxRepository` + `NotificationOutboxService(new NotificationOutboxRepository(db), notificationQueueService)`，`beforeEach` 的 TRUNCATE 表清单加入 `"notification_outbox"`（保留 `"notification"`）并保持现有端到端断言通过（任务分配 / 评论经由 outbox 即时发布到队列再写通知）。

Create `apps/server/test/integration/notification-outbox.test.ts`（scope `outbox`，`taskflow_outbox_test`，beforeEach 清空 `notification_outbox`, `notification`, `activity`, `comment`, `task`, `project_member`, `project`, `user` 并建 u1/u2/u3）：

- 构造真实 DB 仓储 / 事务服务 / TaskService / CommentService，`fakeEnqueuer` 由测试控制 `let enqueueResult = false; const enqueued: NotificationJobPayload[] = []`；`outboxService = new NotificationOutboxService(new NotificationOutboxRepository(db), fakeEnqueuer)`。
- 用例 1「入队失败时业务成功且 Outbox 保留 pending，恢复后 flush 补发」：创建项目并加 u2 成员，创建任务 `create('u1', ...)` 后 `update('u1', task.id, { assigneeId: 'u2' })`（此时 enqueueResult=false）；断言任务更新时间变化、活动已写入、`notification_outbox` 有 1 行且 `publishedAt === null`、`attempts >= 1`、`lastError` 非空、fakeEnqueuer 被调用但失败；随后 `enqueueResult = true`，`await outboxService.flushPending()` 返回 `{ published: 1, failed: 0 }`，outbox 行 `publishedAt` 非空、fakeEnqueuer 收到 payload 匹配 `{ recipientId: 'u2', type: 'task_assigned', taskId: task.id, dedupeKey: 'task_assigned:<id>:<updatedAt>' }`；再次 `flushPending()` 返回 `{ published: 0, failed: 0 }` 不再入队。
- 用例 2「评论为每个接收者暂存 Outbox 并在提交后发布」：创建任务并分配 u2，u3 评论（或按现有接收者规则），断言 `notification_outbox` 行数等于接收者数且 payload type 为 `task_commented`，flush 后全部 published。
- 用例 3「Outbox 暂存失败使业务事务回滚」：用 `outbox = { stage: async () => { throw new Error('outbox down') }, publish: async () => {} }` 构造 TaskService，创建任务（assignee 非空场景需先有项目成员）或评论，断言 reject 后 task / comment / activity 行均不存在；也可直接更新任务分配负责人时 `stage` 抛错，断言任务负责人未改变且无 `task_updated` 活动。
- 用例 4「同一 Outbox 行并发重复发布不产生额外副作用」：两个 `flushPending()` 并发（或重复 publish 同 id），fakeEnqueuer 记录到两次调用可接受（at-least-once），但 `markPublished` 后行保持 published，且现有通知表唯一约束 / worker 相关性校验保证不重复通知（可直接断言 outbox 最终 published 且再次 flush 不重复）。

Run:

```bash
pnpm --filter @repo/shared test
pnpm --filter @repo/db test
pnpm --filter @repo/server test -- test/modules/notifications test/modules/tasks test/modules/comments test/modules/schedules test/integration/notification-outbox.test.ts test/integration/notifications.test.ts test/integration/tasks.test.ts test/integration/projects.test.ts test/integration/task-cache.test.ts test/integration/scheduled-jobs.test.ts
pnpm exec biome check --write packages/shared packages/db apps/server/src apps/server/test
```

Expected: PASS。

- [ ] **Step 8: 提交（等待用户确认）**

```bash
git add packages/shared packages/db apps/server/src apps/server/test
git commit -m "feat: 使用事务性 Outbox 保证通知事件可靠发布"
```

---

### Task 7: 全量验收与路线图同步

**Files:**

- Modify: `PROJECT_SPEC.md`
- Modify: `docs/superpowers/plans/2026-12-20-p6-reliability-concurrency.md`（仅勾选执行进度，如需要）

**Interfaces:**

- Consumes: Task 1–6 全部代码与测试
- Produces: 全仓 lint / typecheck / build / test 通过；`PROJECT_SPEC.md` P6 全部勾选并更新阶段路线图；提供可提交的完整变更

- [ ] **Step 1: 全量质量门禁与端到端冒烟**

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

端到端冒烟（真实 HTTP + 前端页面，如本地 Postgres / Redis 可用）：

1. 启动后端 / 前端，注册临时账号登录。
2. 创建任务请求带 `Idempotency-Key: smoke-key-1` 连续发送两次（相同 body），两次返回相同任务 `id`，任务列表只有一条；再以同一 key 发送不同 title，返回 409 `IDEMPOTENCY_KEY_CONFLICT`。
3. 连续多次错误登录（超过 5 次/分钟）确认返回 429；登录后在项目详情添加成员连续超过 10 次/分钟确认返回 429 标准 envelope 且带 `Retry-After`，换另一账号不受影响（用 curl 或页面重试观察，注意清理临时数据）。
4. 停掉本地 Redis 后创建 / 分配任务，确认业务接口成功且 `notification_outbox` 留下 pending 行；恢复 Redis 并等待 `outbox-relay`（或手动触发）后 `published_at` 非空，通知最终到达；停止进程后清理临时数据，不要停止用户已有的 dev 进程。

- [ ] **Step 2: 同步 `PROJECT_SPEC.md`**

按文件当前内容更新：

1. 头部当前阶段改为：`> 当前阶段：P6 可靠性与并发控制已完成 → 下一阶段 P9 — 部署与生产环境（P6 后可选 Socket.IO 实时通知；P7 贯穿所有阶段）。`
2. 第 4 节阶段表 P6 状态改为 `已完成`；实际执行顺序更新为 P6 已完成、下一步 P9（P6 后可选 Socket.IO）。
3. 第 13 节 P6：P6.1–P6.5 所有 checklist 勾为 `[x]`；在阶段完成条件前补充实现说明：事务边界与原子写路径、任务更新行锁与冲突响应、`Idempotency-Key` 幂等键语义与 `idempotency_key` 表、认证 IP 限流与敏感操作用户级内存限流、通知 Outbox 表 / 即时发布 + `outbox-relay` 兜底与评估结论。
4. 第 18 节数据库设计：补充 `idempotency_key` 与 `notification_outbox` 表字段说明及唯一索引 / 用途；第 19 节 API 约定：补充 `Idempotency-Key` 可选 Header 语义与 429 `Retry-After` / 标准错误响应说明。
5. 第 23 节：`已完成` 追加 P6 条目；`当前阶段` 改为 P6 已完成，下一步 P9；移除 P6 待办；执行顺序更新。
6. 第 24 节：第六步标注 P6 已完成；第七步指向 P9。

- [ ] **Step 3: 格式化文档并最终检查**

Run:

```bash
pnpm exec biome check --write PROJECT_SPEC.md docs/superpowers/plans/2026-12-20-p6-reliability-concurrency.md
pnpm lint
grep -n "P6.*\[ \]\|下一步.*P6\|待开始" PROJECT_SPEC.md
```

Expected: 格式化与 lint 通过；grep 确认 P6 无未完成项且路线图无残留「下一步 P6」。

- [ ] **Step 4: 提交（等待用户确认）**

```bash
git add PROJECT_SPEC.md docs/superpowers/plans/2026-12-20-p6-reliability-concurrency.md
git commit -m "docs: 完成 P6 可靠性与并发控制并同步开发进度"
```
