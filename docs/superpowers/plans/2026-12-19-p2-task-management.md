# P2 任务管理核心功能 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 完成 `PROJECT_SPEC.md` 中 P2：任务表与迁移、创建/列表/详情/更新/删除 API、状态流转、模块分层，并同步补齐单元与集成测试。

**Architecture:** `packages/shared` 提供任务枚举、Zod 请求 Schema、响应 DTO 与状态流转纯函数；`packages/db` 提供 `task` 表 Schema、约束、索引与迁移；`apps/server` 新增 `TaskModule`，严格按 `TaskController`（HTTP 绑定）→ `TaskService`（归属校验、状态流转、DTO 映射）→ `TaskRepository`（Drizzle SQL，所有单资源/列表查询强制携带 `userId` 条件）分层，Repository 通过构造参数注入 `db` 以便集成测试使用独立测试库。

**Tech Stack:** NestJS 12 + `@nestjs/platform-node`、Drizzle ORM 1.0 rc + drizzle-kit 1.0 rc、PostgreSQL、Zod 4、`uuidv7`、Vitest、Biome、pnpm Workspace。

**Spec:** `/Users/wangty/Workspace/taskflow/PROJECT_SPEC.md`（第 9、14、18、19、23 节）；工程规范见 `/Users/wangty/Workspace/taskflow/AGENTS.md`。

## Global Constraints

- 使用 `pnpm`，禁止 `npm` / `yarn`；仅在需要时安装 `uuidv7`、`drizzle-orm`（server）、`pg` + `@types/pg`（server 测试用），禁止安装重叠依赖。
- TypeScript `strict: true`，禁止 `any`；服务端运行时代码使用相对路径 + `.js` 后缀导入，禁止 `@/` 穿透包。
- 每个任务完成后先运行 Biome 格式化与 lint（`pnpm exec biome check --write <files>` + `pnpm lint`）；按任务一个 Conventional Commits 提交，但不自行执行 `git commit`，等待用户审核后由用户确认提交时机（每个任务的 Commit 步骤保留为待用户确认）。
- 业务异常必须走 `BusinessException(ErrorCode, MessageKey, params, httpStatus)`，禁止硬编码提示文案；新增 messageKey 必须同步补齐 `messages.ts` 的中英文。
- 业务表时间字段统一 `timestamp(..., { withTimezone: true })`；API 入参接受带偏移的 ISO 8601，服务端转 UTC 存储，响应统一 `toISOString()` 的 UTC 字符串。
- 任务归属只能来自 `@CurrentUser()` 的可信 `user.id`；单资源读写/更新/删除统一使用 `WHERE id = ? AND user_id = ?`，不存在与无权访问统一返回 404（`ErrorCode.NotFound` + `MessageKey.TaskNotFound`）。
- 数据库测试只连接测试库（库名必须以 `_test` 结尾），服务端集成测试使用独立库 `taskflow_tasks_test`（由 `taskflow_test` 派生），禁止连接或清理开发库 `taskflow`。
- 注释只解释复杂规则、边界条件或非显而易见的 "Why"。

## Review Focus

- `q` 关键词包含 `%`、`_`、`\` 时必须按字面量匹配，不能变成 SQL 通配符（Task 3 的 `escapeLikePattern` 单测与集成测试覆盖）。
- `PATCH` 中未出现字段不修改、显式 `null` 仅清空可空字段（`description` / `dueAt`），向 `title` / `status` / `priority` 传 `null` 必须返回 `400 VALIDATION_ERROR`，请求体中的 `userId`/`id` 不能改变归属（Task 5 的 Schema 单测与集成测试覆盖）。
- `sortBy=dueAt&sortOrder=desc` 时 `dueAt IS NULL` 的任务必须排在最后且分页稳定，不因空值顺序漂移（Task 3 集成测试覆盖）。
- 任务状态只允许 `todo → todo|in_progress|completed`、`in_progress → in_progress|completed`、`completed → completed|in_progress`；`in_progress → todo`、`completed → todo` 返回 409，重复更新为相同状态必须成功（Task 7 单测与集成测试覆盖）。
- 删除用户时其任务必须级联删除，删除任务本身为物理删除，重复删除返回 404（Task 1 集成测试、Task 6 单测与集成测试覆盖）。

---

### Task 1: P2.1 任务数据模型、约束、索引与迁移

**Files:**

- Create: `packages/shared/src/schemas/task.ts`
- Modify: `packages/shared/src/index.ts:1-6`
- Create: `packages/shared/test/schemas/task-enums.test.ts`
- Modify: `packages/db/package.json:27-30`（新增 `@repo/shared` 依赖）
- Modify: `packages/db/vitest.config.ts:1-11`（增加 `@repo/shared` 源码别名）
- Create: `packages/db/src/schema/task.ts`
- Modify: `packages/db/src/schema/index.ts:1`
- Modify: `packages/db/drizzle.config.ts:19`
- Create: `packages/db/drizzle/<新迁移目录>/`（由 `pnpm --filter @repo/db db:generate` 生成）
- Modify: `packages/db/test/database.test.ts:28-32,73-88`
- Create: `packages/db/test/task.test.ts`

**Interfaces:**

- Consumes: `user`（`packages/db/src/schema/auth.ts`，`id: text`，删除级联）、现有 `packages/db/test/helpers/*` 测试库工具
- Produces:
  - `TASK_STATUSES = ['todo', 'in_progress', 'completed'] as const`
  - `TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const`
  - `taskStatusSchema: z.ZodEnum<['todo', 'in_progress', 'completed']>`、`taskPrioritySchema: z.ZodEnum<['low', 'medium', 'high', 'urgent']>`
  - `TaskStatus`、`TaskPriority` 类型
  - `schema.task`：列 `id text PK`、`userId text NOT NULL FK user.id ON DELETE CASCADE`、`title text NOT NULL`、`description text NULL`、`status task_status NOT NULL DEFAULT 'todo'`、`priority task_priority NOT NULL DEFAULT 'medium'`、`dueAt timestamptz NULL`、`createdAt timestamptz NOT NULL DEFAULT now()`、`updatedAt timestamptz NOT NULL DEFAULT now()`
  - PostgreSQL 枚举 `task_status`、`task_priority`；CHECK 约束 `task_title_non_empty`；索引 `task_user_id_created_at_idx(user_id, created_at)`、`task_user_id_status_idx(user_id, status)`、`task_user_id_priority_idx(user_id, priority)`

- [ ] **Step 1: 写共享枚举失败测试**

```ts
// packages/shared/test/schemas/task-enums.test.ts
import { describe, expect, it } from 'vitest'
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  taskPrioritySchema,
  taskStatusSchema,
} from '../../src/schemas/task.js'

describe('任务状态与优先级枚举', () => {
  it('状态仅允许 todo / in_progress / completed', () => {
    expect(TASK_STATUSES).toEqual(['todo', 'in_progress', 'completed'])
    expect(taskStatusSchema.parse('in_progress')).toBe('in_progress')
    expect(taskStatusSchema.safeParse('done').success).toBe(false)
  })

  it('优先级仅允许 low / medium / high / urgent', () => {
    expect(TASK_PRIORITIES).toEqual(['low', 'medium', 'high', 'urgent'])
    expect(taskPrioritySchema.parse('urgent')).toBe('urgent')
    expect(taskPrioritySchema.safeParse('critical').success).toBe(false)
  })
})
```

- [ ] **Step 2: 运行共享测试确认失败**

Run: `pnpm --filter @repo/shared test -- test/schemas/task-enums.test.ts`
Expected: FAIL，报找不到 `../../src/schemas/task.js`。

- [ ] **Step 3: 实现共享枚举并导出**

`packages/shared/src/schemas/task.ts` 只定义 `TASK_STATUSES`、`TASK_PRIORITIES`、`taskStatusSchema`、`taskPrioritySchema` 及对应类型 `TaskStatus`、`TaskPriority`。在 `packages/shared/src/index.ts` 追加 `export * from './schemas/task.js'`。

- [ ] **Step 4: 在 `@repo/db` 实现任务表 Schema 并接入迁移**

1. `packages/db/package.json` 的 `dependencies` 增加 `"@repo/shared": "workspace:^"`；`packages/db/vitest.config.ts` 增加别名 `'@repo/shared': fileURLToPath(new URL('../shared/src/index.ts', import.meta.url))`。
2. `packages/db/src/schema/task.ts`：

```ts
import { TASK_PRIORITIES, TASK_STATUSES } from '@repo/shared'
import { sql } from 'drizzle-orm'
import { check, index, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { user } from './auth.js'

export const taskStatusEnum = pgEnum('task_status', TASK_STATUSES)
export const taskPriorityEnum = pgEnum('task_priority', TASK_PRIORITIES)

export const task = pgTable(
  'task',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    status: taskStatusEnum('status').default('todo').notNull(),
    priority: taskPriorityEnum('priority').default('medium').notNull(),
    dueAt: timestamp('due_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('task_user_id_created_at_idx').on(table.userId, table.createdAt),
    index('task_user_id_status_idx').on(table.userId, table.status),
    index('task_user_id_priority_idx').on(table.userId, table.priority),
    check('task_title_non_empty', sql`char_length(btrim(${table.title})) > 0`),
  ],
)
```

3. `packages/db/src/schema/index.ts` 追加 `export * from './task.js'`；`packages/db/drizzle.config.ts` 的 `schema` 改为 `'./src/schema/index.ts'`。
4. 安装 workspace 依赖并构建共享包后生成、审查迁移：

Run: `pnpm install && pnpm --filter @repo/shared build && pnpm --filter @repo/db db:generate`
Expected: 生成新的 `<timestamp>_<name>` 目录，其 `migration.sql` 包含 `CREATE TYPE "task_status"`、`CREATE TYPE "task_priority"`、`CREATE TABLE "task"`、三个索引、CHECK 约束与 `ON DELETE cascade` 外键；不得改动原有认证表。

5. 在开发库执行迁移并检查状态：

Run: `pnpm --filter @repo/db db:migrate && pnpm --filter @repo/db db:migrate:status`
Expected: 新迁移显示已应用，退出码 0。

- [ ] **Step 5: 更新既有数据库测试并新增任务表约束测试**

修改 `packages/db/test/database.test.ts`：`beforeEach` 的 TRUNCATE 列表追加 `"task"`；表名断言改为 `['account', 'session', 'task', 'user', 'verification']`；迁移断言改为包含 `'20261218152023_easy_hydra'` 且数量等于 `packages/db/drizzle` 下的迁移目录数（2）。

`packages/db/test/task.test.ts`（使用现有 `beforeEach` 清表约定与 `createDatabase(getTestDatabaseUrl())`）：

```ts
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createDatabase } from '../src/client.js'
import { task, user } from '../src/schema/index.js'
import { getTestDatabaseUrl } from './helpers/test-env.js'

const { db, pool } = createDatabase(getTestDatabaseUrl())

function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return (result[0] as { rows?: T[] } | undefined)?.rows ?? []
  return (result as { rows: T[] }).rows
}

async function seedUser(id = 'u1') {
  await db.insert(user).values({ id, name: `User ${id}`, email: `${id}@example.com` })
}

beforeEach(async () => {
  await db.execute(sql`TRUNCATE TABLE "task", "user" RESTART IDENTITY CASCADE`)
})

afterAll(async () => {
  await pool.end()
})

describe('task 表约束、索引与级联', () => {
  it('默认状态为 todo、优先级为 medium，时间字段可写读', async () => {
    await seedUser()
    const dueAt = new Date('2026-12-31T12:00:00.000Z')
    const [row] = await db
      .insert(task)
      .values({ id: 't1', userId: 'u1', title: '任务一', dueAt })
      .returning()
    expect(row).toMatchObject({ status: 'todo', priority: 'medium', description: null })
    expect(row?.dueAt?.toISOString()).toBe('2026-12-31T12:00:00.000Z')
  })

  it('CHECK 约束拒绝空或纯空白标题', async () => {
    await seedUser()
    await expect(
      db.insert(task).values({ id: 't1', userId: 'u1', title: '   ' }),
    ).rejects.toMatchObject({ cause: { code: '23514' } })
  })

  it('PostgreSQL 枚举拒绝非法状态与优先级', async () => {
    await seedUser()
    await expect(
      db.execute(
        sql`INSERT INTO "task" ("id", "user_id", "title", "status") VALUES ('t1', 'u1', 'x', 'invalid')`,
      ),
    ).rejects.toMatchObject({ cause: { code: '22P02' } })
  })

  it('外键拒绝不存在的用户，删除用户级联删除任务', async () => {
    await expect(
      db.insert(task).values({ id: 't1', userId: 'missing', title: 'x' }),
    ).rejects.toMatchObject({ cause: { code: '23503' } })

    await seedUser()
    await db.insert(task).values({ id: 't2', userId: 'u1', title: 'x' })
    await db.delete(user).where(eq(user.id, 'u1'))
    expect(await db.select().from(task)).toHaveLength(0)
  })

  it('按查询路径建立三个索引', async () => {
    const indexes = await db.execute(
      sql`SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'task' ORDER BY indexname`,
    )
    const names = rowsOf<{ indexname: string }>(indexes).map((row) => row.indexname)
    expect(names).toEqual([
      'task_pkey',
      'task_user_id_created_at_idx',
      'task_user_id_priority_idx',
      'task_user_id_status_idx',
    ])
  })
})
```

- [ ] **Step 6: 运行测试、类型检查与 lint**

Run:
`pnpm --filter @repo/shared test && pnpm --filter @repo/db test && pnpm --filter @repo/db typecheck && pnpm --filter @repo/db lint`
Expected: 全部 PASS。

- [ ] **Step 7: Commit（等待用户确认后再执行）**

```bash
git add packages/shared/src/schemas/task.ts packages/shared/src/index.ts packages/shared/test/schemas/task-enums.test.ts packages/db/package.json packages/db/vitest.config.ts packages/db/src/schema/task.ts packages/db/src/schema/index.ts packages/db/drizzle.config.ts packages/db/drizzle packages/db/test/database.test.ts packages/db/test/task.test.ts pnpm-lock.yaml
git commit -m "feat: 新增任务数据模型与迁移"
```

---

### Task 2: P2.2 创建任务 API

**Files:**

- Modify: `packages/shared/src/schemas/task.ts`（追加创建/响应契约）
- Create: `packages/shared/test/schemas/task.test.ts`
- Modify: `apps/server/package.json`（新增 `drizzle-orm`、`uuidv7` 依赖；devDependencies 新增 `pg`、`@types/pg`）
- Modify: `apps/server/vitest.config.ts:1-12`（增加 `@repo/db` 源码别名）
- Create: `apps/server/src/modules/tasks/task.repository.ts`
- Create: `apps/server/src/modules/tasks/task.service.ts`
- Create: `apps/server/src/modules/tasks/task.controller.ts`
- Create: `apps/server/src/modules/tasks/task.module.ts`
- Modify: `apps/server/src/app.module.ts:7-20`（imports 增加 `TaskModule`）
- Create: `apps/server/test/integration/helpers.ts`
- Create: `apps/server/test/integration/tasks.test.ts`
- Create: `apps/server/test/modules/tasks/task.service.test.ts`

**Interfaces:**

- Consumes: `schema.task`、`schema.user`、`TaskStatus`、`TaskPriority`、`createDatabase`、`AuthGuard`、`@CurrentUser() SessionUser`
- Produces:
  - shared：`TASK_TITLE_MAX_LENGTH = 200`、`TASK_DESCRIPTION_MAX_LENGTH = 5000`、`createTaskSchema`、`CreateTaskInput`、`taskSchema`、`TaskDto`（字段：`id`、`userId`、`title`、`description: string | null`、`status`、`priority`、`dueAt: string | null`、`createdAt: string`、`updatedAt: string`）
  - `TaskRow = typeof schema.task.$inferSelect`
  - `TaskRepository(db: Database)`：`create(input: CreateTaskRecord): Promise<TaskRow>`（后续任务在同一类扩展 `findOwnedById` / `listByOwner` / `updateOwned` / `deleteOwned`）
  - `TaskService(repository: TaskRepository)`：`create(userId: string, input: CreateTaskInput): Promise<TaskDto>`
  - `POST /api/tasks`（`AuthGuard`，成功 201，`data: TaskDto`）

- [ ] **Step 1: 写共享创建契约失败测试**

`packages/shared/test/schemas/task.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { createTaskSchema, taskSchema } from '../../src/schemas/task.js'

describe('createTaskSchema', () => {
  it('仅传 title 时补齐默认值并裁剪标题两端空白', () => {
    expect(createTaskSchema.parse({ title: '  写计划  ' })).toEqual({
      title: '写计划',
      status: 'todo',
      priority: 'medium',
    })
  })

  it('description / dueAt 省略与 null 等价，接受带时区偏移的 ISO 时间', () => {
    const parsed = createTaskSchema.parse({
      title: '任务',
      description: null,
      dueAt: '2026-12-19T20:00:00+08:00',
    })
    expect(parsed.description).toBeNull()
    expect(parsed.dueAt).toBe('2026-12-19T20:00:00+08:00')
  })

  it('剔除未知字段（客户端不能指定 userId / id）', () => {
    const parsed = createTaskSchema.parse({ title: 'x', userId: 'attacker', id: 'forced' })
    expect(parsed).not.toHaveProperty('userId')
    expect(parsed).not.toHaveProperty('id')
  })

  it('拒绝空标题、超长标题、非法枚举与非法时间', () => {
    expect(createTaskSchema.safeParse({ title: '   ' }).success).toBe(false)
    expect(createTaskSchema.safeParse({ title: 'a'.repeat(201) }).success).toBe(false)
    expect(createTaskSchema.safeParse({ title: 'x', status: 'done' }).success).toBe(false)
    expect(createTaskSchema.safeParse({ title: 'x', priority: 'p0' }).success).toBe(false)
    expect(createTaskSchema.safeParse({ title: 'x', dueAt: '2026-12-19' }).success).toBe(false)
  })
})

describe('taskSchema', () => {
  it('响应契约要求 UTC ISO 字符串且可空字段为 null', () => {
    const dto = {
      id: '0193a5b0-0000-7000-8000-000000000000',
      userId: 'u1',
      title: '任务',
      description: null,
      status: 'todo',
      priority: 'medium',
      dueAt: null,
      createdAt: '2026-12-19T12:00:00.000Z',
      updatedAt: '2026-12-19T12:00:00.000Z',
    }
    expect(taskSchema.parse(dto)).toEqual(dto)
    expect(taskSchema.safeParse({ ...dto, dueAt: 'not-a-date' }).success).toBe(false)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/shared test -- test/schemas/task.test.ts`
Expected: FAIL，报 `createTaskSchema` / `taskSchema` 未导出。

- [ ] **Step 3: 实现共享契约**

在 `packages/shared/src/schemas/task.ts` 追加：

```ts
export const TASK_TITLE_MAX_LENGTH = 200
export const TASK_DESCRIPTION_MAX_LENGTH = 5000

export const taskSchema = z.object({
  id: z.string(),
  userId: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  status: taskStatusSchema,
  priority: taskPrioritySchema,
  dueAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})

export const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(TASK_TITLE_MAX_LENGTH),
  description: z.string().max(TASK_DESCRIPTION_MAX_LENGTH).nullable().optional(),
  status: taskStatusSchema.default('todo'),
  priority: taskPrioritySchema.default('medium'),
  dueAt: z.iso.datetime({ offset: true }).nullable().optional(),
})

export type TaskDto = z.infer<typeof taskSchema>
export type CreateTaskInput = z.infer<typeof createTaskSchema>
```

- [ ] **Step 4: 安装服务端按需依赖**

Run: `pnpm --filter @repo/server add drizzle-orm@^1.0.0-rc.6 uuidv7 && pnpm --filter @repo/server add -D pg@^8.23.1 @types/pg@^8.23.1`
理由：Repository 直接使用 Drizzle 查询构造器与类型；服务端生成时间有序 UUIDv7 主键；集成测试辅助函数用 `pg` 的 `Client` 创建/删除独立测试库。

- [ ] **Step 5: 实现 Repository / Service / Controller / Module**

`apps/server/src/modules/tasks/task.repository.ts`：

```ts
import { type Database, schema } from '@repo/db'
import type { TaskPriority, TaskStatus } from '@repo/shared'

export type TaskRow = typeof schema.task.$inferSelect

export interface CreateTaskRecord {
  id: string
  userId: string
  title: string
  description: string | null
  status: TaskStatus
  priority: TaskPriority
  dueAt: Date | null
}

export class TaskRepository {
  constructor(private readonly db: Database) {}

  async create(input: CreateTaskRecord): Promise<TaskRow> {
    const [row] = await this.db.insert(schema.task).values(input).returning()
    if (!row) {
      throw new Error('任务创建未返回记录')
    }
    return row
  }
}
```

先在 `packages/db/src/client.ts` 导出 `export type Database = ReturnType<typeof createDatabase>['db']`，并在 `packages/db/src/index.ts` 导出该类型。

`apps/server/src/modules/tasks/task.service.ts`：

```ts
import type { CreateTaskInput, TaskDto } from '@repo/shared'
import { uuidv7 } from 'uuidv7'
import type { TaskRepository, TaskRow } from './task.repository.js'

function toTaskDto(row: TaskRow): TaskDto {
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    dueAt: row.dueAt ? row.dueAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export class TaskService {
  constructor(private readonly repository: TaskRepository) {}

  async create(userId: string, input: CreateTaskInput): Promise<TaskDto> {
    const row = await this.repository.create({
      id: uuidv7(),
      userId,
      title: input.title,
      description: input.description ?? null,
      status: input.status,
      priority: input.priority,
      dueAt: input.dueAt ? new Date(input.dueAt) : null,
    })
    return toTaskDto(row)
  }
}
```

`apps/server/src/modules/tasks/task.controller.ts`：

```ts
import { Body, Controller, Post, UseGuards } from '@nestjs/common'
import { type CreateTaskInput, createTaskSchema, type TaskDto } from '@repo/shared'
import { CurrentUser } from '../../common/decorators/current-user.decorators.js'
import { AuthGuard } from '../../common/guards/auth.guard.js'
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js'
import type { SessionUser } from '../auth/auth.service.js'
import { TaskService } from './task.service.js'

@Controller('tasks')
@UseGuards(AuthGuard)
export class TaskController {
  constructor(private readonly taskService: TaskService) {}

  @Post()
  async create(
    @CurrentUser() user: SessionUser,
    @Body(new ZodValidationPipe(createTaskSchema)) body: CreateTaskInput,
  ): Promise<TaskDto> {
    return this.taskService.create(user.id, body)
  }
}
```

`apps/server/src/modules/tasks/task.module.ts`：

```ts
import { Module } from '@nestjs/common'
import { db } from '../database/database.client.js'
import { TaskController } from './task.controller.js'
import { TaskRepository } from './task.repository.js'
import { TaskService } from './task.service.js'

@Module({
  controllers: [TaskController],
  providers: [
    { provide: TaskRepository, useFactory: () => new TaskRepository(db) },
    {
      provide: TaskService,
      useFactory: (repository: TaskRepository) => new TaskService(repository),
      inject: [TaskRepository],
    },
  ],
})
export class TaskModule {}
```

`apps/server/src/app.module.ts` 的 `imports` 追加 `TaskModule`。`apps/server/vitest.config.ts` 增加 `@repo/db` 指向 `../../packages/db/src/index.ts` 的别名，便于测试使用源码。

- [ ] **Step 6: 建立服务端独立集成测试基础设施与创建测试**

`apps/server/test/integration/helpers.ts` 实现：

```ts
export function resolveTasksTestDatabaseUrl(rawUrl: string | undefined): string
export function loadTasksTestDatabaseUrl(): string
export async function recreateTasksTestDatabase(connectionString: string): Promise<void>
export async function dropTasksTestDatabase(connectionString: string): Promise<void>
```

规则：从 `../../../../.env` 加载环境变量；缺失 `TEST_DATABASE_URL` 抛出含 `缺少 TEST_DATABASE_URL` 的错误；其数据库名必须以 `_test` 结尾，否则错误包含 `以 _test 结尾`；按 `_test` 前缀派生 `${base}_tasks_test`（如 `taskflow_test` → `taskflow_tasks_test`）并再次校验；使用 `pg` 的 `Client` 连接同实例 `/postgres` 库，`recreate` 执行 `DROP DATABASE IF EXISTS "<name>" WITH (FORCE)` 后 `CREATE DATABASE "<name>"`，`drop` 仅执行 `DROP DATABASE IF EXISTS "<name>" WITH (FORCE)`，`finally` 中 `client.end()`。

`apps/server/test/integration/tasks.test.ts` 的 `beforeAll`：派生 URL → `recreateTasksTestDatabase` → `createDatabase(url)` → `migrate(db, { migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)) })` → 创建 `new TaskRepository(db)` 与 `new TaskService(repository)`。`beforeEach` 执行 `TRUNCATE TABLE "task", "user" RESTART IDENTITY CASCADE` 并插入用户 `u1`、`u2`。`afterAll` 先 `await pool.end()`，再 `await dropTasksTestDatabase(url)` 清理独立测试库。

本任务集成测试断言：

```ts
it('按认证用户写入任务并把偏移时间归一化为 UTC 字符串', async () => {
  const dto = await service.create('u1', {
    title: '  写 P2 计划  ',
    description: undefined,
    status: 'todo',
    priority: 'high',
    dueAt: '2026-12-19T20:00:00+08:00',
  })
  expect(dto).toMatchObject({
    userId: 'u1',
    title: '写 P2 计划',
    description: null,
    status: 'todo',
    priority: 'high',
    dueAt: '2026-12-19T12:00:00.000Z',
  })
  expect(dto.id).toMatch(/^[0-9a-f-]{36}$/)
  const rows = await db.select().from(schema.task)
  expect(rows).toHaveLength(1)
  expect(rows[0]?.userId).toBe('u1')
})
```

另加一例：`description` 传 `null` 与省略均落库为 `null`；再一例：`TaskService` 接收的 `userId` 决定归属（`service.create('u2', ...)` 返回 `userId: 'u2'`）。

`apps/server/test/modules/tasks/task.service.test.ts`：用内存假 Repository（`create: vi.fn()`）验证 `TaskService.create` 传入 `userId`、生成的 id 非空、`dueAt` 转 `Date`、返回 DTO 为 ISO 字符串/null；不加载真实数据库。

- [ ] **Step 7: 运行测试、类型检查与 lint**

Run:
`pnpm --filter @repo/shared build && pnpm --filter @repo/shared test && pnpm --filter @repo/server test && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint`
Expected: 共享 schema 测试、服务单元测试与集成测试全部 PASS；typecheck、lint 通过。

- [ ] **Step 8: Commit（等待用户确认后再执行）**

```bash
git add packages/shared/src/schemas/task.ts packages/shared/test/schemas/task.test.ts packages/db/src/client.ts packages/db/src/index.ts apps/server/package.json apps/server/vitest.config.ts apps/server/src/modules/tasks apps/server/src/app.module.ts apps/server/test/integration apps/server/test/modules/tasks pnpm-lock.yaml
git commit -m "feat: 实现创建任务 API"
```

---

### Task 3: P2.3 查询任务列表 API

**Files:**

- Modify: `packages/shared/src/schemas/task.ts`（追加列表查询契约）
- Modify: `packages/shared/test/schemas/task.test.ts`
- Modify: `apps/server/src/modules/tasks/task.repository.ts`（新增 `listByOwner`、`escapeLikePattern`）
- Modify: `apps/server/src/modules/tasks/task.service.ts`（新增 `list`）
- Modify: `apps/server/src/modules/tasks/task.controller.ts`（新增 `GET /api/tasks`）
- Modify: `apps/server/test/modules/tasks/task.service.test.ts`
- Create: `apps/server/test/modules/tasks/task.repository.test.ts`
- Modify: `apps/server/test/integration/tasks.test.ts`

**Interfaces:**

- Consumes: `paginationQuerySchema`、`sortOrderSchema`、`toOffsetPagination`、`paginate`、`Paginated<T>`、`TaskRepository`、`toTaskDto`
- Produces:
  - `taskListQuerySchema = paginationQuerySchema.extend({ status?, priority?, q?, sortBy: enum(['createdAt','updatedAt','dueAt']).default('createdAt'), sortOrder: sortOrderSchema.default('desc') })`
  - `TaskListQuery = z.infer<typeof taskListQuerySchema>`
  - `escapeLikePattern(input: string): string` — 转义 `\`、`%`、`_`
  - `TaskRepository.listByOwner(userId: string, query: TaskListQuery): Promise<{ items: TaskRow[]; total: number }>`
  - `TaskService.list(userId: string, query: TaskListQuery): Promise<Paginated<TaskDto>>`
  - `GET /api/tasks`（`AuthGuard`，查询参数经 `ZodValidationPipe(taskListQuerySchema)`，`data: Paginated<TaskDto>`）

- [ ] **Step 1: 写列表查询契约失败测试**

在 `packages/shared/test/schemas/task.test.ts` 追加：

```ts
describe('taskListQuerySchema', () => {
  it('空查询使用默认分页、默认排序 createdAt desc', () => {
    expect(taskListQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 20,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    })
  })

  it('强制转换分页数字并解析筛选条件', () => {
    expect(
      taskListQuerySchema.parse({
        page: '2',
        pageSize: '10',
        status: 'in_progress',
        priority: 'high',
        q: '  关键词  ',
        sortBy: 'dueAt',
        sortOrder: 'asc',
      }),
    ).toEqual({
      page: 2,
      pageSize: 10,
      status: 'in_progress',
      priority: 'high',
      q: '关键词',
      sortBy: 'dueAt',
      sortOrder: 'asc',
    })
  })

  it('拒绝非法状态、优先级、排序字段、排序方向与超长关键词', () => {
    expect(taskListQuerySchema.safeParse({ status: 'done' }).success).toBe(false)
    expect(taskListQuerySchema.safeParse({ priority: 'p0' }).success).toBe(false)
    expect(taskListQuerySchema.safeParse({ sortBy: 'title' }).success).toBe(false)
    expect(taskListQuerySchema.safeParse({ sortOrder: 'up' }).success).toBe(false)
    expect(taskListQuerySchema.safeParse({ q: 'a'.repeat(101) }).success).toBe(false)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/shared test -- test/schemas/task.test.ts`
Expected: FAIL，报 `taskListQuerySchema` 未导出。

- [ ] **Step 3: 实现共享契约**

`task.ts` 追加：

```ts
export const taskListQuerySchema = paginationQuerySchema.extend({
  status: taskStatusSchema.optional(),
  priority: taskPrioritySchema.optional(),
  q: z.string().trim().max(100).optional(),
  sortBy: z.enum(['createdAt', 'updatedAt', 'dueAt']).default('createdAt'),
  sortOrder: sortOrderSchema.default('desc'),
})

export type TaskListQuery = z.infer<typeof taskListQuerySchema>
```

（从 `./pagination.js` 导入 `paginationQuerySchema`、`sortOrderSchema`。）

- [ ] **Step 4: 实现 Repository 查询与关键词转义**

`task.repository.ts` 追加：

```ts
export function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, (char) => `\\${char}`)
}
```

`listByOwner(userId, query)` 实现要点：

- 过滤条件数组初始为 `[eq(schema.task.userId, userId)]`；`query.status`、`query.priority` 非空分别追加 `eq`。
- 关键词 `query.q` 非空时构造 `pattern = \`%${escapeLikePattern(query.q)}%\``，追加 `or(ilike(schema.task.title, pattern), ilike(schema.task.description, pattern))`。
- `where = and(...conditions)`；总数查询：`select({ total: sql<number>\`count(*)::int\` }).from(schema.task).where(where)`，取 `Number(row?.total ?? 0)`。
- 排序：映射 `{ createdAt: schema.task.createdAt, updatedAt: schema.task.updatedAt, dueAt: schema.task.dueAt }`；使用 `sql\`${column} ${sql.raw(query.sortOrder)} NULLS LAST\``，并始终追加 `asc(schema.task.id)` 作为稳定分页的次级排序。
- 分页：使用 `toOffsetPagination(query)` 得到 `limit/offset`，执行 `select().from(schema.task).where(where).orderBy(...order).limit(limit).offset(offset)`。
- 返回 `{ items, total }`；所有查询必须带 `userId` 条件，禁止应用层过滤。

- [ ] **Step 5: 实现 Service / Controller 并补测试**

`task.service.ts` 追加：

```ts
async list(userId: string, query: TaskListQuery): Promise<Paginated<TaskDto>> {
  const { items, total } = await this.repository.listByOwner(userId, query)
  return paginate(items.map(toTaskDto), total, query)
}
```

`task.controller.ts` 追加：

```ts
@Get()
async list(
  @CurrentUser() user: SessionUser,
  @Query(new ZodValidationPipe(taskListQuerySchema)) query: TaskListQuery,
): Promise<Paginated<TaskDto>> {
  return this.taskService.list(user.id, query)
}
```

测试：

- `task.repository.test.ts`：`escapeLikePattern('100%_a\\b') === '100\\%\\_a\\\\b'`；不含特殊字符原样返回。
- `task.service.test.ts`：mock `listByOwner` 返回两条行与 `total=3`，断言把 `userId` 与 `query` 传给 Repository，返回 `{ items: TaskDto[], total: 3, page, pageSize }`。
- 集成测试（`tasks.test.ts`）准备固定夹具：直接使用 `db.insert(schema.task).values([...])` 为 `u1` 插入 createdAt 依次递增的 `t1/t2/t3`（不同 status/priority，`t2` 标题含 `100% done`、`t3` 描述含 `Search Term`），为 `u2` 插入 `t4`。断言：
  - `list('u1', 默认查询)` 默认按 `createdAt desc` 返回 `t3,t2,t1`，`total=3`，不含 `t4`；`pageSize=2&page=2` 返回 `t1` 且 `total=3`。
  - `status` / `priority` 筛选命中正确且 `total` 同步。
  - `q: 'search term'` 大小写不敏感命中描述；`q: '100%'` 仅命中 `t2`；`q: '%'` 仅命中标题含 `%` 的 `t2`（验证转义非通配）。
  - `sortBy: 'dueAt', sortOrder: 'desc'` 时 `dueAt` 为空的任务排在最后；两行 createdAt 相同时按 `id asc` 稳定排序（可用固定 id 夹具验证）。
  - 查询 `u2` 只返回 `t4`。

- [ ] **Step 6: 运行测试、类型检查与 lint**

Run:
`pnpm --filter @repo/shared build && pnpm --filter @repo/shared test && pnpm --filter @repo/server test && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint`
Expected: 全部 PASS。

- [ ] **Step 7: Commit（等待用户确认后再执行）**

```bash
git add packages/shared/src/schemas/task.ts packages/shared/test/schemas/task.test.ts apps/server/src/modules/tasks apps/server/test/modules/tasks apps/server/test/integration/tasks.test.ts
git commit -m "feat: 实现任务列表查询 API"
```

---

### Task 4: P2.4 查询任务详情 API

**Files:**

- Modify: `packages/shared/src/errors/message-keys.ts:4-12`
- Modify: `apps/server/src/common/i18n/messages.ts:9-45`
- Modify: `apps/server/src/modules/tasks/task.repository.ts`（新增 `findOwnedById`）
- Modify: `apps/server/src/modules/tasks/task.service.ts`（新增 `get` 与统一 404 异常构造）
- Modify: `apps/server/src/modules/tasks/task.controller.ts`（新增 `GET /api/tasks/:id`）
- Modify: `apps/server/test/modules/tasks/task.service.test.ts`
- Modify: `apps/server/test/integration/tasks.test.ts`

**Interfaces:**

- Consumes: `BusinessException`、`ErrorCode.NotFound`、`HttpStatus.NOT_FOUND`
- Produces:
  - `MessageKey.TaskNotFound = 'task.error.not_found'`；`messages['zh-CN']['task.error.not_found'] = '任务不存在'`；`messages['en-US']['task.error.not_found'] = 'Task not found'`
  - `TaskRepository.findOwnedById(id: string, userId: string): Promise<TaskRow | null>`
  - `TaskService.get(userId: string, id: string): Promise<TaskDto>` — 不存在或不属于当前用户一律抛 `BusinessException(ErrorCode.NotFound, MessageKey.TaskNotFound, undefined, HttpStatus.NOT_FOUND)`
  - `GET /api/tasks/:id`（`AuthGuard`，`data: TaskDto` 或 404）

- [ ] **Step 1: 写失败的 Service 单元测试**

在 `task.service.test.ts` 追加（扩展现有假 Repository，增加 `findOwnedById: vi.fn()`）：

```ts
it('查询自己的任务返回完整 DTO（可空字段为 null）', async () => {
  findOwnedByIdMock.mockResolvedValue({
    id: 't1',
    userId: 'u1',
    title: '任务',
    description: null,
    status: 'todo',
    priority: 'medium',
    dueAt: null,
    createdAt: new Date('2026-12-19T12:00:00.000Z'),
    updatedAt: new Date('2026-12-19T12:00:00.000Z'),
  })
  await expect(service.get('u1', 't1')).resolves.toMatchObject({
    id: 't1',
    description: null,
    dueAt: null,
    createdAt: '2026-12-19T12:00:00.000Z',
  })
  expect(findOwnedByIdMock).toHaveBeenCalledWith('t1', 'u1')
})

it('任务不存在或不属于当前用户时抛出 404 TaskNotFound', async () => {
  findOwnedByIdMock.mockResolvedValue(null)
  await expect(service.get('u1', 'missing')).rejects.toMatchObject({
    code: ErrorCode.NotFound,
    messageKey: MessageKey.TaskNotFound,
    status: HttpStatus.NOT_FOUND,
  })
  expect(findOwnedByIdMock).toHaveBeenCalledWith('missing', 'u1')
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server test -- test/modules/tasks/task.service.test.ts`
Expected: FAIL，`service.get is not a function` / `MessageKey.TaskNotFound` 不存在。

- [ ] **Step 3: 实现错误 Key、Repository、Service 与 Controller**

1. `packages/shared/src/errors/message-keys.ts` 增加 `TaskNotFound: 'task.error.not_found'`；`apps/server/src/common/i18n/messages.ts` 两种语言各补一条翻译。
2. `task.repository.ts`：

```ts
async findOwnedById(id: string, userId: string): Promise<TaskRow | null> {
  const [row] = await this.db
    .select()
    .from(schema.task)
    .where(and(eq(schema.task.id, id), eq(schema.task.userId, userId)))
    .limit(1)
  return row ?? null
}
```

3. `task.service.ts` 增加：

```ts
private taskNotFound(): BusinessException {
  return new BusinessException(
    ErrorCode.NotFound,
    MessageKey.TaskNotFound,
    undefined,
    HttpStatus.NOT_FOUND,
  )
}

async get(userId: string, id: string): Promise<TaskDto> {
  const row = await this.repository.findOwnedById(id, userId)
  if (!row) {
    throw this.taskNotFound()
  }
  return toTaskDto(row)
}
```

4. `task.controller.ts` 增加：

```ts
@Get(':id')
async get(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<TaskDto> {
  return this.taskService.get(user.id, id)
}
```

- [ ] **Step 4: 补充集成测试并验证**

集成测试追加：

- `service.get('u1', 't1')` 返回 TaskDto，字段齐全且可空字段为 `null`。
- `service.get('u2', 't1')` 与 `service.get('u1', 'missing-id')` 均抛出 `BusinessException`，`code='NOT_FOUND'`、`messageKey='task.error.not_found'`、状态码 404。
- 应用全局过滤器翻译后中英文 message 分别为 `任务不存在` / `Task not found`（可直接调用 `translate` 断言）。

Run:
`pnpm --filter @repo/shared build && pnpm --filter @repo/shared test && pnpm --filter @repo/server test && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint`
Expected: 全部 PASS。

- [ ] **Step 5: Commit（等待用户确认后再执行）**

```bash
git add packages/shared/src/errors/message-keys.ts apps/server/src/common/i18n/messages.ts apps/server/src/modules/tasks apps/server/test/modules/tasks/task.service.test.ts apps/server/test/integration/tasks.test.ts
git commit -m "feat: 实现任务详情查询 API"
```

---

### Task 5: P2.5 更新任务 API

**Files:**

- Modify: `packages/shared/src/schemas/task.ts`（追加 `updateTaskSchema` / `UpdateTaskInput`）
- Modify: `packages/shared/test/schemas/task.test.ts`
- Modify: `apps/server/src/modules/tasks/task.repository.ts`（新增 `UpdateTaskRecord`、`updateOwned`）
- Modify: `apps/server/src/modules/tasks/task.service.ts`（新增 `update` 与补丁映射）
- Modify: `apps/server/src/modules/tasks/task.controller.ts`（新增 `PATCH /api/tasks/:id`）
- Modify: `apps/server/test/modules/tasks/task.service.test.ts`
- Modify: `apps/server/test/integration/tasks.test.ts`

**Interfaces:**

- Consumes: `TaskService.taskNotFound()`（Task 4 产出）、`TaskRepository.findOwnedById`、`TaskStatus`、`TaskPriority`
- Produces:
  - `updateTaskSchema`：字段 `title?`（trim 后 1..200，非可空）、`description?`（≤5000 或 `null`）、`status?`（枚举，非可空）、`priority?`（枚举，非可空）、`dueAt?`（带偏移 ISO 8601 或 `null`）；未知字段被剔除；空对象或仅含未知字段时校验失败（`validation.custom`）
  - `UpdateTaskInput = z.infer<typeof updateTaskSchema>`
  - `UpdateTaskRecord = { title?: string; description?: string | null; status?: TaskStatus; priority?: TaskPriority; dueAt?: Date | null }`
  - `TaskRepository.updateOwned(id: string, userId: string, patch: UpdateTaskRecord): Promise<TaskRow | null>` — 单条 `UPDATE ... WHERE id=? AND user_id=? RETURNING *`，始终写入 `updatedAt = new Date()`
  - `TaskService.update(userId: string, id: string, input: UpdateTaskInput): Promise<TaskDto>`
  - `PATCH /api/tasks/:id`（`AuthGuard`，`Body` 经 `ZodValidationPipe(updateTaskSchema)`，`data: TaskDto` 或 404）

- [ ] **Step 1: 写更新契约失败测试**

在 `packages/shared/test/schemas/task.test.ts` 追加：

```ts
describe('updateTaskSchema', () => {
  it('支持部分更新，仅包含传入字段', () => {
    expect(updateTaskSchema.parse({ title: '  新标题  ' })).toEqual({ title: '新标题' })
  })

  it('显式 null 仅用于清空可空字段', () => {
    expect(updateTaskSchema.parse({ description: null, dueAt: null })).toEqual({
      description: null,
      dueAt: null,
    })
    expect(updateTaskSchema.safeParse({ title: null }).success).toBe(false)
    expect(updateTaskSchema.safeParse({ status: null }).success).toBe(false)
    expect(updateTaskSchema.safeParse({ priority: null }).success).toBe(false)
  })

  it('剔除 userId / id 等不允许字段，仅含不允许字段时校验失败', () => {
    expect(updateTaskSchema.parse({ title: 'x', userId: 'u2', id: 'forced' })).toEqual({
      title: 'x',
    })
    expect(updateTaskSchema.safeParse({ userId: 'u2' }).success).toBe(false)
    expect(updateTaskSchema.safeParse({}).success).toBe(false)
  })

  it('拒绝空标题、超长描述、非法状态与非法时间', () => {
    expect(updateTaskSchema.safeParse({ title: '   ' }).success).toBe(false)
    expect(updateTaskSchema.safeParse({ description: 'a'.repeat(5001) }).success).toBe(false)
    expect(updateTaskSchema.safeParse({ status: 'done' }).success).toBe(false)
    expect(updateTaskSchema.safeParse({ dueAt: '2026-12-19' }).success).toBe(false)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/shared test -- test/schemas/task.test.ts`
Expected: FAIL，报 `updateTaskSchema` 未导出。

- [ ] **Step 3: 实现共享更新契约**

`task.ts` 追加：

```ts
export const updateTaskSchema = z
  .object({
    title: z.string().trim().min(1).max(TASK_TITLE_MAX_LENGTH).optional(),
    description: z.string().max(TASK_DESCRIPTION_MAX_LENGTH).nullable().optional(),
    status: taskStatusSchema.optional(),
    priority: taskPrioritySchema.optional(),
    dueAt: z.iso.datetime({ offset: true }).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0)

export type UpdateTaskInput = z.infer<typeof updateTaskSchema>
```

- [ ] **Step 4: 实现 Repository / Service / Controller**

`task.repository.ts` 追加：

```ts
export interface UpdateTaskRecord {
  title?: string
  description?: string | null
  status?: TaskStatus
  priority?: TaskPriority
  dueAt?: Date | null
}

async updateOwned(id: string, userId: string, patch: UpdateTaskRecord): Promise<TaskRow | null> {
  const [row] = await this.db
    .update(schema.task)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(schema.task.id, id), eq(schema.task.userId, userId)))
    .returning()
  return row ?? null
}
```

`task.service.ts` 追加私有映射与 `update`：

```ts
function toUpdateRecord(input: UpdateTaskInput): UpdateTaskRecord {
  const patch: UpdateTaskRecord = {}
  if (input.title !== undefined) patch.title = input.title
  if (input.description !== undefined) patch.description = input.description
  if (input.status !== undefined) patch.status = input.status
  if (input.priority !== undefined) patch.priority = input.priority
  if (input.dueAt !== undefined) patch.dueAt = input.dueAt === null ? null : new Date(input.dueAt)
  return patch
}

async update(userId: string, id: string, input: UpdateTaskInput): Promise<TaskDto> {
  const row = await this.repository.updateOwned(id, userId, toUpdateRecord(input))
  if (!row) {
    throw this.taskNotFound()
  }
  return toTaskDto(row)
}
```

（本任务只做“按字段原子更新 + 归属条件”：并发 PATCH 各自成功、最后写入生效，不能改变归属；状态流转校验与更严格的并发冲突控制分别在 Task 7 和 P6.2 处理。）

`task.controller.ts` 追加：

```ts
@Patch(':id')
async update(
  @CurrentUser() user: SessionUser,
  @Param('id') id: string,
  @Body(new ZodValidationPipe(updateTaskSchema)) body: UpdateTaskInput,
): Promise<TaskDto> {
  return this.taskService.update(user.id, id, body)
}
```

- [ ] **Step 5: 补单元与集成测试**

服务单元测试：mock `updateOwned` 返回更新后的行，断言仅传入字段进入 patch、`dueAt` 字符串转 `Date`、返回值 DTO 的 `updatedAt` 变化；`updateOwned` 返回 `null` 时抛 404 `TaskNotFound`。

集成测试（固定 `updatedAt` 为 `new Date('2026-01-01T00:00:00.000Z')` 的任务 `t1`，属于 `u1`）：

- 仅传 `{ title: '新标题' }`：标题更新，`description/status/priority/dueAt` 与修改前一致，`updatedAt` 晚于固定旧值。
- 传 `{ description: null, dueAt: null }`：两字段变为 `null`；再传 `{ dueAt: '2026-12-19T20:00:00+08:00' }` 返回 `dueAt='2026-12-19T12:00:00.000Z'`。
- `update('u2', 't1', { title: 'hack' })` 抛 404，且 `u1` 读取标题仍为原值。
- 并发：`Promise.all([service.update('u1', 't1', { title: 'A' }), service.update('u1', 't1', { title: 'B' })])` 两者均成功，最终数据库记录的标题属于 `['A','B']`，`userId` 仍为 `u1`，`updatedAt` 晚于旧值。
- 重复提交相同字段值成功且不产生错误响应；不存在的 id 返回 404。

- [ ] **Step 6: 运行测试、类型检查与 lint**

Run:
`pnpm --filter @repo/shared build && pnpm --filter @repo/shared test && pnpm --filter @repo/server test && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint`
Expected: 全部 PASS。

- [ ] **Step 7: Commit（等待用户确认后再执行）**

```bash
git add packages/shared/src/schemas/task.ts packages/shared/test/schemas/task.test.ts apps/server/src/modules/tasks apps/server/test/modules/tasks/task.service.test.ts apps/server/test/integration/tasks.test.ts
git commit -m "feat: 实现任务更新 API"
```

---

### Task 6: P2.6 删除任务 API

**Files:**

- Modify: `apps/server/src/modules/tasks/task.repository.ts`（新增 `deleteOwned`）
- Modify: `apps/server/src/modules/tasks/task.service.ts`（新增 `remove`）
- Modify: `apps/server/src/modules/tasks/task.controller.ts`（新增 `DELETE /api/tasks/:id`）
- Modify: `apps/server/test/modules/tasks/task.service.test.ts`
- Modify: `apps/server/test/integration/tasks.test.ts`

**Interfaces:**

- Consumes: `TaskService.taskNotFound()`
- Produces:
  - `TaskRepository.deleteOwned(id: string, userId: string): Promise<boolean>` — 物理删除，`DELETE ... WHERE id=? AND user_id=? RETURNING id`
  - `TaskService.remove(userId: string, id: string): Promise<void>` — 删除 0 行时抛 404 `TaskNotFound`
  - `DELETE /api/tasks/:id`（`AuthGuard`，成功 200 且统一包装 `code: "SUCCESS"`, `data: null`；为保持所有响应经全局拦截器包装，不使用 204）

- [ ] **Step 1: 写失败的 Service 单元测试**

`task.service.test.ts` 增加 `deleteOwned: vi.fn()` 并追加：

```ts
it('删除自己的任务成功', async () => {
  deleteOwnedMock.mockResolvedValue(true)
  await expect(service.remove('u1', 't1')).resolves.toBeUndefined()
  expect(deleteOwnedMock).toHaveBeenCalledWith('t1', 'u1')
})

it('任务不存在或非本人任务时删除返回 404', async () => {
  deleteOwnedMock.mockResolvedValue(false)
  await expect(service.remove('u1', 't1')).rejects.toMatchObject({
    code: ErrorCode.NotFound,
    messageKey: MessageKey.TaskNotFound,
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server test -- test/modules/tasks/task.service.test.ts`
Expected: FAIL，`service.remove is not a function`。

- [ ] **Step 3: 实现删除逻辑**

`task.repository.ts` 追加：

```ts
async deleteOwned(id: string, userId: string): Promise<boolean> {
  const rows = await this.db
    .delete(schema.task)
    .where(and(eq(schema.task.id, id), eq(schema.task.userId, userId)))
    .returning({ id: schema.task.id })
  return rows.length > 0
}
```

`task.service.ts` 追加：

```ts
async remove(userId: string, id: string): Promise<void> {
  const deleted = await this.repository.deleteOwned(id, userId)
  if (!deleted) {
    throw this.taskNotFound()
  }
}
```

`task.controller.ts` 追加：

```ts
@Delete(':id')
async remove(@CurrentUser() user: SessionUser, @Param('id') id: string): Promise<null> {
  await this.taskService.remove(user.id, id)
  return null
}
```

- [ ] **Step 4: 补集成测试并验证**

集成测试追加：

- `service.remove('u1', 't1')` 后数据库无 `t1`，`service.get('u1', 't1')` 返回 404。
- 重复调用 `service.remove('u1', 't1')` 再次抛 404。
- `service.remove('u2', 't2')`（`t2` 属于 `u1`）抛 404，且 `t2` 仍存在。

Run:
`pnpm --filter @repo/shared build && pnpm --filter @repo/shared test && pnpm --filter @repo/server test && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint`
Expected: 全部 PASS。

- [ ] **Step 5: Commit（等待用户确认后再执行）**

```bash
git add apps/server/src/modules/tasks apps/server/test/modules/tasks/task.service.test.ts apps/server/test/integration/tasks.test.ts
git commit -m "feat: 实现删除任务 API"
```

---

### Task 7: P2.7 任务状态流转规则

**Files:**

- Create: `packages/shared/src/utils/task-status.ts`
- Modify: `packages/shared/src/index.ts`（导出工具函数）
- Create: `packages/shared/test/utils/task-status.test.ts`
- Modify: `packages/shared/src/errors/error-codes.ts:4-12`
- Modify: `packages/shared/src/errors/message-keys.ts:4-12`
- Modify: `apps/server/src/common/i18n/messages.ts:9-45`
- Modify: `apps/server/src/modules/tasks/task.service.ts`（`update` 前置状态校验）
- Modify: `apps/server/test/modules/tasks/task.service.test.ts`
- Modify: `apps/server/test/integration/tasks.test.ts`

**Interfaces:**

- Consumes: `TaskStatus`、`TaskRepository.findOwnedById`、`TaskService.taskNotFound()`
- Produces:
  - `canTransitionTaskStatus(from: TaskStatus, to: TaskStatus): boolean`
  - 允许转换表：`todo → todo | in_progress | completed`；`in_progress → in_progress | completed`；`completed → completed | in_progress`（`in_progress → todo`、`completed → todo` 非法）
  - `ErrorCode.InvalidTaskStatusTransition = 'INVALID_TASK_STATUS_TRANSITION'`
  - `MessageKey.InvalidTaskStatusTransition = 'task.error.invalid_status_transition'`
  - `messages` 中文 `'任务状态不能从 {from} 变为 {to}'`，英文 `'Task status cannot transition from {from} to {to}'`
  - `TaskService.update`：含 `status` 时先按归属读取当前任务；不存在/非本人抛 404；不允许的转换抛 `BusinessException(ErrorCode.InvalidTaskStatusTransition, MessageKey.InvalidTaskStatusTransition, { from, to }, HttpStatus.CONFLICT)`（HTTP 409）

- [ ] **Step 1: 写状态流转纯函数失败测试**

```ts
// packages/shared/test/utils/task-status.test.ts
import { describe, expect, it } from 'vitest'
import { canTransitionTaskStatus } from '../../src/utils/task-status.js'

describe('canTransitionTaskStatus', () => {
  it.each([
    ['todo', 'todo', true],
    ['todo', 'in_progress', true],
    ['todo', 'completed', true],
    ['in_progress', 'in_progress', true],
    ['in_progress', 'completed', true],
    ['in_progress', 'todo', false],
    ['completed', 'completed', true],
    ['completed', 'in_progress', true],
    ['completed', 'todo', false],
  ] as const)('%s -> %s 期望 %s', (from, to, expected) => {
    expect(canTransitionTaskStatus(from, to)).toBe(expected)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/shared test -- test/utils/task-status.test.ts`
Expected: FAIL，报找不到 `../../src/utils/task-status.js`。

- [ ] **Step 3: 实现共享流转函数与错误码/翻译**

`packages/shared/src/utils/task-status.ts`：

```ts
import type { TaskStatus } from '../schemas/task.js'

const ALLOWED_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  todo: ['todo', 'in_progress', 'completed'],
  in_progress: ['in_progress', 'completed'],
  completed: ['completed', 'in_progress'],
}

export function canTransitionTaskStatus(from: TaskStatus, to: TaskStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to)
}
```

在 `packages/shared/src/index.ts` 增加 `export * from './utils/task-status.js'`。

`error-codes.ts` 增加 `InvalidTaskStatusTransition: 'INVALID_TASK_STATUS_TRANSITION'`；`message-keys.ts` 增加 `InvalidTaskStatusTransition: 'task.error.invalid_status_transition'`；`messages.ts` 中英文各补一条带 `{from}`、`{to}` 插值的文案。

- [ ] **Step 4: 在 Service.update 中接入状态流转校验**

`task.service.ts` 修改 `update` 开头：

```ts
async update(userId: string, id: string, input: UpdateTaskInput): Promise<TaskDto> {
  if (input.status !== undefined) {
    const current = await this.repository.findOwnedById(id, userId)
    if (!current) {
      throw this.taskNotFound()
    }
    if (!canTransitionTaskStatus(current.status, input.status)) {
      throw new BusinessException(
        ErrorCode.InvalidTaskStatusTransition,
        MessageKey.InvalidTaskStatusTransition,
        { from: current.status, to: input.status },
        HttpStatus.CONFLICT,
      )
    }
  }
  const row = await this.repository.updateOwned(id, userId, toUpdateRecord(input))
  if (!row) {
    throw this.taskNotFound()
  }
  return toTaskDto(row)
}
```

（沿用“读取后条件更新”的当前实现；更严格的并发状态校验与版本控制留待 P6.2，不在本阶段引入额外机制。）

- [ ] **Step 5: 补单元与集成测试**

服务单元测试：对 `todo → in_progress`、`completed → in_progress` 放行并调用 `updateOwned`；对 `in_progress → todo` 抛 409 且不调用 `updateOwned`；`findOwnedById` 返回 `null` 时抛 404；未传 `status` 时不调用 `findOwnedById`。

集成测试追加：

- `todo → in_progress → completed` 均成功；`completed → in_progress`（重新打开）成功。
- `in_progress → todo`、`completed → todo` 均抛 `BusinessException`，`code='INVALID_TASK_STATUS_TRANSITION'`、`messageKey='task.error.invalid_status_transition'`、HTTP 409，且数据库状态保持不变。
- 重复更新为相同状态（`todo → todo`、`completed → completed`）成功。
- 其他用户尝试改状态返回 404；非法状态字符串由 `updateTaskSchema` 校验返回 `400 VALIDATION_ERROR`（shared 测试已覆盖）。
- 可用 `translate(MessageKey.InvalidTaskStatusTransition, { lang: 'zh-CN', params: { from: 'completed', to: 'todo' } })` 断言得到 `任务状态不能从 completed 变为 todo`，英文文案同理。

- [ ] **Step 6: 运行测试、类型检查与 lint**

Run:
`pnpm --filter @repo/shared build && pnpm --filter @repo/shared test && pnpm --filter @repo/server test && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint`
Expected: 全部 PASS。

- [ ] **Step 7: Commit（等待用户确认后再执行）**

```bash
git add packages/shared/src/utils/task-status.ts packages/shared/src/index.ts packages/shared/test/utils/task-status.test.ts packages/shared/src/errors/error-codes.ts packages/shared/src/errors/message-keys.ts apps/server/src/common/i18n/messages.ts apps/server/src/modules/tasks/task.service.ts apps/server/test/modules/tasks/task.service.test.ts apps/server/test/integration/tasks.test.ts
git commit -m "feat: 增加任务状态流转规则"
```

---

### Task 8: P2.8 任务模块整理、端到端冒烟与路线图同步

**Files:**

- Modify: `PROJECT_SPEC.md`（第 2、4、9、14、23、24 节及头部）
- Audit: `apps/server/src/modules/tasks/task.controller.ts`、`task.service.ts`、`task.repository.ts`、`task.module.ts`

**Interfaces:**

- Consumes: Task 1–7 的全部实现与测试
- Produces: 分层边界确认无误；完整质量门禁与 HTTP 冒烟验证通过；`PROJECT_SPEC.md` 的 P2 状态与进度同步

- [ ] **Step 1: 分层职责审计（P2.8）**

逐项检查并仅在发现违规时调整：

- `task.controller.ts` 只做路由、`@UseGuards(AuthGuard)`、`@CurrentUser()`、`@Body/@Query` 的 `ZodValidationPipe` 与调用 Service，禁止出现 SQL、状态规则或错误构造。
- `task.service.ts` 集中负责 `userId` 归属传递、404 构造、状态流转校验与 DTO 映射；不出现 Drizzle 查询构造器。
- `task.repository.ts` 只做数据访问；所有单资源/列表 SQL 都带 `userId` 条件，无“先全表查询再在应用层过滤”。
- `task.module.ts` 注册 Controller 与 Provider，`AppModule` 已导入 `TaskModule`；无多余抽象或未使用导出。

若做了重构，先单独运行对应测试并提交 `refactor: 整理任务模块分层`；若无改动则继续。

- [ ] **Step 2: 全量质量门禁**

Run:
`pnpm exec biome check --write apps/server/src/modules/tasks apps/server/test/modules/tasks apps/server/test/integration packages/shared/src packages/shared/test packages/db && pnpm lint && pnpm typecheck && pnpm build && pnpm test`
Expected: Biome 0 error；typecheck、build 通过；`packages/shared`、`packages/db`、`apps/server` 所有单元与集成测试 PASS（`apps/server` 集成测试使用 `taskflow_tasks_test` 并清理，不触碰开发库 `taskflow`）。

- [ ] **Step 3: HTTP 端到端冒烟（两个用户 + 权限隔离 + 校验 + 流转）**

终端 A 启动 `pnpm --filter @repo/server dev`；终端 B 执行（`/tmp` 下 cookie 文件用后删除）：

```bash
EMAIL_A="p2-smoke-a-$(date +%s)@example.com"
EMAIL_B="p2-smoke-b-$(date +%s)@example.com"
curl -s -c /tmp/tf-a.txt -H 'Content-Type: application/json' \
  -d "{\"name\":\"A\",\"email\":\"$EMAIL_A\",\"password\":\"password123\"}" \
  http://localhost:3000/api/auth/sign-up/email > /dev/null
curl -s -c /tmp/tf-b.txt -H 'Content-Type: application/json' \
  -d "{\"name\":\"B\",\"email\":\"$EMAIL_B\",\"password\":\"password123\"}" \
  http://localhost:3000/api/auth/sign-up/email > /dev/null

# 未登录 401；校验失败 400 + data.issues；创建成功 201 且 userId 来自会话
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/tasks
curl -s -b /tmp/tf-a.txt -H 'Content-Type: application/json' -d '{"title":"  "}' \
  http://localhost:3000/api/tasks
TASK_ID=$(curl -s -b /tmp/tf-a.txt -H 'Content-Type: application/json' \
  -d '{"title":"冒烟任务","description":"desc","priority":"high","dueAt":"2026-12-19T20:00:00+08:00","userId":"forged"}' \
  http://localhost:3000/api/tasks | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).data.id))")
echo "TASK_ID=$TASK_ID"

# 列表 / 详情 / 部分更新 / 清空可空字段
curl -s -b /tmp/tf-a.txt "http://localhost:3000/api/tasks?status=todo&sortBy=dueAt&sortOrder=desc"
curl -s -b /tmp/tf-a.txt "http://localhost:3000/api/tasks/$TASK_ID"
curl -s -b /tmp/tf-a.txt -X PATCH -H 'Content-Type: application/json' \
  -d '{"title":"更新标题","description":null}' "http://localhost:3000/api/tasks/$TASK_ID"

# 状态流转：todo→in_progress→completed 成功，completed→todo 返回 409
curl -s -b /tmp/tf-a.txt -X PATCH -H 'Content-Type: application/json' \
  -d '{"status":"in_progress"}' "http://localhost:3000/api/tasks/$TASK_ID"
curl -s -b /tmp/tf-a.txt -X PATCH -H 'Content-Type: application/json' \
  -d '{"status":"completed"}' "http://localhost:3000/api/tasks/$TASK_ID"
curl -s -o /tmp/tf-conflict.json -w '%{http_code}\n' -b /tmp/tf-a.txt -X PATCH \
  -H 'Content-Type: application/json' -d '{"status":"todo"}' "http://localhost:3000/api/tasks/$TASK_ID"

# 跨用户隔离：B 读/改/删 A 的任务均 404；B 列表不含该任务
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/tf-b.txt "http://localhost:3000/api/tasks/$TASK_ID"
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/tf-b.txt -X PATCH -H 'Content-Type: application/json' \
  -d '{"title":"hack"}' "http://localhost:3000/api/tasks/$TASK_ID"
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/tf-b.txt -X DELETE "http://localhost:3000/api/tasks/$TASK_ID"
curl -s -b /tmp/tf-b.txt http://localhost:3000/api/tasks

# A 删除成功，重复查询/删除为 404
curl -s -b /tmp/tf-a.txt -X DELETE "http://localhost:3000/api/tasks/$TASK_ID"
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/tf-a.txt "http://localhost:3000/api/tasks/$TASK_ID"

# 清理冒烟用户（任务随外键级联删除）
docker exec taskflow-postgres psql -U postgres -d taskflow -c \
  "DELETE FROM \"user\" WHERE email LIKE 'p2-smoke-%@example.com';"
rm -f /tmp/tf-a.txt /tmp/tf-b.txt /tmp/tf-conflict.json
```

Expected: 未登录 `401`；空标题 `400` 且响应含 `code: "VALIDATION_ERROR"` 与 `issues`；创建返回 `201`、`userId` 为 A 而非 `forged`、`dueAt` 为 `2026-12-19T12:00:00.000Z`；列表/详情/更新返回 `200` 且更新后 `description` 为 `null`；非法流转返回 `409`、`code: "INVALID_TASK_STATUS_TRANSITION"`；B 的读/改/删均为 `404` 且列表为空；A 删除返回 `200`、`data: null`，再次查询 `404`；开发库无 `p2-smoke-%` 残留用户与任务。

- [ ] **Step 4: 同步 `PROJECT_SPEC.md` 进度与勾选**

更新 `PROJECT_SPEC.md`：

1. 头部当前阶段改为：`> 当前阶段：P2 已完成 → 下一阶段 P8 — 前端应用（MVP 最小闭环）。`
2. 第 2.2 节：`核心业务模块（P2 起）` 改为 `[x]`，注明任务模块（创建/列表/详情/更新/删除/状态流转）。第 2.4 节：`资源访问权限检查` 改为 `[x]`，注明任务归属在 Service 与 SQL 条件中统一校验，无权限与不存在统一 404。
3. 第 4 节阶段表：P2 状态改为 `已完成`，执行时机说明改为 `—`；P8 执行时机改为 `下一步`；表下说明同步“P2 已完成，下一步从 P8.1 开始”。
4. 第 9 节 P2.1–P2.8 的所有子项改为 `[x]`；在 P2.1 补充实际模型说明（UUIDv7 文本主键、`task_status`/`task_priority` 枚举、`timestamptz`、CHECK 非空标题、FK 级联、三个用户维度索引）；在 P2.3 补充默认排序 `createdAt desc` + `id asc` 稳定分页；在 P2.7 写入允许的转换表；在 P2.8 注明分层已落地。
5. 第 14 节：P7.2 `任务状态转换（P2）`、`业务规则（P2）`、`权限判断` 改为 `[x]`；P7.3 `测试任务创建`、`测试任务查询`、`测试任务更新`、`测试任务删除`、`测试权限隔离` 改为 `[x]`，注明由 `apps/server/test/integration/tasks.test.ts` 与 `packages/db/test/task.test.ts` 覆盖。
6. 第 23 节：`已完成` 追加 P2 任务管理核心功能条目；P2.1 勾选；当前阶段改为 `## 当前阶段：P2 已完成，准备进入 P8`；「接下来的执行顺序」移除 P2 步骤，从 P8.1–P8.4 最小前端闭环开始重新编号；第 24 节第二步改为 `第二步：完成任务管理核心功能（P2 已完成，含测试与权限边界）。`，第三步改为当前下一步。

- [ ] **Step 5: 格式化文档并最终检查**

Run:
`pnpm exec biome check --write PROJECT_SPEC.md docs/superpowers/plans/2026-12-19-p2-task-management.md && pnpm lint`
Expected: 格式化成功，`pnpm lint` 0 error。

再检查：`grep -n "P2.*待开始\|任务管理核心功能.*待开始" PROJECT_SPEC.md`
Expected: 无残留的 P2 待开始状态。

- [ ] **Step 6: Commit（等待用户确认后再执行）**

```bash
git add PROJECT_SPEC.md docs/superpowers/plans/2026-12-19-p2-task-management.md
git commit -m "docs: 完成 P2 任务管理并同步开发进度"
```
