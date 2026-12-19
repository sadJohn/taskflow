# P3 项目与协作功能（含 P8.5 协作界面）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 完成 `PROJECT_SPEC.md` 中 P3.1–P3.5 与 P8.5：引入项目、项目成员、项目任务归属、任务负责人、评论与活动记录的后端 API 与数据库模型，并补齐前端项目列表 / 项目详情 / 成员管理 / 任务分配 / 评论与活动记录界面。

**Architecture:** 在现有 Monorepo 分层上垂直扩展：`@repo/shared` 存放项目 / 成员 / 评论 / 活动 Zod 契约与错误码，`@repo/db` 新增 `project`、`project_member`、`comment`、`activity` 表并为 `task` 增加 `project_id` / `assignee_id` 外键，`apps/server` 新增 `projects` / `comments` / `activities` 模块并改造 `tasks` 模块的可见性与权限查询，`apps/web` 按 `features/projects`、`features/comments`、`features/activities` 聚合 API / hooks / 组件并新增 `/projects`、`/projects/$projectId` 路由。权限规则统一由后端在 SQL 条件与 Service 层校验：个人任务（`projectId = null`）仅创建者可见；项目任务对项目成员可见，成员可读写项目内任务；只有 `owner` 可更新 / 删除项目、增删成员；无权限访问项目统一按 404 处理（不暴露存在性），成员越权操作项目统一 403。

**Tech Stack:** 现有全栈栈（TypeScript strict、NestJS + NodeAdapter、Drizzle ORM + PostgreSQL、Zod 4、Vitest、Vite + React 19 + TanStack Router/Query + ky + react-hook-form + Tailwind + shadcn 风格组件 + i18next + sonner）。本计划**不引入任何新依赖**。

**Spec:** `/Users/wangty/Workspace/taskflow/PROJECT_SPEC.md`（第 1.3、3、4、10、15 P8.5、18、19、23、24 节）；工程规范见 `/Users/wangty/Workspace/taskflow/AGENTS.md`。

## Global Constraints

- 使用 `pnpm`，禁止 `npm` / `yarn`；**本计划不安装任何新依赖**（现有图标、toast、表单、i18n、测试栈已足够），禁止引入重叠替代品（不装 lodash / axios / Prisma 等）。
- TypeScript `strict: true`、`noUncheckedIndexedAccess: true`、`verbatimModuleSyntax: true`，禁止 `any`；类型导入必须用 `import type`；跨包仅通过 `@repo/shared`、`@repo/db`（前端禁止引用 `@repo/db`），`apps/web` 内使用 `@/` 别名，`apps/server` 内一律使用相对路径 `.js` 后缀导入（运行时不解析 `@/`）。
- 后端所有 REST 响应经全局 `ResponseInterceptor` 包装，错误统一抛 `BusinessException(ErrorCode, MessageKey, params?, HttpStatus)`；**禁止硬编码错误文案**，每个新增 `messageKey` 必须同步补齐 `apps/server/src/common/i18n/messages.ts` 的 `zh-CN` / `en-US`，以及 `apps/web/src/i18n/locales/{zh-CN,en-US}.json`（前端 `toastError` 按 `messageKey` 本地翻译）；中英文 Key 必须完全一致（`test/i18n/locales.test.ts`）。
- 时间字段：业务表统一 `timestamp(..., { withTimezone: true })`；响应 DTO 为 UTC ISO 字符串；入参接受带偏移 ISO 8601，服务端转 UTC 存储（沿用 P2 约定）。
- 权限约定（19.7）：客户端传入的 `userId` / `ownerId` / `authorId` / `actorId` 一律不可信，创建时由服务端写入当前用户；单资源访问必须带可见性条件查询，**资源不存在与无权访问统一 404**（`ErrorCode.NotFound`）；仅对“可见但操作受限”的场景（非 owner 修改/删除项目、管理成员）返回 403（`ErrorCode.Forbidden` + `MessageKey.Forbidden`）。
- SQL 安全：`sql.raw` 仅用于白名单枚举校验后的排序方向；搜索关键词转义复用 `escapeLikePattern`；`inArray` 子查询用于成员可见性，禁止先全表查询再应用层过滤。
- 数据库变更流程：修改 `packages/db/src/schema` → 修改 `packages/db/src/schema/index.ts` 导出 → `pnpm --filter @repo/db db:generate` 生成迁移 → 检查迁移 SQL → `pnpm --filter @repo/db db:migrate` 在开发库执行 → 更新并运行 `@repo/db` 测试（测试使用独立测试库 `TEST_DATABASE_URL`，禁止触碰开发库）。
- 测试隔离：`packages/db/test` 每个用例 `TRUNCATE` 相关表；`apps/server/test/integration/*.test.ts` 使用各自独立测试库（任务 `taskflow_tasks_test`、项目 `taskflow_projects_test`），每个新集成测试文件必须使用独立库名，避免 Vitest 并行测试互相干扰。
- 前端：业务请求只经 `@/lib/api-client` 的 `request<T>`；服务端状态只用 TanStack Query；表单用 `react-hook-form` + `zodResolver`，提交按钮 pending 时 `disabled` + `Loader2`；文案全部走 i18next（`zh-CN` 为类型基准，`en-US` 同步补齐）；toast 统一 `toastSuccess` / `toastError`。路由文件保持精简，业务逻辑放 `features/<domain>`。
- 任务完成后运行 `pnpm exec biome check --write <files>` 与 `pnpm lint`；每个任务一个 Conventional Commits 提交，但**不自行执行 `git commit`**，等待用户审核通过后再提交。
- 涉及跨包变更时先按任务清单修改，保持前后端类型 100% 同步；至少在本任务内可独立运行测试验证。

## 关键设计决策（实现前必读）

1. **个人任务与项目任务共存**：`task.project_id` 可空。`project_id IS NULL` 即原个人任务，仅 `task.user_id = 当前用户` 可见；`project_id` 非空为项目任务，项目成员均可见且可创建 / 更新 / 删除（沿用协作场景的成员平等写权限；项目本身的更新 / 删除与成员管理仅 `owner` 可做）。
2. **任务可见性 SQL 条件**：`or(and(isNull(task.projectId), eq(task.userId, userId)), inArray(task.projectId, select projectMember.projectId where projectMember.userId = userId))`，列表、详情、更新、删除统一使用，避免遗漏权限分支。
3. **角色**：`owner`（项目创建者，唯一，写入 `project_member` 行）与 `member`；P3 不做所有权转移，`owner` 不可被移除；移除成员时在同一事务内将其在项目内的任务 `assignee_id` 置空（`updated_at` 更新）。
4. **删除项目**：数据库外键 `task.project_id → project.id ON DELETE CASCADE`，删除项目级联删除其任务；`comment.task_id → task.id ON DELETE CASCADE`；`activity.project_id → project.id ON DELETE CASCADE`；`activity.task_id → task.id ON DELETE SET NULL`（保留项目活动流中的删除记录，`activity.data.taskId` 保存原任务 ID 与标题）。
5. **任务负责人规则**：仅项目任务可设置 `assigneeId`；`assigneeId` 必须是当前项目成员；个人任务传非空 `assigneeId` 返回 400 `INVALID_TASK_ASSIGNEE`（`task.error.assignee_requires_project`）；负责人不是项目成员返回 400 `INVALID_TASK_ASSIGNEE`（`task.error.assignee_not_member`）。更新任务时修改 `projectId`（迁移 / 移出项目）且未显式传 `assigneeId` 时自动清空负责人；显式传 `assigneeId` 则按其值校验后写入。传 `null` 表示取消分配。用户被移除出项目时其负责的任务自动取消分配；用户账号删除时 `task.assignee_id ON DELETE SET NULL`。
6. **添加成员按邮箱**：`POST /api/projects/:id/members` 入参 `{ email }`，服务端查 `user` 表；用户不存在 404（`project.error.user_not_found`）；重复添加依赖 `project_member(project_id, user_id)` 复合主键，使用 `onConflictDoNothing().returning()` 返回空即 409（`PROJECT_MEMBER_EXISTS`），天然防并发重复。
7. **移除成员**：仅 owner 可操作；目标为 owner 返回 409（`PROJECT_OWNER_CANNOT_BE_REMOVED`）；目标非成员返回 404（`project.error.member_not_found`）；成功后事务内取消该成员在项目内任务的负责人。`userId` 为被移除用户 ID。
8. **评论**：嵌套路由 `POST/GET /api/tasks/:taskId/comments`；任务访问权限复用任务可见性（不可见 / 不存在统一 404 `task.error.not_found`）；`authorId` 取当前用户；列表按 `created_at desc, id desc` 分页并返回 `authorName`。P3 不实现评论编辑 / 删除。
9. **活动记录**：`activity` 表记录关键任务变更与评论：类型 `task_created`、`task_updated`、`task_deleted`、`comment_created`。`data` 为 JSONB：`{ taskId, title, commentId?, changes?: [{ field, from, to }] }`，`changes` 只记录实际发生变化的字段（`title` / `description` / `status` / `priority` / `dueAt` / `projectId` / `assigneeId`，值统一规范化为 `string | null`，如日期用 ISO 字符串）。查询接口：`GET /api/tasks/:id/activities`（任务可访问即可，个人任务也可查询）与 `GET /api/projects/:id/activities`（项目成员即可），均按 `created_at desc, id desc` 分页并关联返回 `actorName`。写操作与活动写入的事务原子性待 P6.1 统一处理，本计划保持与现有任务写路径一致（先写业务数据再写活动）。
10. **成员列表不分页**：`GET /api/projects/:id/members` 返回 `ProjectMemberDto[]`（`data` 为数组，仍由统一响应包装），因前端负责人下拉需要完整成员列表；项目 / 任务 / 评论 / 活动列表分页。
11. **排序白名单**：项目列表排序字段 `z.enum(['createdAt', 'updatedAt'])` 默认 `createdAt desc`，次级排序 `id asc`；任务列表延续已有；评论 / 活动固定 `createdAt desc, id desc`。
12. **项目角色进入 DTO**：`ProjectDto` 包含当前请求者在该项目的 `role`，列表通过 `project` join `project_member`（当前用户）取得；`findVisibleById` 同样返回带 `role` 的记录，供前端控制 owner 专属按钮与后端 owner 校验。

## Review Focus

- 非项目成员拿到项目 / 项目任务 / 项目评论 / 项目活动 ID 直接访问时必须是 404（不得返回 403 或泄漏存在性）；被移出项目后立即失去项目与项目任务访问权（Task 2/3/5 集成测试）。
- 个人任务（`projectId = null`）不能被项目成员或任何其他用户读写，也不能通过设置 `projectId` / `assigneeId` 越权（Task 3/4 服务端单测 + 集成测试）。
- 非 owner 成员修改 / 删除项目、增删成员必须返回 403；owner 不能被移除（409）；重复添加成员 / 并发重复添加必须 409 而非 500 或产生重复行（Task 2 集成测试）。
- 修改任务项目归属时负责人不得残留为原项目成员：移出项目或跨项目移动但未显式传 `assigneeId` 时必须清空负责人；显式传入非目标项目成员的负责人必须 400；个人任务带负责人必须 400（Task 4 单测与集成测试）。
- 移除项目成员后，其负责的项目任务 `assigneeId` 必须变为 `null` 且 `updatedAt` 更新；删除项目后其任务、评论、活动全部级联清理，不残留孤儿数据；删除任务后项目活动流仍保留 `task_deleted` 记录（`taskId` 置空、`data.taskId/title` 可读）（Task 4/5 集成测试）。
- 活动记录必须只包含真实变更并正确记录 `from → to`；更新无实际变化时不得刷出空活动；评论创建要记录 `comment_created`（Task 5 单测 + 集成测试）。
- 前端项目 / 任务 / 成员表单中的空字符串选择必须转换为 `null` 提交（如 `projectId=""`、`assigneeId=""`），编辑项目任务切换项目后负责人不得保留旧值导致 400；pending 期间按钮禁用并展示 `Loader2`（Task 8 `task-form` 单测与冒烟）。

---

## File Structure（新增 / 修改总览）

```text
packages/shared/src/
├── schemas/
│   ├── project.ts                 # 新增：项目枚举/CRUD/列表查询/成员契约
│   ├── comment.ts                 # 新增：评论 DTO/创建/列表查询
│   ├── activity.ts                # 新增：活动类型/数据/字段变更/DTO/列表查询
│   └── task.ts                    # 修改：TaskDto/Create/Update/ListQuery 增加 projectId、assigneeId
├── errors/{error-codes,message-keys}.ts # 修改：新增项目成员、任务负责人错误码与 Key
└── index.ts                       # 修改：导出新 schema

packages/db/
├── src/schema/
│   ├── project.ts                 # 新增：project / project_member 表与枚举
│   ├── comment.ts                 # 新增：comment 表
│   ├── activity.ts                # 新增：activity 表与枚举
│   ├── task.ts                    # 修改：projectId / assigneeId 外键 + project 索引
│   └── index.ts                   # 修改：导出新表
├── drizzle/<timestamp>_*/         # 新增：3 个迁移（项目成员、任务项目关联、任务负责人、评论活动）
└── test/                          # 修改 / 新增：task.test.ts、project.test.ts、collaboration.test.ts

apps/server/src/
├── common/i18n/messages.ts        # 修改：新增错误文案（zh-CN / en-US）
├── modules/
│   ├── projects/                  # 新增：project.controller / project.service / project.repository / project-member.repository / project.module.ts
│   ├── activities/                # 新增：activity.repository.ts / activity.mapper.ts / activity.module.ts
│   ├── comments/                  # 新增：comment.controller / comment.service / comment.repository / comment.module.ts
│   ├── tasks/                     # 修改：controller / service / repository / module
│   └── app.module.ts              # 修改：导入 ProjectModule / CommentModule
└── test/
    ├── integration/helpers.ts     # 修改：新增 projects 作用域测试库辅助函数
    ├── integration/projects.test.ts # 新增：项目 / 成员 / 任务 / 评论 / 活动集成测试
    └── modules/                   # 新增 / 修改：projects、comments、tasks 单元测试

apps/web/src/
├── routes/_auth/
│   ├── projects/index.tsx         # 新增：项目列表
│   ├── projects/$projectId.tsx    # 新增：项目详情
│   └── tasks/{index,$taskId}.tsx  # 修改：项目归属 / 负责人 / 评论 / 活动
├── components/
│   ├── pagination.tsx             # 新增：通用分页组件
│   └── layout/app-header.tsx      # 修改：新增项目导航
├── features/
│   ├── projects/                  # 新增：project-api/query/hooks/form + components/*
│   ├── comments/                  # 新增：comment-api/hooks/form + components/task-comments.tsx
│   ├── activities/                # 新增：activity-api/hooks/format + components/{activity-list,task-activity-section,project-activity-section}.tsx
│   └── tasks/                     # 修改：task-api/form/form-dialog/detail 等
├── i18n/locales/{zh-CN,en-US}.json # 修改：新增文案与错误 Key
└── test/features/                 # 新增 / 修改：projects / comments / activities / tasks 单测
```

---

### Task 1: P3.1 项目模型与项目 CRUD API

**Files:**

- Create: `packages/shared/src/schemas/project.ts`
- Modify: `packages/shared/src/index.ts`
- Modify: `packages/shared/src/errors/error-codes.ts`
- Modify: `packages/shared/src/errors/message-keys.ts`
- Create: `packages/shared/test/schemas/project.test.ts`
- Create: `packages/db/src/schema/project.ts`
- Modify: `packages/db/src/schema/index.ts`
- Create: `packages/db/drizzle/<timestamp>_<name>/`（由 `db:generate` 生成）
- Create: `packages/db/test/project.test.ts`
- Create: `apps/server/src/modules/projects/project.repository.ts`
- Create: `apps/server/src/modules/projects/project.service.ts`
- Create: `apps/server/src/modules/projects/project.controller.ts`
- Create: `apps/server/src/modules/projects/project.module.ts`
- Modify: `apps/server/src/common/i18n/messages.ts`
- Modify: `apps/server/src/app.module.ts`
- Modify: `apps/server/test/integration/helpers.ts`
- Create: `apps/server/test/integration/projects.test.ts`
- Create: `apps/server/test/modules/projects/project.service.test.ts`
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`en-US.json`（新增 `project.error.not_found`）

**Interfaces:**

- Consumes: `@/` 无关的服务端基础：`Database`、`DATABASE` token、`DatabaseModule`、`AuthGuard`、`@CurrentUser()`、`ZodValidationPipe`、`BusinessException`、`ErrorCode` / `MessageKey`、`paginate` / `toOffsetPagination` / `escapeLikePattern`、`uuidv7`、`schema.user`
- Produces:
  - `@repo/shared`：`PROJECT_STATUSES`、`projectStatusSchema`、`ProjectStatus`、`PROJECT_ROLES`、`projectRoleSchema`、`ProjectRole`、`PROJECT_NAME_MAX_LENGTH = 100`、`PROJECT_DESCRIPTION_MAX_LENGTH = 2000`、`projectSchema`、`ProjectDto`、`createProjectSchema`、`CreateProjectInput`、`updateProjectSchema`、`UpdateProjectInput`、`projectListQuerySchema`、`ProjectListQuery`、`projectMemberSchema`、`ProjectMemberDto`、`addProjectMemberSchema`、`AddProjectMemberInput`
  - `ProjectRepository`：
    - `createWithOwner(input: CreateProjectRecord): Promise<ProjectRow>`（同事务插入 `project` 与 owner 的 `project_member` 行）
    - `listVisibleToUser(userId: string, query: ProjectListQuery): Promise<{ items: ProjectWithRoleRow[]; total: number }>`
    - `findVisibleById(id: string, userId: string): Promise<ProjectWithRoleRow | null>`
    - `findRole(projectId: string, userId: string): Promise<ProjectRole | null>`
    - `updateById(id: string, patch: UpdateProjectRecord): Promise<ProjectRow | null>`
    - `deleteById(id: string): Promise<boolean>`
  - `ProjectService`：`create` / `list` / `get` / `update` / `remove`（签名同 TaskDto 模式）；`assertMember(projectId: string, userId: string): Promise<ProjectRole>`（非成员抛 404 `project.error.not_found`）；`isMember(projectId: string, userId: string): Promise<boolean>`；`assertOwner` 私有方法（非成员 404、非 owner 403）；`ProjectModule` 在 `exports` 中导出 `ProjectService`
  - 路由：`POST /api/projects`、`GET /api/projects`、`GET /api/projects/:id`、`PATCH /api/projects/:id`、`DELETE /api/projects/:id`

- [ ] **Step 1: 编写 shared 失败测试并实现项目契约 / 错误码**

`packages/shared/test/schemas/project.test.ts` 覆盖精确断言：

```ts
import { describe, expect, it } from 'vitest'
import {
  addProjectMemberSchema,
  createProjectSchema,
  projectListQuerySchema,
  updateProjectSchema,
} from '../../src/schemas/project.js'

it('createProjectSchema 裁剪名称、默认 status=active、description 省略/ null 等价', () => {
  expect(createProjectSchema.parse({ name: '  协作项目  ' })).toEqual({
    name: '协作项目',
    status: 'active',
  })
  expect(createProjectSchema.parse({ name: 'x', description: null }).description).toBeNull()
})
it('拒绝空白/超长名称、超长描述与非法状态', () => {
  expect(createProjectSchema.safeParse({ name: '   ' }).success).toBe(false)
  expect(createProjectSchema.safeParse({ name: 'a'.repeat(101) }).success).toBe(false)
  expect(createProjectSchema.safeParse({ name: 'x', description: 'a'.repeat(2001) }).success).toBe(
    false,
  )
  expect(createProjectSchema.safeParse({ name: 'x', status: 'done' }).success).toBe(false)
})
it('updateProjectSchema 要求至少一个字段，允许 description 置 null', () => {
  expect(updateProjectSchema.safeParse({}).success).toBe(false)
  expect(updateProjectSchema.parse({ description: null })).toEqual({ description: null })
})
it('projectListQuerySchema 默认分页与排序，拒绝非法状态/排序字段', () => {
  expect(projectListQuerySchema.parse({})).toEqual({
    page: 1,
    pageSize: 20,
    sortBy: 'createdAt',
    sortOrder: 'desc',
  })
  expect(
    projectListQuerySchema.parse({ status: 'archived', sortBy: 'updatedAt', sortOrder: 'asc' })
      .sortBy,
  ).toBe('updatedAt')
  expect(projectListQuerySchema.safeParse({ status: 'done' }).success).toBe(false)
  expect(projectListQuerySchema.safeParse({ sortBy: 'name' }).success).toBe(false)
})
it('addProjectMemberSchema 去空格、小写化并校验邮箱', () => {
  expect(addProjectMemberSchema.parse({ email: '  Foo@Bar.COM ' })).toEqual({
    email: 'foo@bar.com',
  })
  expect(addProjectMemberSchema.safeParse({ email: 'not-an-email' }).success).toBe(false)
})
```

- [ ] **Step 2: 运行 shared 测试确认失败**

Run: `pnpm --filter @repo/shared test -- test/schemas/project.test.ts`
Expected: FAIL（`schemas/project` 模块不存在）

- [ ] **Step 3: 实现 `packages/shared/src/schemas/project.ts` 并更新 errors / index**

`project.ts` 定义（值严格按此命名）：

- 枚举与上限：`PROJECT_STATUSES = ['active', 'archived'] as const`、`PROJECT_ROLES = ['owner', 'member'] as const`、`PROJECT_NAME_MAX_LENGTH = 100`、`PROJECT_DESCRIPTION_MAX_LENGTH = 2000`
- `projectSchema`：`{ id: string, name: string, description: string | null, status: projectStatusSchema, ownerId: string, role: projectRoleSchema, createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() }`
- `createProjectSchema`：`name: z.string().trim().min(1).max(PROJECT_NAME_MAX_LENGTH)`、`description: z.string().max(PROJECT_DESCRIPTION_MAX_LENGTH).nullable().optional()`、`status: projectStatusSchema.default('active')`
- `updateProjectSchema`：三个字段均可选（`name` 同上 trim/min/max、`description` nullable optional、`status` optional），`.refine((v) => Object.keys(v).length > 0)`
- `projectListQuerySchema`：`paginationQuerySchema.extend({ status: projectStatusSchema.optional(), sortBy: z.enum(['createdAt', 'updatedAt']).default('createdAt'), sortOrder: sortOrderSchema.default('desc') })`
- `projectMemberSchema`：`{ projectId, userId, email, name, role: projectRoleSchema, joinedAt: z.iso.datetime() }`
- `addProjectMemberSchema`：`z.object({ email: z.string().trim().toLowerCase().pipe(z.email()) })`
- 每个 schema 通过 `z.infer` 导出对应类型（`ProjectDto`、`CreateProjectInput`、`UpdateProjectInput`、`ProjectListQuery`、`ProjectMemberDto`、`AddProjectMemberInput` 等）
- `index.ts` 增加 `export * from './schemas/project.js'`
- `error-codes.ts` 增加 `ProjectMemberExists: 'PROJECT_MEMBER_EXISTS'`、`ProjectOwnerCannotBeRemoved: 'PROJECT_OWNER_CANNOT_BE_REMOVED'`（后两项在 Task 2 使用）；`message-keys.ts` 增加 `ProjectNotFound: 'project.error.not_found'`、`ProjectUserNotFound: 'project.error.user_not_found'`、`ProjectMemberNotFound: 'project.error.member_not_found'`、`ProjectMemberExists: 'project.error.member_exists'`、`ProjectOwnerCannotBeRemoved: 'project.error.owner_cannot_be_removed'`

Run: `pnpm --filter @repo/shared test -- test/schemas/project.test.ts`
Expected: PASS

- [ ] **Step 4: 编写数据库表与测试，生成并执行迁移**

`packages/db/src/schema/project.ts`：

- `projectStatusEnum = pgEnum('project_status', PROJECT_STATUSES)`、`projectRoleEnum = pgEnum('project_role', PROJECT_ROLES)`
- `project` 表：`id`（text PK）、`ownerId`（text，`references(() => user.id, { onDelete: 'cascade' })`，非空）、`name`（text 非空）、`description`（text 可空）、`status`（`projectStatusEnum('status').default('active').notNull()`）、`createdAt` / `updatedAt`（`timestamp(..., { withTimezone: true }).defaultNow().notNull()`）；索引 `project_owner_id_idx(userId)`，CHECK `project_name_non_empty`: `char_length(btrim(name)) > 0`
- `projectMember` 表（表名 `project_member`）：`projectId`（text 非空，FK `project.id` cascade）、`userId`（text 非空，FK `user.id` cascade）、`role`（`projectRoleEnum('role').default('member').notNull()`）、`joinedAt`（timestamptz 默认当前时间非空）；复合主键 `primaryKey({ columns: [table.projectId, table.userId] })`（防重复添加）；索引 `project_member_user_id_idx(userId)`
- `schema/index.ts` 增加 `export * from './project.js'`

迁移命令：

```bash
pnpm --filter @repo/db db:generate
pnpm --filter @repo/db db:migrate
```
检查生成的迁移 SQL 包含两张表、两个枚举、复合主键、两个索引与 CHECK；确认后保留迁移文件。

`packages/db/test/project.test.ts` 精确断言：

- 默认 `status='active'`，名称空白被 CHECK 拒绝（错误 `cause.code === '23514'`）
- 同一 `(project_id, user_id)` 重复插入被复合主键拒绝（`cause.code === '23505'`）
- 删除 `project` 级联删除其 `project_member` 行；删除 `user` 级联删除其创建的项目

Run: `pnpm --filter @repo/db test -- test/project.test.ts`
Expected: PASS

- [ ] **Step 5: 实现服务端 ProjectRepository / ProjectService / ProjectController / ProjectModule**

- `project.repository.ts`：
  - `export type ProjectRow = typeof schema.project.$inferSelect`；`export type ProjectWithRoleRow = ProjectRow & { role: ProjectRole }`
  - `createWithOwner(input)` 使用 `this.db.transaction(async (tx) => { ... })`：插入 `schema.project` 返回 project 行，再插入 `schema.projectMember`（role: `'owner'`）；任一 `returning()` 为空直接 `throw new Error('项目创建未返回记录')`
  - `listVisibleToUser(userId, query)`：`innerJoin(schema.projectMember, and(eq(projectMember.projectId, project.id), eq(projectMember.userId, userId)))`，条件可选 `eq(project.status, query.status)`，先 `count(*)::int` 算 total，排序 `sql`${SORT_COLUMNS[query.sortBy]} ${sql.raw(query.sortOrder)}`` + `asc(project.id)`，`toOffsetPagination(query)` 分页；返回 `{ items, total }`，每项带 `role`
  - `findVisibleById` 同上 join 条件 + `eq(project.id, id)` 限制 1 条
  - `findRole(projectId, userId)` 查 `projectMember` 返回 `row?.role ?? null`
  - `updateById(id, patch)` set `{ ...patch, updatedAt: new Date() }` returning 单行或 null
  - `deleteById(id)` delete returning id 判断 length
- `project.service.ts`：`toProjectDto(row: ProjectWithRoleRow | (ProjectRow & { role: ProjectRole }))` 映射 UTC ISO；`create` 用 `uuidv7()`，`description: input.description ?? null`，返回 `toProjectDto({ ...row, role: 'owner' })`；`list` 调用 `paginate`；`get` 用 `findVisibleById` 无行抛 `projectNotFound()`；`assertMember` 用 `findRole` 无值抛 404 `projectNotFound()`；`isMember` 返回 `(await findRole) !== null`；私有 `requireOwner(projectId, userId)`：`findVisibleById` 为空抛 404，`role !== 'owner'` 抛 `new BusinessException(ErrorCode.Forbidden, MessageKey.Forbidden, undefined, HttpStatus.FORBIDDEN)`，否则返回项目行；`update`/`remove` 先 `requireOwner`，更新 / 删除无行抛 404
- `project.controller.ts`：`@Controller('projects')`、`@UseGuards(AuthGuard)`，注入 `ProjectService`（biome-ignore 运行时注入注释同 `task.controller.ts`）；`@Post()`、`@Get()`、`@Get(':id')`、`@Patch(':id')`、`@Delete(':id')`（Delete 返回 `null`）
- `project.module.ts`：`imports: [DatabaseModule]`，`controllers: [ProjectController]`，`providers: [ProjectRepository, ProjectService]`，`exports: [ProjectService]`；`app.module.ts` 的 `imports` 增加 `ProjectModule`
- `messages.ts`：`zh-CN` 增加 `'project.error.not_found': '项目不存在'`、`'project.error.user_not_found': '用户不存在'`、`'project.error.member_not_found': '项目成员不存在'`、`'project.error.member_exists': '该用户已是项目成员'`、`'project.error.owner_cannot_be_removed': '项目所有者不能被移除'`；`en-US` 增加对应英文（`Project not found` / `User not found` / `Project member not found` / `User is already a member of this project` / `Project owner cannot be removed`）。同步在 `apps/web/src/i18n/locales/{zh-CN,en-US}.json` 增加 `project.error.*` 同名 Key（前端翻译值可与后端用语一致）。

- [ ] **Step 6: 编写服务端单测与集成测试**

`apps/server/test/modules/projects/project.service.test.ts` 用 `vi.hoisted` mock `ProjectRepository`（方法：`createWithOwner`、`listVisibleToUser`、`findVisibleById`、`findRole`、`updateById`、`deleteById`）并精确断言：

- `create('u1', { name: '  项目  ', description: undefined, status: 'active' })` 传仓储 `ownerId: 'u1'`、`description: null`、`name: '项目'`、id 为 UUID，返回 `role: 'owner'` 与 ISO 时间
- `list` 把仓储 `items`/`total` 经 `paginate` 映射为 DTO（含 `role`、UTC ISO）
- `get` 仓储返回 null → 抛 `BusinessException`（`code: NOT_FOUND`、`messageKey: project.error.not_found`、`status 404`）
- `update` / `remove`：非成员（`findVisibleById` 返回 null）→ 404；成员但 `role: 'member'` → 403 `FORBIDDEN`；owner → 调用 `updateById` / `deleteById`；`update` 更新无行 → 404；`remove` 删除无行 → 404

`apps/server/test/integration/helpers.ts` 新增：

- `resolveScopedTestDatabaseUrl(rawUrl: string | undefined, scope: string): string`（在 `assertTestDatabaseName` 之后把数据库名从 `<base>_test` 改为 `<base>_${scope}_test`）
- `resolveTasksTestDatabaseUrl` 改为委托 `resolveScopedTestDatabaseUrl(rawUrl, 'tasks')`（保持现有导出与行为不变）
- 新增 `loadProjectsTestDatabaseUrl()`（读取 `.env` 后调用 `resolveScopedTestDatabaseUrl(process.env.TEST_DATABASE_URL, 'projects')`）、`dropProjectsTestDatabase(url)`、`recreateProjectsTestDatabase(url)`（内部复用 `withAdminClient` 逻辑，可抽出私有 `recreateTestDatabase`/`dropTestDatabase` 供两个作用域共享）

`apps/server/test/integration/projects.test.ts`：

- `beforeAll`：`recreateProjectsTestDatabase` + `migrate(db, { migrationsFolder: 指向 packages/db/drizzle })`；`beforeEach`：`TRUNCATE TABLE "activity","comment","task","project_member","project","user" RESTART IDENTITY CASCADE`（若后续表尚未创建，Task 1 阶段先 TRUNCATE 已有表 `"project_member","project","user"`，Task 3–5 再逐步加入新表名）；种子用户 `u1`/`u2`
- `const service = new ProjectService(new ProjectRepository(db))`（Task 2 起补 `new ProjectMemberRepository(db)` 参数）
- 用例：
  1. 创建项目后自动写入 owner 成员行；`list('u1')` 仅返回其参与项目并带 `role`；`list('u2')` 为空
  2. `get` 按 `status` 筛选、分页与排序稳定（createdAt 相同按 id asc）
  3. `u2` 访问 `u1` 项目 `get/update/remove` 均 404；`u2` 作为 member 加入后 `get` 成功但 `update/remove` 403（需先直接插入 `projectMember` 行准备数据）
  4. `update` 修改名称 / 描述置 null / status archived 生效且 `updatedAt` 变化；`remove` 后 `get` 404，成员关系被级联删除

Run:

```
pnpm --filter @repo/server test -- test/modules/projects/project.service.test.ts test/integration/projects.test.ts
```
Expected: PASS

- [ ] **Step 7: 提交（等待用户确认后再执行）**

```bash
git add packages/shared packages/db apps/server apps/web/src/i18n/locales
git commit -m "feat: 实现项目模型与项目 CRUD API"
```

---

### Task 2: P3.2 项目成员管理 API

**Files:**

- Create: `apps/server/src/modules/projects/project-member.repository.ts`
- Modify: `apps/server/src/modules/projects/project.service.ts`
- Modify: `apps/server/src/modules/projects/project.controller.ts`
- Modify: `apps/server/src/modules/projects/project.module.ts`
- Modify: `apps/server/test/modules/projects/project.service.test.ts`
- Modify: `apps/server/test/integration/projects.test.ts`
- Modify: `apps/server/test/modules/projects/project-member.service.test.ts`（可并入 project.service.test.ts；若新建则独立文件）

**Interfaces:**

- Consumes: Task 1 的 `project_member` 表、`ProjectRepository.findVisibleById`、`ProjectService`、`addProjectMemberSchema` / `ProjectMemberDto`、`ErrorCode.ProjectMemberExists` / `ProjectOwnerCannotBeRemoved` 与对应 `MessageKey`
- Produces:
  - `ProjectMemberRepository`（`@Inject(DATABASE) db`）：
    - `listByProject(projectId: string): Promise<ProjectMemberRow[]>`（`innerJoin(schema.user, eq(user.id, projectMember.userId))`，字段 `projectId` / `userId` / `email` / `name` / `role` / `joinedAt`，排序 `asc(joinedAt), asc(userId)`）
    - `findUserByEmail(email: string): Promise<{ id: string; name: string; email: string } | null>`
    - `addMember(projectId: string, userId: string): Promise<{ projectId: string; userId: string; role: ProjectRole; joinedAt: Date } | null>`（`insert(...).values({ projectId, userId, role: 'member' }).onConflictDoNothing().returning()`，无行返回 null）
    - `removeMember(projectId: string, userId: string): Promise<boolean>`（Task 2 先单表删；Task 4 改为事务内取消负责人）
  - `ProjectService` 新方法：
    - `listMembers(userId: string, projectId: string): Promise<ProjectMemberDto[]>`（`assertMember` 后查询）
    - `addMember(userId: string, projectId: string, input: AddProjectMemberInput): Promise<ProjectMemberDto>`
    - `removeMember(userId: string, projectId: string, targetUserId: string): Promise<void>`
  - `ProjectService` 构造签名变为 `constructor(repository: ProjectRepository, memberRepository: ProjectMemberRepository)`
  - 路由：`GET /api/projects/:id/members`、`POST /api/projects/:id/members`、`DELETE /api/projects/:id/members/:userId`
  - `ProjectModule` providers 增加 `ProjectMemberRepository`（是否导出取决于 Task 5 是否需要；Task 5 活动不依赖成员仓储，不导出即可）

- [ ] **Step 1: 扩展项目服务单测（先写失败断言）**

在 `project.service.test.ts` 增加 mock `memberRepository`（`listByProject`、`findUserByEmail`、`addMember`、`removeMember`），用例断言：

- `listMembers('u1','p1')`：调用 `assertMember`（`findRole` 返回 `'member'` 即可）后返回仓储成员数组（`joinedAt` 映射为 ISO）
- 非成员调用 `listMembers` → 404 `project.error.not_found`
- `addMember`：
  - owner + 邮箱小写输入：`findUserByEmail('foo@bar.com')` 返回用户 → 调用 `addMember('p1','u2')`，返回 `role: 'member'`、`joinedAt` ISO、email/name 取自用户
  - 非 owner member → 403 `common.forbidden`
  - 非成员 → 404
  - `findUserByEmail` 返回 null → 404 `project.error.user_not_found`
  - `addMember` 返回 null（冲突）→ 409 `PROJECT_MEMBER_EXISTS` / `project.error.member_exists`
- `removeMember`：
  - 目标为 `project.ownerId` → 409 `PROJECT_OWNER_CANNOT_BE_REMOVED` / `project.error.owner_cannot_be_removed`
  - 目标非成员（`removeMember` 返回 false）→ 404 `project.error.member_not_found`
  - owner 移除普通成员 → 调用仓储且不抛错

- [ ] **Step 2: 实现成员仓储、服务与路由**

- `project-member.repository.ts`：按 Interfaces 定义实现；`ProjectMemberRow` 导出供服务映射；`listByProject` 使用 `select({ projectId: projectMember.projectId, userId: projectMember.userId, email: user.email, name: user.name, role: projectMember.role, joinedAt: projectMember.joinedAt })`
- `project.service.ts`：
  - 私有 `toMemberDto(row): ProjectMemberDto`
  - `addMember`：`await this.requireOwner(projectId, userId)`；`const target = await this.memberRepository.findUserByEmail(input.email)`，无则 `projectUserNotFound()` 404；`const inserted = await this.memberRepository.addMember(projectId, target.id)`，无则 `new BusinessException(ErrorCode.ProjectMemberExists, MessageKey.ProjectMemberExists, undefined, HttpStatus.CONFLICT)`；返回 `{ projectId, userId: target.id, email: target.email, name: target.name, role: inserted.role, joinedAt: inserted.joinedAt.toISOString() }`
  - `removeMember`：`const project = await this.requireOwner(projectId, userId)`；`if (targetUserId === project.ownerId) throw new BusinessException(ErrorCode.ProjectOwnerCannotBeRemoved, MessageKey.ProjectOwnerCannotBeRemoved, undefined, HttpStatus.CONFLICT)`；`const removed = await this.memberRepository.removeMember(projectId, targetUserId)`，false 抛 `projectMemberNotFound()` 404（`ErrorCode.NotFound` + `MessageKey.ProjectMemberNotFound`）
  - `listMembers`：`await this.assertMember(projectId, userId)` 后返回映射数组
- `project.controller.ts` 增加：
  - `@Get(':id/members') listMembers(@CurrentUser() user, @Param('id') id): Promise<ProjectMemberDto[]>`
  - `@Post(':id/members') addMember(@CurrentUser() user, @Param('id') id, @Body(new ZodValidationPipe(addProjectMemberSchema)) body: AddProjectMemberInput): Promise<ProjectMemberDto>`
  - `@Delete(':id/members/:userId') removeMember(@CurrentUser() user, @Param('id') id, @Param('userId') userId): Promise<null>`
- `project.module.ts` 注册 `ProjectMemberRepository`

- [ ] **Step 3: 扩展集成测试**

在 `projects.test.ts` 用真实仓储构造服务（`new ProjectService(new ProjectRepository(db), new ProjectMemberRepository(db))`）增加：

- owner 添加 `u2` 成功（按邮箱、大小写与空格规范化）；列表包含 owner 与 `u2` 且 owner 在前（joinedAt 更早）
- 重复添加 `u2` 409 `PROJECT_MEMBER_EXISTS`；不存在邮箱 404 `project.error.user_not_found`
- 非 owner 的 `u2` 添加 / 移除成员 403 `common.forbidden`
- 非成员 `u3` 查询成员列表 404
- owner 移除自己 409 `PROJECT_OWNER_CANNOT_BE_REMOVED`；移除不存在成员 404 `project.error.member_not_found`
- owner 移除 `u2` 后成员列表仅剩 owner，且 `u2` 访问项目 `get` 404
- 清扫/前置种子增加第三个用户 `u3`（`u3@example.com`）

Run:

```
pnpm --filter @repo/server test -- test/modules/projects test/integration/projects.test.ts
```
Expected: PASS

- [ ] **Step 4: 提交（等待用户确认后再执行）**

```bash
git add apps/server packages/shared apps/web/src/i18n/locales
git commit -m "feat: 实现项目成员管理 API"
```

---

### Task 3: P3.3 项目任务关联与访问控制

**Files:**

- Modify: `packages/shared/src/schemas/task.ts`
- Modify: `packages/shared/test/schemas/task.test.ts`
- Modify: `packages/db/src/schema/task.ts`
- Create: `packages/db/drizzle/<timestamp>_<name>/`（由 `db:generate` 生成）
- Modify: `packages/db/test/task.test.ts`
- Modify: `apps/server/src/modules/tasks/task.repository.ts`
- Modify: `apps/server/src/modules/tasks/task.service.ts`
- Modify: `apps/server/src/modules/tasks/task.module.ts`
- Modify: `apps/server/test/modules/tasks/task.service.test.ts`
- Modify: `apps/server/test/integration/tasks.test.ts`
- Modify: `apps/server/test/integration/projects.test.ts`（项目集成测试若需先补充任务用例；用例放在 `projects.test.ts` 或独立 `collaboration` 文件，见下）
- Modify: `apps/web/test/features/tasks/task-form.test.ts`、`apps/web/test/features/tasks/task-api.test.ts`（`TaskDto` fixture 增加 `projectId: null`，避免共享契约变更后前端 typecheck 失败；`assigneeId: null` 在 Task 4 补充）

**Interfaces:**

- Consumes: Task 1 的 `project` / `project_member` 表与 `ProjectService.assertMember`；现有 `TaskRepository` / `TaskService` / `TaskController`
- Produces（shared）：
  - `taskSchema` 增加 `projectId: z.string().nullable()`
  - `createTaskSchema` 增加 `projectId: z.string().nullable().optional()`
  - `updateTaskSchema` 增加 `projectId: z.string().nullable().optional()`
  - `taskListQuerySchema` 增加 `projectId: z.string().optional()`
  - 类型 `TaskDto`、`CreateTaskInput`、`UpdateTaskInput`、`TaskListQuery` 自动包含上述字段
- Produces（db）：`task.projectId` 列（`text('project_id').references(() => project.id, { onDelete: 'cascade' })`，可空）+ 索引 `task_project_id_created_at_idx(projectId, createdAt)`
- Produces（repository）：
  - 私有/导出条件构造 `visibleToUserCondition(userId: string)`（返回 Drizzle SQL 条件）
  - `TaskRepository` 方法重命名：`listVisibleToUser(userId, query)`（原 `listByOwner`）、`findAccessibleById(id, userId)`（原 `findOwnedById`）、`updateAccessible(id, userId, patch)`（原 `updateOwned`）、`deleteAccessible(id, userId)`（原 `deleteOwned`）；`CreateTaskRecord` / `UpdateTaskRecord` 增加 `projectId` 字段
- Produces（service）：`TaskService` 构造签名变为 `constructor(repository: TaskRepository, projectService: ProjectService)`（Task 4/5 再扩展）
- 错误：`project.error.not_found`（复用 Task 1）；`TaskService` 在 projectId 过滤或创建 / 修改到某项目时调用 `projectService.assertMember`，非成员 404 项目

- [ ] **Step 1: 先更新 shared 任务契约测试（失败）**

在 `packages/shared/test/schemas/task.test.ts`：

- `taskSchema` 样例 DTO 增加 `projectId: null`（以及 Task 4 的 `assigneeId: null`；本任务先只加 `projectId`，Task 4 再补 `assigneeId`）
- `createTaskSchema` 新增断言：`createTaskSchema.parse({ title: 'x', projectId: 'p1' }).projectId === 'p1'`；`projectId: null` 与省略等价（不强制补默认值，字段缺省时不出现）
- `updateTaskSchema` 接受 `{ projectId: null }` 与 `{ projectId: 'p1' }`，拒绝 `{ projectId: 123 }`
- `taskListQuerySchema` 接受 `projectId: 'p1'`，拒绝非字符串；默认解析不变

Run: `pnpm --filter @repo/shared test -- test/schemas/task.test.ts`
Expected: FAIL（字段被 Zod 剥离或类型不符）

- [ ] **Step 2: 更新 shared task schema 并跑通测试**

修改 `packages/shared/src/schemas/task.ts`：按 Interfaces 增加 `projectId` 三个位置 + `taskListQuerySchema.projectId`；更新测试期望。

Run: `pnpm --filter @repo/shared test -- test/schemas/task.test.ts`
Expected: PASS

- [ ] **Step 3: 数据库迁移（task.project_id）与 db 测试更新**

修改 `packages/db/src/schema/task.ts`：导入 `project` from `./project.js`；表字段增加 `projectId: text('project_id').references(() => project.id, { onDelete: 'cascade' })`；索引数组增加 `index('task_project_id_created_at_idx').on(table.projectId, table.createdAt)`。

执行：

```bash
pnpm --filter @repo/db db:generate
pnpm --filter @repo/db db:migrate
```

更新 `packages/db/test/task.test.ts`：

- `beforeEach` 的 `TRUNCATE` 改为包含 `"project_member", "project", "task", "user"`（SQL：`TRUNCATE TABLE "project_member", "project", "task", "user" RESTART IDENTITY CASCADE`）
- 原“按查询路径建立三个索引”用例改为断言四个索引集合：`task_pkey`、`task_project_id_created_at_idx`、`task_user_id_created_at_idx`、`task_user_id_priority_idx`、`task_user_id_status_idx`（共 5 个名称，用 `toEqual` 排序后的完整数组）——注意同步改测试标题
- 新增用例：项目任务关联 `project_id`；删除项目级联删除其任务；删除个人任务不影响项目

Run: `pnpm --filter @repo/db test -- test/task.test.ts`
Expected: PASS

- [ ] **Step 4: 改造 TaskRepository 可见性查询**

修改 `apps/server/src/modules/tasks/task.repository.ts`：

- 导入 `and, asc, eq, ilike, inArray, isNull, or, sql` 与 `schema.projectMember`
- `CreateTaskRecord` / `UpdateTaskRecord` 增加 `projectId?: string | null`（`UpdateTaskRecord` 可选；`CreateTaskRecord` 必填）
- 私有方法：

  ```ts
  private visibleToUserCondition(userId: string) {
    return or(
      and(isNull(schema.task.projectId), eq(schema.task.userId, userId)),
      inArray(
        schema.task.projectId,
        this.db
          .select({ projectId: schema.projectMember.projectId })
          .from(schema.projectMember)
          .where(eq(schema.projectMember.userId, userId)),
      ),
    )
  }
  ```
- `listVisibleToUser(userId, query)`：`const conditions = [this.visibleToUserCondition(userId)]`；若 `query.projectId` 追加 `eq(schema.task.projectId, query.projectId)`；其余 status / priority / q 筛选与原逻辑一致；排序与分页保持原逻辑（`NULLS LAST`、次级 `id asc`）；`where` 使用 `and(...conditions)`
- `findAccessibleById(id, userId)`：`where(and(eq(schema.task.id, id), this.visibleToUserCondition(userId))).limit(1)`
- `updateAccessible(id, userId, patch)`：`where(and(eq(schema.task.id, id), this.visibleToUserCondition(userId)))`
- `deleteAccessible(id, userId)`：同样条件
- `findAccessibleById` 等使用 `visibleToUserCondition` 返回类型可能为 `SQL | undefined`（`or(...)` 类型），可 `?? sql`1 = 0`` 兜底或 `and` 接受；实现时保证 TypeScript strict 通过，不引入 `any`

- [ ] **Step 5: 改造 TaskService / TaskModule 并更新单测**

修改 `task.service.ts`：

- `toTaskDto` 增加 `projectId: row.projectId`
- 构造函数 `constructor(private readonly repository: TaskRepository, private readonly projectService: ProjectService)`
- `create(userId, input)`：`const projectId = input.projectId ?? null`；若 `projectId !== null` 先 `await this.projectService.assertMember(projectId, userId)`（非成员 404 项目）；仓储 `create` 传 `projectId`
- `list(userId, query)`：若 `query.projectId` 先 `await this.projectService.assertMember(query.projectId, userId)`；调用 `listVisibleToUser`
- `get` / `remove`：改用 `findAccessibleById` / `deleteAccessible`
- `update`：始终先 `const current = await this.repository.findAccessibleById(id, userId)`，无则 `taskNotFound()`；状态流转校验基于 `current.status`（保持原 409 行为）；若 `input.projectId !== undefined`：当目标非 null 且 `input.projectId !== current.projectId` 时 `await this.projectService.assertMember(input.projectId, userId)`；`toUpdateRecord` 增加 `if (input.projectId !== undefined) patch.projectId = input.projectId`
- `task.module.ts`：`imports: [DatabaseModule, ProjectModule]`（`ProjectModule` 已导出 `ProjectService`）

更新 `apps/server/test/modules/tasks/task.service.test.ts`：

- mock 仓储方法改为 `create`、`listVisibleToUser`、`findAccessibleById`、`updateAccessible`、`deleteAccessible`；新增 mock `projectService = { assertMember: assertMemberMock, isMember: isMemberMock } as unknown as ProjectService`，`service = new TaskService(repository, projectService)`
- `baseRow` 增加 `projectId: null`；所有原断言补充 `projectId: null`
- 新增用例：
  - `create` 传 `projectId: 'p1'` 时调用 `assertMember('p1', 'u1')` 并在写入记录包含 `projectId: 'p1'`；`assertMember` 抛 404 时不调用仓储 `create`
  - `list` 传 `query.projectId` 时调用 `assertMember`；未传不调用
  - `update`：`findAccessibleById` 返回 null → 404（无论是否带 status）；移动任务到另一项目时 `assertMember('p2','u1')` 被调用；将 `projectId` 置 null（移出项目）不调用 `assertMember`；只改 `projectId` 为相同值不调用 `assertMember`
  - 原 `get/update/remove` 404 用例改用新方法名

- [ ] **Step 6: 更新任务集成测试并补充项目权限用例**

更新 `apps/server/test/integration/tasks.test.ts`：

- `beforeEach` 的 `TRUNCATE` 改为 `TRUNCATE TABLE "activity", "comment", "task", "project_member", "project", "user" RESTART IDENTITY CASCADE`（若后续表尚未创建，Task 3 先写当前已有表 `"project_member", "project", "task", "user"`，Task 4/5 迁移后同步补全；计划执行者在本任务读取实际迁移后保持一致）
- 构造服务改为 `new TaskService(new TaskRepository(db), new ProjectService(new ProjectRepository(db), new ProjectMemberRepository(db)))`
- `beforeEach` 种子用户仍为 `u1`/`u2`（可新增 `u3`）
- 原有用例应全部继续通过（个人任务默认 `projectId: null`）
- 新增用例（在 `tasks.test.ts` 或新 `apps/server/test/integration/task-projects.test.ts` 使用同一 `taskflow_tasks_test` 库会导致并行冲突——**统一放在 `tasks.test.ts` 同一文件追加 describe**）：
  1. 项目成员 `u1`（owner）与 `u2`（member）都能列出、查看、更新、删除项目任务；非成员 `u3` 访问 `get/update/delete` 返回 404 `task.error.not_found`，列表看不到该项目任务
  2. 创建任务带合法 `projectId` 成功且 `projectId` 入 DTO；非成员创建带 `projectId` 抛 404 `project.error.not_found`（不写库）
  3. `list` 带 `projectId` 只返回该项目任务；非成员带 `projectId` 抛 404；成员 `u1` 的列表同时包含个人任务与所属项目任务，不包含未加入项目任务
  4. `update` 将个人任务移动到自己作为成员的项目成功；将项目任务 `projectId: null` 移出为个人任务后，原项目成员不再可见（即使原创建者是本人以外成员）
  5. 删除项目级联删除其任务（通过 `schema.task` 查询确认）

Run:

```
pnpm --filter @repo/server test -- test/modules/tasks test/integration/tasks.test.ts
```
Expected: PASS

- [ ] **Step 7: 提交（等待用户确认后再执行）**

```bash
git add packages/shared packages/db apps/server
git commit -m "feat: 实现项目任务关联与访问控制"
```

---

### Task 4: P3.4 任务分配与成员移除联动

**Files:**

- Modify: `packages/shared/src/schemas/task.ts`
- Modify: `packages/shared/test/schemas/task.test.ts`
- Modify: `packages/shared/src/errors/error-codes.ts`
- Modify: `packages/shared/src/errors/message-keys.ts`
- Modify: `packages/db/src/schema/task.ts`
- Create: `packages/db/drizzle/<timestamp>_<name>/`（由 `db:generate` 生成）
- Modify: `packages/db/test/task.test.ts`
- Modify: `apps/server/src/modules/tasks/task.repository.ts`
- Modify: `apps/server/src/modules/tasks/task.service.ts`
- Modify: `apps/server/src/modules/projects/project-member.repository.ts`
- Modify: `apps/server/src/common/i18n/messages.ts`
- Modify: `apps/server/test/modules/tasks/task.service.test.ts`
- Modify: `apps/server/test/integration/tasks.test.ts`
- Modify: `apps/server/test/integration/projects.test.ts`
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`en-US.json`（新增 `task.error.assignee_requires_project`、`task.error.assignee_not_member`）
- Modify: `apps/web/test/features/tasks/task-form.test.ts`、`apps/web/test/features/tasks/task-api.test.ts`（`TaskDto` fixture 增加 `assigneeId: null`，Task 8 再补齐表单转换期望）

**Interfaces:**

- Consumes: Task 3 的 `TaskRepository` 可见性查询与 `TaskService`（已注入 `ProjectService`）
- Produces（shared）：
  - `taskSchema` 增加 `assigneeId: z.string().nullable()`
  - `createTaskSchema` / `updateTaskSchema` 增加 `assigneeId: z.string().nullable().optional()`
  - `ErrorCode.InvalidTaskAssignee = 'INVALID_TASK_ASSIGNEE'`
  - `MessageKey.TaskAssigneeRequiresProject = 'task.error.assignee_requires_project'`、`MessageKey.TaskAssigneeNotMember = 'task.error.assignee_not_member'`
- Produces（db）：`task.assigneeId` 列（`text('assignee_id').references(() => user.id, { onDelete: 'set null' })`，可空）
- Produces（repository）：`CreateTaskRecord` / `UpdateTaskRecord` 增加 `assigneeId` 字段；`ProjectMemberRepository.removeMember(projectId, userId)` 改为事务内删除成员并取消其在该项目任务中的负责人
- 任务分配业务规则见“关键设计决策 5”；`TaskService` 构造签名保持 `(repository, projectService)`（Task 5 再加活动仓储）

- [ ] **Step 1: 先更新 shared 任务契约与错误码测试（失败）**

`packages/shared/test/schemas/task.test.ts`：

- `taskSchema` 样例 DTO 补 `assigneeId: null`
- `createTaskSchema` / `updateTaskSchema` 接受 `assigneeId: 'u2'` 与 `assigneeId: null`，拒绝数字
- 若已有错误码枚举测试则补充 `ErrorCode.InvalidTaskAssignee === 'INVALID_TASK_ASSIGNEE'`（无则不需要新建文件，断言由服务端单测覆盖）

Run: `pnpm --filter @repo/shared test -- test/schemas/task.test.ts`
Expected: FAIL

- [ ] **Step 2: 更新 shared 契约与错误码 / 消息键**

- `packages/shared/src/schemas/task.ts`：按 Interfaces 增加 `assigneeId`（三个位置，`updateTaskSchema` 的 refine 仍为至少一个字段）
- `error-codes.ts` 增加 `InvalidTaskAssignee: 'INVALID_TASK_ASSIGNEE'`
- `message-keys.ts` 增加 `TaskAssigneeRequiresProject: 'task.error.assignee_requires_project'`、`TaskAssigneeNotMember: 'task.error.assignee_not_member'`
- `apps/server/src/common/i18n/messages.ts`：`zh-CN` 增加 `'task.error.assignee_requires_project': '只有项目任务可以设置负责人'`、`'task.error.assignee_not_member': '负责人必须是项目成员'`；`en-US` 增加 `'Only project tasks can have an assignee'`、`'The assignee must be a member of the project'`
- `apps/web/src/i18n/locales/{zh-CN,en-US}.json` 的 `task.error` 下同步增加 `assignee_requires_project`、`assignee_not_member`

Run: `pnpm --filter @repo/shared test -- test/schemas/task.test.ts`
Expected: PASS

- [ ] **Step 3: 数据库迁移（task.assignee_id）与 db 测试**

修改 `packages/db/src/schema/task.ts`：增加 `assigneeId: text('assignee_id').references(() => user.id, { onDelete: 'set null' })`。

执行：

```bash
pnpm --filter @repo/db db:generate
pnpm --filter @repo/db db:migrate
```

更新 `packages/db/test/task.test.ts` 新增用例：

- 项目任务写入 `assigneeId` 后可读回；删除负责人用户时 `assigneeId` 自动置 `null`（`onDelete: 'set null'`）
- 删除项目时项目任务被级联删除（Task 3 已覆盖可保留，此处补负责人置空断言）

Run: `pnpm --filter @repo/db test -- test/task.test.ts`
Expected: PASS

- [ ] **Step 4: 更新仓储与 TaskService 的分配校验**

`apps/server/src/modules/tasks/task.repository.ts`：

- `CreateTaskRecord` / `UpdateTaskRecord` 增加 `assigneeId?: string | null`（`CreateTaskRecord` 必填 `assigneeId: string | null`）
- `create` 直接 values 传入；`updateAccessible` 的 `patch` 支持 `assigneeId`

`apps/server/src/modules/tasks/task.service.ts`：

- `toTaskDto` 增加 `assigneeId: row.assigneeId`
- `create(userId, input)`：

  ```ts
  const projectId = input.projectId ?? null
  const assigneeId = input.assigneeId ?? null
  if (projectId !== null) {
    await this.projectService.assertMember(projectId, userId)
  }
  await this.assertValidAssignee(projectId, assigneeId)
  ```

  （`assertValidAssignee` 私有助手，规则见下；仓储写入 `projectId`、`assigneeId`）
- 私有 `assertValidAssignee(projectId: string | null, assigneeId: string | null): Promise<void>`：
  - `assigneeId === null` 直接返回
  - `projectId === null` 抛 `new BusinessException(ErrorCode.InvalidTaskAssignee, MessageKey.TaskAssigneeRequiresProject, undefined, HttpStatus.BAD_REQUEST)`
  - `!(await this.projectService.isMember(projectId, assigneeId))` 抛 `new BusinessException(ErrorCode.InvalidTaskAssignee, MessageKey.TaskAssigneeNotMember, undefined, HttpStatus.BAD_REQUEST)`
- `update(userId, id, input)`：
  - 先 `current = await findAccessibleById`（Task 3 已实现）
  - 计算有效值：

    ```ts
    const projectChanged = input.projectId !== undefined && input.projectId !== current.projectId
    const nextProjectId = input.projectId === undefined ? current.projectId : input.projectId
    let nextAssigneeId = input.assigneeId === undefined ? current.assigneeId : input.assigneeId
    if (projectChanged && input.assigneeId === undefined) nextAssigneeId = null
    ```
  - 若 `projectChanged && nextProjectId !== null` 调用 `assertMember(nextProjectId, userId)`（位置在 `assertValidAssignee` 之前，确保非成员移动先 404 项目）
  - 调用 `await this.assertValidAssignee(nextProjectId, nextAssigneeId)`
  - 状态流转校验保持原逻辑（基于是 `current.status`）
  - `patch`：在 `toUpdateRecord` 中 `if (input.projectId !== undefined) patch.projectId = input.projectId`、`if (input.assigneeId !== undefined) patch.assigneeId = input.assigneeId`；若 `nextAssigneeId !== current.assigneeId` 设置 `patch.assigneeId = nextAssigneeId`（覆盖未显式传 assigneeId 但项目变更导致重置为 null 的情况）
  - 若 patch 只有 `projectId` 且值未变，现有仓储仍更新 `updatedAt`（与 P2 行为一致，无需特殊处理）

`apps/server/src/modules/projects/project-member.repository.ts`：

- `removeMember(projectId, userId)` 改为事务：

  ```ts
  return this.db.transaction(async (tx) => {
    const deleted = await tx
      .delete(schema.projectMember)
      .where(and(eq(schema.projectMember.projectId, projectId), eq(schema.projectMember.userId, userId)))
      .returning({ userId: schema.projectMember.userId })
    if (deleted.length === 0) return false
    await tx
      .update(schema.task)
      .set({ assigneeId: null, updatedAt: new Date() })
      .where(and(eq(schema.task.projectId, projectId), eq(schema.task.assigneeId, userId)))
    return true
  })
  ```

  导入 `schema.task`、`and`、`eq`；注意删除与更新同一事务保证一致性

- [ ] **Step 5: 扩展单测与集成测试**

`apps/server/test/modules/tasks/task.service.test.ts`：

- `baseRow` 增加 `assigneeId: null`，原断言补充 `assigneeId: null`
- 新增用例（mock `projectService.isMember`）：
  - `create` 个人任务带 `assigneeId: 'u2'` → 400 `INVALID_TASK_ASSIGNEE` + `task.error.assignee_requires_project`，不调用仓储
  - `create` 项目任务 `projectId: 'p1', assigneeId: 'u2'` 且 `isMember('p1','u2')` 返回 true → 写入记录包含 `assigneeId: 'u2'`；返回 false → 400 `task.error.assignee_not_member`
  - `update` 项目任务改 `assigneeId: 'u2'` 校验目标项目成员；传 `assigneeId: null` 取消分配不调用 `isMember`
  - `update` 仅改 `projectId: 'p2'`（原 `projectId: 'p1'`，原 `assigneeId: 'u2'`）未传 `assigneeId` → 写入 `assigneeId: null`（且不因原负责人非 `p2` 成员报错）
  - `update` 同时改 `projectId: 'p2'` 且显式 `assigneeId: 'u3'` → 校验 `isMember('p2','u3')`，合法则写入 `u3`
  - `update` 仅改 `assigneeId` 在个人任务上（原 `projectId: null`）→ 400 `assignee_requires_project`

`apps/server/test/integration/tasks.test.ts` 追加：

- 项目成员 `u2` 被分配任务成功；把任务分配给非成员 `u3` 返回 400 `INVALID_TASK_ASSIGNEE`；个人任务分配返回 400 `task.error.assignee_requires_project`
- 取消分配 `assigneeId: null` 成功；把任务移到另一项目（`u1` 同为两项目成员）未传 `assigneeId` 时负责人变 null；显式传目标项目成员则保留校验
- 跨权限：非成员尝试移动任务到非成员项目返回 404 项目

`apps/server/test/integration/projects.test.ts` 追加：

- 项目任务分配给 `u2` 后，owner 移除 `u2`，查询该任务 `assigneeId === null` 且 `updatedAt` 更新（大于原值）
- 移除成员不影响其他项目任务的负责人

Run:

```
pnpm --filter @repo/server test -- test/modules/tasks test/modules/projects test/integration/tasks.test.ts test/integration/projects.test.ts
pnpm --filter @repo/db test -- test/task.test.ts
```
Expected: PASS

- [ ] **Step 6: 提交（等待用户确认后再执行）**

```bash
git add packages/shared packages/db apps/server apps/web/src/i18n/locales
git commit -m "feat: 实现任务分配与成员移除联动"
```

---

### Task 5: P3.5 评论与活动记录 API

**Files:**

- Create: `packages/shared/src/schemas/comment.ts`
- Create: `packages/shared/src/schemas/activity.ts`
- Modify: `packages/shared/src/index.ts`
- Create: `packages/shared/test/schemas/comment.test.ts`
- Create: `packages/shared/test/schemas/activity.test.ts`
- Create: `packages/db/src/schema/comment.ts`
- Create: `packages/db/src/schema/activity.ts`
- Modify: `packages/db/src/schema/index.ts`
- Create: `packages/db/drizzle/<timestamp>_<name>/`（由 `db:generate` 生成）
- Create: `packages/db/test/collaboration.test.ts`
- Create: `apps/server/src/modules/activities/activity.repository.ts`
- Create: `apps/server/src/modules/activities/activity.mapper.ts`
- Create: `apps/server/src/modules/activities/activity.module.ts`
- Create: `apps/server/src/modules/comments/comment.repository.ts`
- Create: `apps/server/src/modules/comments/comment.service.ts`
- Create: `apps/server/src/modules/comments/comment.controller.ts`
- Create: `apps/server/src/modules/comments/comment.module.ts`
- Modify: `apps/server/src/modules/tasks/task.repository.ts`（无新增查询；如需活动写入不涉及）
- Modify: `apps/server/src/modules/tasks/task.service.ts`
- Modify: `apps/server/src/modules/tasks/task.controller.ts`
- Modify: `apps/server/src/modules/tasks/task.module.ts`
- Modify: `apps/server/src/modules/projects/project.service.ts`
- Modify: `apps/server/src/modules/projects/project.controller.ts`
- Modify: `apps/server/src/modules/projects/project.module.ts`
- Modify: `apps/server/src/app.module.ts`
- Modify: `apps/server/test/modules/tasks/task.service.test.ts`
- Modify: `apps/server/test/modules/projects/project.service.test.ts`
- Create: `apps/server/test/modules/comments/comment.service.test.ts`
- Modify: `apps/server/test/integration/tasks.test.ts`
- Modify: `apps/server/test/integration/projects.test.ts`

**Interfaces:**

- Consumes: Task 1–4 的 `TaskService.get`（可达性校验）、`TaskRepository.findAccessibleById`、`ProjectService.assertMember`、`ProjectModule`、`DatabaseModule`
- Produces（shared）：
  - `comment.ts`：`COMMENT_CONTENT_MAX_LENGTH = 2000`、`commentSchema`（`{ id, taskId, authorId, authorName, content, createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() }`）、`CommentDto`、`createCommentSchema`（`content: z.string().trim().min(1).max(COMMENT_CONTENT_MAX_LENGTH)`）、`CreateCommentInput`、`commentListQuerySchema = paginationQuerySchema`、`CommentListQuery`
  - `activity.ts`：
    - `ACTIVITY_TYPES = ['task_created', 'task_updated', 'task_deleted', 'comment_created'] as const`、`activityTypeSchema`、`ActivityType`
    - `ACTIVITY_CHANGE_FIELDS = ['title', 'description', 'status', 'priority', 'dueAt', 'projectId', 'assigneeId'] as const`、`activityChangeFieldSchema`、`ActivityChangeField`
    - `activityChangeSchema = z.object({ field: activityChangeFieldSchema, from: z.string().nullable(), to: z.string().nullable() })`、`ActivityChange`
    - `activityDataSchema = z.object({ taskId: z.string(), title: z.string(), commentId: z.string().optional(), changes: z.array(activityChangeSchema).optional() })`、`ActivityData`
    - `activitySchema`（`{ id, projectId: string | null, taskId: string | null, actorId, actorName, type: activityTypeSchema, data: activityDataSchema, createdAt: z.iso.datetime() }`）、`ActivityDto`
    - `activityListQuerySchema = paginationQuerySchema`、`ActivityListQuery`
  - `index.ts` 导出 `comment.js`、`activity.js`
- Produces（db）：
  - `comment` 表：`id` text PK、`taskId` text 非空 FK `task.id` cascade、`authorId` text 非空 FK `user.id` cascade、`content` text 非空、`createdAt`/`updatedAt` timestamptz 默认当前时间非空；索引 `comment_task_id_created_at_idx(taskId, createdAt)`；CHECK `comment_content_non_empty`（`char_length(btrim(content)) > 0`）
  - `activity` 表：`id` text PK、`projectId` text 可空 FK `project.id` cascade、`taskId` text 可空 FK `task.id` set null、`actorId` text 非空 FK `user.id` cascade、`type` `activityTypeEnum('activity_type', ACTIVITY_TYPES)` 非空、`data` `jsonb('data').$type<ActivityData>().notNull()`、`createdAt` timestamptz 默认当前时间非空；索引 `activity_project_id_created_at_idx(projectId, createdAt)`、`activity_task_id_created_at_idx(taskId, createdAt)`
- Produces（activities）：
  - `ActivityRepository`（`@Inject(DATABASE) db`）：`ActivityRow`、`ActivityWithActorRow = ActivityRow & { actorName: string }`、`CreateActivityRecord { id: string; projectId: string | null; taskId: string | null; actorId: string; type: ActivityType; data: ActivityData }`；方法 `create(input): Promise<void>`（insert returning 判断，无行 throw Error）、`listByTask(taskId, query: PaginationQuery): Promise<{ items: ActivityWithActorRow[]; total: number }>`、`listByProject(projectId, query): Promise<{ items: ActivityWithActorRow[]; total: number }>`（join `user` 取 `actorName`，计数 + `orderBy(desc(activity.createdAt), desc(activity.id))` + `limit/offset`）
  - `activity.mapper.ts`：`toActivityDto(row: ActivityWithActorRow): ActivityDto`（`createdAt` 转 ISO，`data` 使用 `activityDataSchema.parse(row.data)` 兜底校验或直接类型化）
  - `ActivityModule`：`imports: [DatabaseModule]`、`providers: [ActivityRepository]`、`exports: [ActivityRepository]`（无 controller）
- Produces（TaskService）：
  - 构造签名变为 `constructor(repository: TaskRepository, projectService: ProjectService, activityRepository: ActivityRepository)`
  - `listActivities(userId: string, taskId: string, query: ActivityListQuery): Promise<Paginated<ActivityDto>>`（`findAccessibleById` 无行抛 `taskNotFound()`，否则调 `activityRepository.listByTask` 并 `paginate` 映射）
  - `TaskController` 新增 `@Get(':id/activities')`（`@Query(new ZodValidationPipe(activityListQuerySchema))`）
  - `TaskModule` imports 增加 `ActivityModule`
- Produces（ProjectService / Controller）：
  - 构造签名变为 `constructor(repository, memberRepository, activityRepository)`
  - `listActivities(userId: string, projectId: string, query: ActivityListQuery): Promise<Paginated<ActivityDto>>`（`await assertMember(projectId, userId)` 后查 `activityRepository.listByProject` 并 `paginate`）
  - `ProjectController` 新增 `@Get(':id/activities')`；`ProjectModule` imports 增加 `ActivityModule`
- Produces（comments）：
  - `CommentRepository`：`CommentRow`、`CommentWithAuthorRow = CommentRow & { authorName: string }`；`create(input: { id: string; taskId: string; authorId: string; content: string }): Promise<CommentRow>`（returning，无行 throw Error）、`findWithAuthorById(id: string): Promise<CommentWithAuthorRow | null>`（join user）、`listByTask(taskId: string, query: PaginationQuery): Promise<{ items: CommentWithAuthorRow[]; total: number }>`（join user，count + `desc(createdAt), desc(id)` + 分页）
  - `CommentService`：`constructor(taskService: TaskService, repository: CommentRepository, activityRepository: ActivityRepository)`；`create(userId: string, taskId: string, input: CreateCommentInput): Promise<CommentDto>`；`list(userId: string, taskId: string, query: CommentListQuery): Promise<Paginated<CommentDto>>`
  - `CommentController`：`@Controller('tasks/:taskId/comments')` + `@UseGuards(AuthGuard)`；`@Post()`、`@Get()`（query 用 `commentListQuerySchema`）
  - `CommentModule`：`imports: [DatabaseModule, TaskModule, ActivityModule]`（`TaskModule` 需 `exports: [TaskService]`），`controllers: [CommentController]`，`providers: [CommentRepository, CommentService]`；`AppModule` imports 增加 `CommentModule`
- 活动写入点（均经 `ActivityRepository.create`，id 用 `uuidv7()`）：
  - `TaskService.create` 成功后：`{ projectId: row.projectId, taskId: row.id, actorId: userId, type: 'task_created', data: { taskId: row.id, title: row.title } }`
  - `TaskService.update` 成功后（仅当 `changes.length > 0`）：`{ projectId: row.projectId, taskId: row.id, actorId: userId, type: 'task_updated', data: { taskId: row.id, title: row.title, changes } }`；`changes` 按 patch 中存在的字段对比 `current` 与更新后 `row`（值规范化为 `string | null`：标题/描述/状态/优先级直接字符串，`dueAt` 用 `date?.toISOString() ?? null`，`projectId`/`assigneeId` 直接 `string | null`；`from` 取 `current`，`to` 取更新后的值；仅保留 `from !== to` 的条目；字段顺序遵循 `ACTIVITY_CHANGE_FIELDS`）
  - `TaskService.remove`：先 `current = await findAccessibleById`（404 检查），删除成功后写入 `{ projectId: current.projectId, taskId: null, actorId: userId, type: 'task_deleted', data: { taskId: current.id, title: current.title } }`
  - `CommentService.create` 成功后：先 `const task = await this.taskService.get(userId, taskId)` 校验可达性；写入评论后写活动 `{ projectId: task.projectId, taskId: task.id, actorId: userId, type: 'comment_created', data: { taskId: task.id, title: task.title, commentId: comment.id } }`
- 错误：评论 / 活动访问不可见任务复用 `taskNotFound()` 404 `task.error.not_found`；项目活动非成员 404 `project.error.not_found`

- [ ] **Step 1: 编写 shared 契约测试并实现 comment / activity schema**

`packages/shared/test/schemas/comment.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { createCommentSchema, commentListQuerySchema } from '../../src/schemas/comment.js'

it('createCommentSchema 裁剪内容并拒绝空/超长', () => {
  expect(createCommentSchema.parse({ content: '  你好  ' })).toEqual({ content: '你好' })
  expect(createCommentSchema.safeParse({ content: '   ' }).success).toBe(false)
  expect(createCommentSchema.safeParse({ content: 'a'.repeat(2001) }).success).toBe(false)
})
it('commentListQuerySchema 使用通用分页默认值', () => {
  expect(commentListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 })
  expect(commentListQuerySchema.parse({ page: '2', pageSize: '10' })).toEqual({
    page: 2,
    pageSize: 10,
  })
  expect(commentListQuerySchema.safeParse({ page: '0' }).success).toBe(false)
})
```

`packages/shared/test/schemas/activity.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import {
  activityDataSchema,
  activitySchema,
  activityTypeSchema,
} from '../../src/schemas/activity.js'

it('activityTypeSchema 仅接受四种活动类型', () => {
  expect(activityTypeSchema.parse('task_created')).toBe('task_created')
  expect(activityTypeSchema.parse('comment_created')).toBe('comment_created')
  expect(activityTypeSchema.safeParse('task_assigned').success).toBe(false)
})
it('activityDataSchema 校验 changes 字段白名单与可空 from/to', () => {
  expect(
    activityDataSchema.parse({
      taskId: 't1',
      title: '任务',
      changes: [{ field: 'status', from: 'todo', to: 'in_progress' }],
    }).changes,
  ).toHaveLength(1)
  expect(
    activityDataSchema.safeParse({
      taskId: 't1',
      title: 'x',
      changes: [{ field: 'unknown', from: null, to: null }],
    }).success,
  ).toBe(false)
})
it('activitySchema 校验项目/任务可空与 UTC 时间', () => {
  const dto = {
    id: 'a1',
    projectId: null,
    taskId: 't1',
    actorId: 'u1',
    actorName: 'User 1',
    type: 'task_created',
    data: { taskId: 't1', title: '任务' },
    createdAt: '2026-12-19T12:00:00.000Z',
  }
  expect(activitySchema.parse(dto)).toEqual(dto)
})
```

Run: `pnpm --filter @repo/shared test -- test/schemas/comment.test.ts test/schemas/activity.test.ts`
Expected: FAIL（模块不存在）

实现 `packages/shared/src/schemas/comment.ts`、`activity.ts` 并在 `index.ts` 导出；再运行同一命令 Expected: PASS

- [ ] **Step 2: 数据库表与迁移 + db 测试**

按 Interfaces 创建 `packages/db/src/schema/comment.ts`、`activity.ts`（`activity.ts` 导入 `type ActivityData` from `@repo/shared`，`comment.ts` 引用 `./task.js`、`./auth.js`），`schema/index.ts` 导出新文件。执行：

```bash
pnpm --filter @repo/db db:generate
pnpm --filter @repo/db db:migrate
```

`packages/db/test/collaboration.test.ts` 精确断言：

- `comment`：空白内容被 CHECK 拒绝（`23514`）；删除任务级联删除其评论；删除用户级联删除其评论
- `activity`：`jsonb` 数据可读写；删除任务后 `activity.taskId` 为 `null` 且 `data.taskId`/`title` 保留；删除项目级联删除其活动（包括 `projectId` 为该项目、`taskId` 为 null 的记录）；删除操作者用户级联删除其活动

Run: `pnpm --filter @repo/db test -- test/collaboration.test.ts`
Expected: PASS

- [ ] **Step 3: 实现 Activity 模块并改造 TaskService / ProjectService 记录与查询活动**

- 创建 `apps/server/src/modules/activities/activity.repository.ts`（按 Interfaces）、`activity.mapper.ts`（`toActivityDto`）、`activity.module.ts`
- `task.service.ts`：
  - 注入 `ActivityRepository`；`create/update/remove` 写活动（细节见 Interfaces；`update` 的 changes 计算建议抽成模块内纯函数 `diffTaskChanges(current: TaskRow, patch: UpdateTaskRecord, next: TaskRow): ActivityChange[]` 便于测试；实现时确保 `from`/`to` 值规范化为 `string | null`）
  - 新增 `listActivities(userId, taskId, query)` 并在 `task.controller.ts` 添加 `@Get(':id/activities')`（注意放在 `@Get(':id')` 之后或匹配无冲突，Nest 按路径段匹配）；`task.module.ts` imports 增加 `ActivityModule`
- `project.service.ts`：注入 `ActivityRepository`；新增 `listActivities(userId, projectId, query)`；`project.controller.ts` 添加 `@Get(':id/activities')`；`project.module.ts` imports 增加 `ActivityModule`
- 更新现有单测：`task.service.test.ts` mock `activityRepository = { create: vi.fn(), listByTask: vi.fn() }`，`project.service.test.ts` mock `activityRepository = { listByProject: vi.fn() }`；在构造服务时传入；原有 create/update/remove 用例补充断言：
  - `create` 调用 `activityRepository.create` 且包含 `type: 'task_created'`、`projectId`、`taskId: row.id`、`actorId: 'u1'`、`data: { taskId: row.id, title: row.title }`
  - `update` 变更 status（`todo → in_progress`）时活动 `changes` 包含 `{ field: 'status', from: 'todo', to: 'in_progress' }`；只传相同值（无实际变化）不写活动
  - `remove` 在删除成功后调用活动 `create`，`type: 'task_deleted'`、`taskId: null`、`data: { taskId: current.id, title: current.title }`
  - `listActivities`：不可访问任务 404；可访问返回分页映射

- [ ] **Step 4: 实现 Comment 模块**

创建 `apps/server/src/modules/comments/comment.repository.ts`、`comment.service.ts`、`comment.controller.ts`、`comment.module.ts`（细节见 Interfaces）；`task.module.ts` 增加 `exports: [TaskService]`；`app.module.ts` imports 增加 `CommentModule`。

`apps/server/test/modules/comments/comment.service.test.ts`（mock `TaskService` 的 `get`、`CommentRepository`、`ActivityRepository`）精确断言：

- `create('u1','t1',{ content: '你好' })`：调用 `taskService.get('u1','t1')`；仓储 `create` 收到 `authorId: 'u1'`、`content: '你好'`、uuid id；返回 `CommentDto` 含 `authorName` 与 ISO 时间；活动 `create` 收到 `type: 'comment_created'`、`projectId: task.projectId`、`data.commentId`、`data.taskId`、`data.title`
- `taskService.get` 抛 404 时 `create` 不调用评论仓储与活动仓储
- `list`：调用 `taskService.get` 后返回 `paginate` 结果（含 `authorName` 与 ISO 时间）

- [ ] **Step 5: 更新集成测试**

`apps/server/test/integration/tasks.test.ts` 构造服务改为带 `ActivityRepository` / `CommentService`（`new CommentService(taskService, new CommentRepository(db), activityRepository)`），`TRUNCATE` 补全 `"activity","comment","task","project_member","project","user"`，追加：

- 任务创建 / 更新（状态、负责人、标题变更） / 删除均在 `activity` 表生成对应记录；更新无变化不生成记录
- 项目任务删除后项目活动流仍可查询到 `task_deleted`，其 `taskId` 为 `null`、`data.taskId` 与原任务 id 一致、`data.title` 为原标题；`listActivities` 按 `createdAt desc, id desc` 分页
- 个人任务活动仅创建者可查；其他用户调用 `listActivities` / 评论列表 / 发评论返回 404 `task.error.not_found`
- 评论：任务可访问者（个人任务 owner 或项目成员）可发表与查询；内容 trim 后落库；列表含 `authorName` 且分页正确；评论创建生成 `comment_created` 活动
- 非项目成员无法对项目任务评论 / 查看评论 / 查看活动（404）

`apps/server/test/integration/projects.test.ts` 构造服务补 `ActivityRepository`，追加：

- 项目成员可查询项目活动（包含成员创建任务 / 更新 / 评论活动），非成员 404 `project.error.not_found`
- 删除项目后项目活动被级联清理

Run:

```
pnpm --filter @repo/server test -- test/modules test/integration/tasks.test.ts test/integration/projects.test.ts
pnpm --filter @repo/db test -- test/collaboration.test.ts
```
Expected: PASS

- [ ] **Step 6: 提交（等待用户确认后再执行）**

```bash
git add packages/shared packages/db apps/server
git commit -m "feat: 实现任务评论与活动记录 API"
```

---

### Task 6: P8.5 前端项目列表与项目 CRUD

**Files:**

- Create: `apps/web/src/components/pagination.tsx`
- Modify: `apps/web/src/features/tasks/components/task-pagination.tsx`（改为重导出通用分页）
- Create: `apps/web/src/features/projects/project-api.ts`
- Create: `apps/web/src/features/projects/project-query.ts`
- Create: `apps/web/src/features/projects/project-hooks.ts`
- Create: `apps/web/src/features/projects/project-form.ts`
- Create: `apps/web/src/features/projects/components/project-card.tsx`
- Create: `apps/web/src/features/projects/components/project-filters.tsx`
- Create: `apps/web/src/features/projects/components/project-form-dialog.tsx`
- Create: `apps/web/src/features/projects/components/project-delete-dialog.tsx`
- Create: `apps/web/src/routes/_auth/projects/index.tsx`
- Modify: `apps/web/src/components/layout/app-header.tsx`
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`en-US.json`
- Create: `apps/web/test/features/projects/project-form.test.ts`
- Create: `apps/web/test/features/projects/project-api.test.ts`
- Create: `apps/web/test/features/projects/project-query.test.ts`

**Interfaces:**

- Consumes: `@repo/shared` 的 `ProjectDto`、`CreateProjectInput`、`UpdateProjectInput`、`ProjectListQuery`、`ProjectStatus`、`PROJECT_STATUSES`、`PROJECT_NAME_MAX_LENGTH`、`PROJECT_DESCRIPTION_MAX_LENGTH`、`projectListQuerySchema`；`@/lib/api-client` 的 `request`；`@/lib/utils` 的 `toastSuccess` / `toastError`；`@/components/ui/*`；`@/features/tasks/task-format` 的 `formatDateTime`；`@/hooks/use-language`
- Produces:
  - `Pagination({ page, pageSize, total, onPageChange }: PaginationProps)`（`PaginationProps = { page: number; pageSize: number; total: number; onPageChange: (page: number) => void }`）；`TaskPagination` 重导出为 `Pagination` 别名（保持现有调用不变）；i18n Key 从 `tasks.pagination.*` 迁移为 `common.pagination.*`（`first` / `prev` / `next` / `last` / `pageInfo` / `total`）
  - `project-api.ts`：
    - `toProjectListSearchParams(query: ProjectListQuery): URLSearchParams`（page、pageSize、sortBy、sortOrder；`status` 存在时才设置）
    - `listProjects(query: ProjectListQuery): Promise<Paginated<ProjectDto>>`（`GET projects`）
    - `createProject(input: CreateProjectInput): Promise<ProjectDto>`（`POST projects`）
    - `getProject(id: string): Promise<ProjectDto>`（`GET projects/:id`）
    - `updateProject(id: string, input: UpdateProjectInput): Promise<ProjectDto>`（`PATCH projects/:id`）
    - `removeProject(id: string): Promise<void>`（`DELETE projects/:id`）
  - `project-query.ts`：
    - `projectListSearchSchema = projectListQuerySchema.extend({ pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(5) })`
    - `DEFAULT_PROJECT_LIST_QUERY: ProjectListQuery`
    - `parseProjectListSearch(search: Record<string, unknown>): ProjectListQuery`（失败回退默认值）
    - `PROJECT_OPTIONS_QUERY: ProjectListQuery`（`{ page: 1, pageSize: MAX_PAGE_SIZE, sortBy: 'createdAt', sortOrder: 'desc' }`，供下拉选项复用）
  - `project-hooks.ts`：
    - `projectKeys = { all: ['projects'] as const, lists: () => [...all, 'list'] as const, list: (query: ProjectListQuery) => [...lists(), query] as const, detail: (id: string | null) => [...all, 'detail', id] as const, members: (projectId: string | null) => [...all, 'members', projectId] as const }`
    - `useProjectList(query)`（`placeholderData: keepPreviousData`）、`useProject(id: string | null)`（`enabled: id !== null`）、`useCreateProject()`（成功后 invalidate lists）、`useUpdateProject()`（成功后 set detail + invalidate lists）、`useDeleteProject()`（成功后 remove detail + invalidate lists）
  - `project-form.ts`：
    - `projectFormSchema`：`name` trim 必填 max `PROJECT_NAME_MAX_LENGTH`（错误 Key `projects.validation.nameRequired` / `projects.validation.nameTooLong`）、`description` max `PROJECT_DESCRIPTION_MAX_LENGTH`（`projects.validation.descriptionTooLong`）、`status: projectStatusSchema`
    - `ProjectFormValues`、`emptyProjectFormValues = { name: '', description: '', status: 'active' }`
    - `toCreateProjectInput(values): CreateProjectInput`（空白描述 → `null`）、`toUpdateProjectInput(values): UpdateProjectInput`、`projectToFormValues(project: ProjectDto): ProjectFormValues`
  - `app-header.tsx`：已登录时在“任务”旁增加 `<Link to="/projects">`（`nav.projects`）

- [ ] **Step 1: 编写前端失败测试（project-form / project-api / project-query）**

`apps/web/test/features/projects/project-form.test.ts`：

```ts
import type { ProjectDto } from '@repo/shared'
import { describe, expect, it } from 'vitest'
import {
  emptyProjectFormValues,
  projectFormSchema,
  projectToFormValues,
  toCreateProjectInput,
  toUpdateProjectInput,
} from '@/features/projects/project-form'

const project: ProjectDto = {
  id: 'p1',
  name: '项目一',
  description: '描述',
  status: 'active',
  ownerId: 'u1',
  role: 'owner',
  createdAt: '2026-12-19T10:00:00.000Z',
  updatedAt: '2026-12-19T10:00:00.000Z',
}

it('项目名称必填且不超过 100，描述不超过 2000', () => {
  expect(projectFormSchema.safeParse({ ...emptyProjectFormValues, name: '项目' }).success).toBe(
    true,
  )
  expect(projectFormSchema.safeParse({ ...emptyProjectFormValues, name: '  ' }).success).toBe(false)
  expect(
    projectFormSchema.safeParse({ ...emptyProjectFormValues, name: 'a'.repeat(101) }).success,
  ).toBe(false)
  expect(
    projectFormSchema.safeParse({
      ...emptyProjectFormValues,
      name: 'x',
      description: 'a'.repeat(2001),
    }).success,
  ).toBe(false)
})

it('空描述转换为 null，表单回填正确', () => {
  expect(
    toCreateProjectInput({ ...emptyProjectFormValues, name: ' 项目 ', description: '   ' }),
  ).toEqual({
    name: '项目',
    description: null,
    status: 'active',
  })
  expect(toUpdateProjectInput({ name: '新名', description: '说明', status: 'archived' })).toEqual({
    name: '新名',
    description: '说明',
    status: 'archived',
  })
  expect(projectToFormValues(project)).toEqual({
    name: '项目一',
    description: '描述',
    status: 'active',
  })
  expect(projectToFormValues({ ...project, description: null }).description).toBe('')
})
```

`apps/web/test/features/projects/project-api.test.ts`：仿照 `test/features/tasks/task-api.test.ts`（stub `fetch` + 读取 Request），断言：

- `toProjectListSearchParams({ page: 2, pageSize: 5, status: 'archived', sortBy: 'updatedAt', sortOrder: 'asc' })` 输出对应参数；省略 `status` 时不包含 `status`
- `listProjects({ page: 1, pageSize: 5, sortBy: 'createdAt', sortOrder: 'desc' })` 请求 `GET http://localhost:3000/api/projects?page=1&pageSize=5&sortBy=createdAt&sortOrder=desc`
- `createProject` → `POST /api/projects` JSON；`updateProject('p1', { name: 'x' })` → `PATCH /api/projects/p1`；`removeProject('p1')` → `DELETE /api/projects/p1`；`getProject('p1')` → `GET /api/projects/p1`

`apps/web/test/features/projects/project-query.test.ts`：

- `parseProjectListSearch({ page: '2', status: 'active', sortBy: 'updatedAt' })` 返回 `{ page: 2, pageSize: 5, status: 'active', sortBy: 'updatedAt', sortOrder: 'desc' }`
- 非法 `{ status: 'done', sortBy: 'name' }` 回退 `DEFAULT_PROJECT_LIST_QUERY`

Run: `pnpm --filter @repo/web test -- test/features/projects`
Expected: FAIL（新文件不存在）

- [ ] **Step 2: 实现通用分页组件与项目 API / query / form / hooks**

- `components/pagination.tsx`：按现有 `task-pagination.tsx` 实现迁移，组件名 `Pagination`，翻译 Key 改用 `common.pagination.*`；`task-pagination.tsx` 改为 `export { Pagination as TaskPagination } from '@/components/pagination'`（导入的 `PaginationProps` 类型可按需导出）；从 `locales/{zh-CN,en-US}.json` 的 `tasks` 下删除 `pagination` 节点，在 `common` 下增加 `pagination` 节点（内容沿用现有中文 / 英文文案）。先全局搜索 `tasks.pagination` 确保仅该组件引用。
- 按 Interfaces 实现 `project-api.ts`、`project-query.ts`、`project-hooks.ts`、`project-form.ts`（实现细节遵循 `features/tasks` 现有风格：`request<...>('projects'...)`、`encodeURIComponent(id)`、zod parse）

Run: `pnpm --filter @repo/web test -- test/features/projects`
Expected: PASS

- [ ] **Step 3: 实现项目列表页面与组件**

- `project-card.tsx`：`Card` 内展示项目名称（`Link to="/projects/$projectId" params={{ projectId }}`）、描述（无则显示 `projects.noDescription`）、状态 Badge（`projects.status.active` / `projects.status.archived`）、角色 Badge（`projects.role.owner` / `projects.role.member`，owner 可用默认 variant，member 用 secondary）与 `formatDateTime(project.updatedAt, language)`；不显示编辑 / 删除按钮（详情页操作）。
- `project-filters.tsx`：props `{ query: ProjectListQuery; onChange: (patch: Partial<ProjectListQuery>) => void; isFetching?: boolean }`；包含状态筛选（全部 / active / archived）、排序字段（`createdAt` / `updatedAt`）、排序方向（`desc` / `asc`）、每页条数（5 / 10 / 20 / 50）与重置按钮（重置为 `DEFAULT_PROJECT_LIST_QUERY` 且 `status: undefined`）；沿用任务筛选用 `Select` / `Label` / `Button` 的布局；文案走 `projects.filters.*`。
- `project-form-dialog.tsx`：props `{ open: boolean; onOpenChange: (open: boolean) => void; project?: ProjectDto; defaultStatus?: ProjectStatus }`；react-hook-form + `zodResolver(projectFormSchema)`，打开时 `reset(project ? projectToFormValues(project) : { ...emptyProjectFormValues, status: defaultStatus ?? 'active' })`；字段：名称 Input、描述 Textarea、状态 Select（仅编辑时显示或始终显示均可，新建默认 active）；提交调用 `useCreateProject` / `useUpdateProject`，成功 `toastSuccess(project ? 'projects.toast.updated' : 'projects.toast.created')` 并关闭，失败 `toastError(error)` 保留弹窗；按钮 pending 禁用 + `Loader2`。
- `project-delete-dialog.tsx`：仿 `task-delete-dialog.tsx`，props `{ project: ProjectDto; open; onOpenChange }`；成功 `toastSuccess('projects.toast.deleted')`，关闭弹窗并 `navigate({ to: '/projects' })`（或当前页刷新，实现时按详情页使用场景统一）。
- `routes/_auth/projects/index.tsx`：仿 `routes/_auth/tasks/index.tsx`：`validateSearch: (search) => parseProjectListSearch(search)`；标题 `projects.title` / 描述 `projects.description`；右上角新建项目按钮打开 `ProjectFormDialog`；`ProjectFilters`；`useProjectList(query)`；骨架屏（3 个 `Skeleton className="h-28 w-full"`）、错误态（`projects.loadError` + `ApiError.message` + 重试）、空态（有筛选时 `projects.empty.filtered` + 重置按钮，否则 `projects.empty.title` / `projects.empty.hint`）；列表 `ProjectCard`；`Pagination` 调用 `updateSearch({ page })`。
- `app-header.tsx`：登录后导航增加项目链接。

- [ ] **Step 4: 补齐 i18n 并执行验证**

在 `zh-CN.json` / `en-US.json` 增加（按命名分组，Key 严格一致）：

- `nav.projects`（项目 / Projects）
- `projects.title`、`description`、`noDescription`、`loadError`
- `projects.empty.{title,filtered,hint,reset}`
- `projects.status.{active,archived}`
- `projects.role.{owner,member}`
- `projects.filters.{status,allStatuses,sortBy,sortOrder,pageSize,reset}`
- `projects.sort.{createdAt,updatedAt}`、`projects.sortOrder.{desc,asc}`
- `projects.form.{createTitle,editTitle,name,description,status,namePlaceholder,descriptionPlaceholder,submitCreate,submitEdit,dialogHint}`
- `projects.validation.{nameRequired,nameTooLong,descriptionTooLong}`
- `projects.toast.{created,updated,deleted}`
- `projects.delete.{title,description,confirm}`
- `common.pagination.{first,prev,next,last,pageInfo,total}`（从原 `tasks.pagination` 迁移）

Run:

```
pnpm --filter @repo/web test
pnpm --filter @repo/web build
pnpm --filter @repo/web typecheck
```
Expected: 全部 PASS；`build` 自动生成 `src/routeTree.gen.ts`（禁止手改，但需提交）

- [ ] **Step 5: 提交（等待用户确认后再执行）**

```bash
git add apps/web/src apps/web/test
git commit -m "feat: 实现前端项目列表与项目管理"
```

---

### Task 7: P8.5 前端项目详情与成员管理

**Files:**

- Create: `apps/web/src/features/projects/project-member-form.ts`
- Modify: `apps/web/src/features/projects/project-api.ts`（新增成员接口）
- Modify: `apps/web/src/features/projects/project-hooks.ts`（新增成员 hooks）
- Create: `apps/web/src/features/projects/components/project-members-panel.tsx`
- Create: `apps/web/src/features/projects/components/project-member-remove-dialog.tsx`
- Create: `apps/web/src/routes/_auth/projects/$projectId.tsx`
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`en-US.json`
- Create: `apps/web/test/features/projects/project-member-form.test.ts`
- Modify: `apps/web/test/features/projects/project-api.test.ts`（成员接口请求断言）

**Interfaces:**

- Consumes: Task 6 的 `project-api` / `project-hooks` / `project-form` / `project-card` / `ProjectFormDialog` / `ProjectDeleteDialog`；Task 2 的成员 API `GET/POST/DELETE /api/projects/:id/members`；Task 3 的任务列表接口（`useTaskList`、`TaskCard`、`Pagination`）；`@repo/shared` 的 `ProjectMemberDto`、`AddProjectMemberInput`、`addProjectMemberSchema`
- Produces:
  - `project-api.ts` 新增：
    - `listProjectMembers(projectId: string): Promise<ProjectMemberDto[]>`（`GET projects/:id/members`）
    - `addProjectMember(projectId: string, input: AddProjectMemberInput): Promise<ProjectMemberDto>`（`POST projects/:id/members`）
    - `removeProjectMember(projectId: string, userId: string): Promise<void>`（`DELETE projects/:id/members/:userId`）
  - `project-hooks.ts` 新增：
    - `useProjectMembers(projectId: string | null)`（`queryKey: projectKeys.members(projectId)`，`enabled: projectId !== null`，`queryFn` 调用 `listProjectMembers(projectId as string)`）
    - `useAddProjectMember(projectId: string)`（成功后 invalidate `projectKeys.members(projectId)` 与 `projectKeys.detail(projectId)`）
    - `useRemoveProjectMember(projectId: string)`（成功后 invalidate `projectKeys.members(projectId)`、`['tasks']` 列表（负责人被清空））
  - `project-member-form.ts`：
    - `projectMemberFormSchema = z.object({ email: z.string().trim().min(1, 'projects.validation.emailInvalid').max(254, 'projects.validation.emailInvalid').regex(EMAIL_PATTERN, 'projects.validation.emailInvalid') })`（`EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/`，与 `auth-forms.ts` 一致）
    - `ProjectMemberFormValues = z.infer<...>`；`toAddProjectMemberInput(values): AddProjectMemberInput`（调用 `addProjectMemberSchema.parse({ email: values.email })`）
  - `routes/_auth/projects/$projectId.tsx`：路由 `createFileRoute('/_auth/projects/$projectId')`
  - `ProjectMembersPanel({ project }: { project: ProjectDto })`；`ProjectMemberRemoveDialog({ project, member, open, onOpenChange })`

- [ ] **Step 1: 编写成员表单与成员 API 测试（失败）**

`apps/web/test/features/projects/project-member-form.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import {
  projectMemberFormSchema,
  toAddProjectMemberInput,
} from '@/features/projects/project-member-form'

it('成员邮箱必填、格式合法并 trim 小写化', () => {
  expect(projectMemberFormSchema.safeParse({ email: '  ' }).success).toBe(false)
  expect(projectMemberFormSchema.safeParse({ email: 'bad' }).success).toBe(false)
  expect(toAddProjectMemberInput({ email: '  Foo@Bar.COM ' })).toEqual({ email: 'foo@bar.com' })
})
```

`project-api.test.ts` 追加断言：

- `listProjectMembers('p1')` → `GET /api/projects/p1/members`
- `addProjectMember('p1', { email: 'u2@example.com' })` → `POST /api/projects/p1/members` JSON
- `removeProjectMember('p1', 'u2')` → `DELETE /api/projects/p1/members/u2`

Run: `pnpm --filter @repo/web test -- test/features/projects`
Expected: FAIL

- [ ] **Step 2: 实现成员表单、API 与 hooks**

按 Interfaces 实现 `project-member-form.ts`、`project-api.ts`、`project-hooks.ts`；导入 `taskKeys` 用于失效（`queryClient.invalidateQueries({ queryKey: taskKeys.lists() })` 或直接 `['tasks']`，优先复用 `taskKeys`）。

Run: `pnpm --filter @repo/web test -- test/features/projects`
Expected: PASS

- [ ] **Step 3: 实现项目详情页与成员面板**

`routes/_auth/projects/$projectId.tsx`：

- `const { projectId } = Route.useParams()`；`useProject(projectId)`；loading 骨架屏；错误态：404 显示 `projects.detail.notFound` + 返回项目列表，其他错误显示 `projects.loadError` + `ApiError.message` + 重试 + 返回；无数据返回 `null`
- 顶部：返回 `/projects` 链接；项目名称、状态 Badge、角色 Badge；描述或 `projects.noDescription`；仅当 `project.role === 'owner'` 时显示“编辑”（打开 `ProjectFormDialog project={project}`）与“删除”（打开 `ProjectDeleteDialog project={project}`）按钮
- `<ProjectMembersPanel project={project} />`
- 项目任务区块（只读列表，本任务先展示，Task 8 增加“新建任务”按钮）：标题 `projects.tasks.title`；`const [taskPage, setTaskPage] = useState(1)`；`useTaskList({ ...DEFAULT_TASK_LIST_QUERY, projectId, page: taskPage })`；骨架屏 / 错误态（重试）/ 空态（`projects.tasks.empty`）；`TaskCard` 列表；`Pagination`（`onPageChange={setTaskPage}`）；创建 / 编辑 / 删除任务后由 TanStack Query 失效自动刷新（Task 8 添加弹窗调用）

`project-members-panel.tsx`：

- `useProjectMembers(project.id)`；标题 `projects.members.title`，成员数可显示 `projects.members.count`（可选）
- owner 可见添加成员表单：`Input` 邮箱 + `Button` 提交（react-hook-form + `zodResolver(projectMemberFormSchema)`；`useAddProjectMember(project.id)`；成功 `toastSuccess('projects.toast.memberAdded')` 并 `reset()`，失败 `toastError(error)` 保留输入；pending 禁用 + `Loader2`）
- 成员列表：每行显示 `name`、`email`、角色 Badge（`projects.role.*`）；非 owner 不显示移除按钮；owner 视角对非 owner 成员显示移除按钮（`Trash2`），点击打开 `ProjectMemberRemoveDialog`；owner 成员自身不显示移除按钮
- 空成员不应出现（至少 owner），无需空态

`project-member-remove-dialog.tsx`：仿 `TaskDeleteDialog`，确认文案 `projects.members.removeDescription` 插值 `{{name}}`、`{{email}}`；调用 `useRemoveProjectMember(project.id)` 的 `mutateAsync(member.userId)`；成功 `toastSuccess('projects.toast.memberRemoved')`、关闭弹窗；失败 `toastError(error)`；pending 禁用 + `Loader2`

- [ ] **Step 4: 补齐 i18n 与验证**

新增 Key（中英文同步）：

- `projects.detail.{back,notFound,edit,delete,noDescription}`（`noDescription` 已在 Task 6；如重复无需重复添加）
- `projects.members.{title,addLabel,emailPlaceholder,add,remove,removeTitle,removeDescription,ownerHint}`
- `projects.tasks.{title,empty}`
- `projects.validation.emailInvalid`
- `projects.toast.{memberAdded,memberRemoved}`

Run:

```
pnpm --filter @repo/web test
pnpm --filter @repo/web build
pnpm --filter @repo/web typecheck
```
Expected: PASS；`routeTree.gen.ts` 自动更新（需提交）

- [ ] **Step 5: 提交（等待用户确认后再执行）**

```bash
git add apps/web/src apps/web/test
git commit -m "feat: 实现前端项目详情与成员管理"
```

---

### Task 8: P8.5 前端任务项目归属与负责人

**Files:**

- Modify: `apps/web/src/features/tasks/task-form.ts`
- Modify: `apps/web/src/features/tasks/task-api.ts`
- Modify: `apps/web/src/features/tasks/task-form-dialog.tsx`
- Create: `apps/web/src/features/tasks/components/task-assignee-select.tsx`
- Modify: `apps/web/src/routes/_auth/tasks/$taskId.tsx`
- Modify: `apps/web/src/routes/_auth/projects/$projectId.tsx`（新增“新建任务”入口）
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`en-US.json`
- Modify: `apps/web/test/features/tasks/task-form.test.ts`
- Modify: `apps/web/test/features/tasks/task-api.test.ts`
- Modify: `apps/web/test/features/tasks/task-query.test.ts`

**Interfaces:**

- Consumes: Task 3/4 的 `TaskDto.projectId` / `TaskDto.assigneeId`、`createTaskSchema` / `updateTaskSchema` 可空 `projectId` / `assigneeId`、`taskListQuerySchema.projectId`；Task 6 的 `useProjectList`、`PROJECT_OPTIONS_QUERY`、`projectKeys`；Task 7 的 `useProjectMembers`、`ProjectDto`
- Produces:
  - `TaskFormValues` 增加 `projectId: string`（`''` 表示个人任务）、`assigneeId: string`（`''` 表示未分配）；`taskFormSchema` 增加 `.refine((v) => v.assigneeId === '' || v.projectId !== '', { path: ['assigneeId'], message: 'tasks.validation.assigneeRequiresProject' })`
  - `emptyTaskFormValues` 增加 `projectId: ''`、`assigneeId: ''`
  - `toCreateTaskInput` / `toUpdateTaskInput` 增加 `projectId: values.projectId || null`、`assigneeId: values.assigneeId || null`
  - `taskToFormValues(task)` 增加 `projectId: task.projectId ?? ''`、`assigneeId: task.assigneeId ?? ''`
  - `toTaskListSearchParams` 增加 `if (query.projectId) params.set('projectId', query.projectId)`
  - `TaskFormDialog` props 增加 `defaultProjectId?: string`；新建时默认表单值 `{ ...emptyTaskFormValues, projectId: defaultProjectId ?? '' }`
  - `TaskAssigneeSelect({ task }: { task: TaskDto })`

- [ ] **Step 1: 先更新任务表单 / API / query 测试（失败）**

`apps/web/test/features/tasks/task-form.test.ts`：

- 测试用 `TaskDto` fixture 增加 `projectId: null, assigneeId: null`
- `toCreateTaskInput` / `toUpdateTaskInput` 期望增加 `projectId: null, assigneeId: null`
- 新增用例：

  ```ts
  it('项目与负责人空串提交为 null，非空原样提交，回填正确', () => {
    expect(
      toCreateTaskInput({ ...emptyTaskFormValues, title: 't', projectId: 'p1', assigneeId: 'u2' }),
    ).toMatchObject({ projectId: 'p1', assigneeId: 'u2' })
    expect(
      toUpdateTaskInput({ ...emptyTaskFormValues, title: 't', projectId: '', assigneeId: '' }),
    ).toMatchObject({ projectId: null, assigneeId: null })
    expect(
      taskToFormValues({ ...task, projectId: 'p1', assigneeId: 'u2' }),
    ).toMatchObject({ projectId: 'p1', assigneeId: 'u2' })
    expect(taskToFormValues({ ...task, projectId: null, assigneeId: null })).toMatchObject({
      projectId: '',
      assigneeId: '',
    })
  })
  it('个人任务表单不允许填写负责人', () => {
    expect(
      taskFormSchema.safeParse({ ...emptyTaskFormValues, title: 't', projectId: '', assigneeId: 'u2' })
        .success,
    ).toBe(false)
  })
  ```

`apps/web/test/features/tasks/task-api.test.ts`：

- `TaskDto` fixture 增加 `projectId: null, assigneeId: null`
- `toTaskListSearchParams` 传 `projectId: 'p1'` 时输出 `projectId=p1`；不传时不出现
- `createTask` 入参可带 `projectId` / `assigneeId` 并原样发送 JSON

`apps/web/test/features/tasks/task-query.test.ts`：

- `parseTaskListSearch({ page: '1', pageSize: '5', projectId: 'p1', sortBy: 'createdAt', sortOrder: 'desc' })` 保留 `projectId: 'p1'`；默认查询不含 `projectId`

Run: `pnpm --filter @repo/web test -- test/features/tasks`
Expected: FAIL

- [ ] **Step 2: 实现 task-form / task-api 改造**

按 Interfaces 修改 `task-form.ts` 与 `task-api.ts`；注意 `taskFormSchema` 的 `.refine` 会使 `safeParse` 错误出现在 `assigneeId` 路径；`emptyTaskFormValues` 类型随 schema 推导。

Run: `pnpm --filter @repo/web test -- test/features/tasks`
Expected: PASS

- [ ] **Step 3: 扩展任务表单弹窗与任务详情**

`task-form-dialog.tsx`：

- 增加 `defaultProjectId?: string` prop
- 获取项目选项：`const projectsQuery = useProjectList(PROJECT_OPTIONS_QUERY)`
- 用 `watch('projectId')`（或 `useWatch`）得到当前 `selectedProjectId`；`const membersQuery = useProjectMembers(selectedProjectId || null)`
- 打开时 `reset(task ? taskToFormValues(task) : { ...emptyTaskFormValues, projectId: defaultProjectId ?? '' })`
- 表单新增两个字段（放在状态 / 优先级下方或截止时间上方，保持响应式 `grid sm:grid-cols-2`）：
  - 项目 Select：`<option value="">{t('tasks.form.noProject')}</option>` + `(projectsQuery.data?.items ?? []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)`；`register('projectId', { onChange: () => setValue('assigneeId', '') })`，确保项目变化时负责人重置
  - 负责人 Select：`disabled={!selectedProjectId}`；`<option value="">{t('tasks.form.unassigned')}</option>` + `(membersQuery.data ?? []).map(m => <option key={m.userId} value={m.userId}>{m.name}</option>)`；字段下方按现有模式展示 `errors.assigneeId?.message` 的 `translateKey` 文案
- 提交仍走 `toCreateTaskInput` / `toUpdateTaskInput`；pending / 错误处理保持原逻辑

`task-assignee-select.tsx`：

- `const membersQuery = useProjectMembers(task.projectId)`（`task.projectId` 为 null 时 disabled）
- `const mutation = useUpdateTask()`
- 若 `task.projectId === null`：渲染 `<span className="text-sm text-muted-foreground">{t('tasks.detail.personalTask')}</span>`
- 否则渲染 `Select`：`value={task.assigneeId ?? ''}`、`disabled={mutation.isPending || membersQuery.isPending}`、`aria-label={t('tasks.detail.assignee')}`；选项为空（`tasks.form.unassigned`）+ 成员姓名；`onChange` 调用 `mutateAsync({ id: task.id, input: { assigneeId: value || null } })`，成功 `toastSuccess('tasks.toast.assigneeUpdated')`，失败 `toastError(error)`（不写乐观值，失败保持不变）；中文注释说明为什么 `''` 转 `null`

`routes/_auth/tasks/$taskId.tsx`：

- 主信息卡片 `grid` 增加两项：项目（`const projectQuery = useProject(task.projectId)`；`task.projectId === null` 显示 `tasks.detail.personalTask`，否则 `<Link to="/projects/$projectId" params={{ projectId: task.projectId }} className="text-sm underline-offset-4 hover:underline">{projectQuery.data?.name ?? task.projectId}</Link>`）；负责人（`<TaskAssigneeSelect task={task} />`）
- 保留状态 / 优先级 / 截止时间 / 创建 / 更新时间字段

`routes/_auth/projects/$projectId.tsx`：

- 项目任务区块标题右侧增加“新建任务”按钮（所有项目成员可用），打开 `<TaskFormDialog open={createOpen} onOpenChange={setCreateOpen} defaultProjectId={project.id} />`；成功后列表通过 `taskKeys.lists()` 失效自动刷新

- [ ] **Step 4: 补齐 i18n 并验证**

新增 Key（中英文同步）：

- `tasks.form.{project,noProject,assignee,unassigned}`
- `tasks.detail.{project,personalTask,assignee}`
- `tasks.toast.assigneeUpdated`
- `tasks.validation.assigneeRequiresProject`
- `projects.tasks.create`

Run:

```
pnpm --filter @repo/web test
pnpm --filter @repo/web build
pnpm --filter @repo/web typecheck
```
Expected: PASS

- [ ] **Step 5: 提交（等待用户确认后再执行）**

```bash
git add apps/web/src apps/web/test
git commit -m "feat: 实现前端任务项目归属与负责人"
```

---

### Task 9: P8.5 前端评论与活动记录

**Files:**

- Create: `apps/web/src/features/comments/comment-form.ts`
- Create: `apps/web/src/features/comments/comment-api.ts`
- Create: `apps/web/src/features/comments/comment-hooks.ts`
- Create: `apps/web/src/features/comments/components/task-comments.tsx`
- Create: `apps/web/src/features/activities/activity-api.ts`
- Create: `apps/web/src/features/activities/activity-hooks.ts`
- Create: `apps/web/src/features/activities/activity-format.ts`
- Create: `apps/web/src/features/activities/components/activity-list.tsx`
- Create: `apps/web/src/features/activities/components/task-activity-section.tsx`
- Create: `apps/web/src/features/activities/components/project-activity-section.tsx`
- Modify: `apps/web/src/routes/_auth/tasks/$taskId.tsx`（加入评论与活动区块）
- Modify: `apps/web/src/routes/_auth/projects/$projectId.tsx`（加入项目活动区块）
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`en-US.json`
- Create: `apps/web/test/features/comments/comment-form.test.ts`
- Create: `apps/web/test/features/activities/activity-format.test.ts`

**Interfaces:**

- Consumes: Task 5 的评论 / 活动接口与 `@repo/shared` 的 `CommentDto`、`CreateCommentInput`、`CommentListQuery`、`ActivityDto`、`ActivityType`、`ActivityChange`、`ActivityChangeField`、`ACTIVITY_TYPES`、`ACTIVITY_CHANGE_FIELDS`、`COMMENT_CONTENT_MAX_LENGTH`、`createCommentSchema`、`commentListQuerySchema`、`activityListQuerySchema`；`@/components/pagination`；`@/features/tasks/task-format` 的 `formatDateTime`；`@/lib/utils` 的 toast 工具；`@/i18n` 的 `translateKey` / `TranslationKey`
- Produces:
  - `comment-form.ts`：`commentFormSchema = z.object({ content: z.string().trim().min(1, 'comments.validation.contentRequired').max(COMMENT_CONTENT_MAX_LENGTH, 'comments.validation.contentTooLong') })`、`CommentFormValues`、`emptyCommentFormValues = { content: '' }`、`toCreateCommentInput(values): CreateCommentInput`（调用 `createCommentSchema.parse`）
  - `comment-api.ts`：
    - `toCommentListSearchParams(query: CommentListQuery): URLSearchParams`（page、pageSize）
    - `listTaskComments(taskId: string, query: CommentListQuery): Promise<Paginated<CommentDto>>`（`GET tasks/:id/comments`）
    - `createTaskComment(taskId: string, input: CreateCommentInput): Promise<CommentDto>`（`POST tasks/:id/comments`）
  - `comment-hooks.ts`：
    - `commentKeys = { all: ['comments'] as const, taskLists: (taskId: string) => [...all, 'task', taskId] as const, taskList: (taskId: string, query: CommentListQuery) => [...taskLists(taskId), query] as const }`
    - `useTaskComments(taskId: string, query: CommentListQuery)`（`placeholderData: keepPreviousData`）
    - `useCreateComment(taskId: string)`（成功后 invalidate `commentKeys.taskLists(taskId)` 与 `activityKeys.taskLists(taskId)`）
  - `activity-api.ts`：`toActivityListSearchParams(query: ActivityListQuery): URLSearchParams`、`listTaskActivities(taskId: string, query: ActivityListQuery): Promise<Paginated<ActivityDto>>`（`GET tasks/:id/activities`）、`listProjectActivities(projectId: string, query: ActivityListQuery): Promise<Paginated<ActivityDto>>`（`GET projects/:id/activities`）
  - `activity-hooks.ts`：
    - `activityKeys = { all: ['activities'] as const, taskLists: (taskId: string) => [...all, 'task', taskId] as const, taskList: (taskId: string, query: ActivityListQuery) => [...taskLists(taskId), query] as const, projectLists: (projectId: string) => [...all, 'project', projectId] as const, projectList: (projectId: string, query: ActivityListQuery) => [...projectLists(projectId), query] as const }`
    - `useTaskActivities(taskId: string, query: ActivityListQuery)`、`useProjectActivities(projectId: string, query: ActivityListQuery)`（均 `placeholderData: keepPreviousData`）
  - `activity-format.ts`：
    - `ACTIVITY_TYPE_LABEL_KEYS: Record<ActivityType, TranslationKey>` → `activities.type.{task_created,task_updated,task_deleted,comment_created}`
    - `ACTIVITY_FIELD_LABEL_KEYS: Record<ActivityChangeField, TranslationKey>` → `activities.fields.{title,description,status,priority,dueAt,projectId,assigneeId}`
    - `getChangedFieldLabelKeys(changes: ActivityChange[]): TranslationKey[]`（按出现顺序去重返回对应 Key）
  - 组件：
    - `TaskComments({ taskId }: { taskId: string })`
    - `ActivityList({ activities }: { activities: ActivityDto[] })`
    - `TaskActivitySection({ taskId }: { taskId: string })`
    - `ProjectActivitySection({ projectId }: { projectId: string })`

- [ ] **Step 1: 编写前端失败测试**

`apps/web/test/features/comments/comment-form.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { commentFormSchema, toCreateCommentInput } from '@/features/comments/comment-form'

it('评论内容必填、裁剪并限制 2000 字', () => {
  expect(commentFormSchema.safeParse({ content: '  ' }).success).toBe(false)
  expect(commentFormSchema.safeParse({ content: 'a'.repeat(2001) }).success).toBe(false)
  expect(toCreateCommentInput({ content: '  你好  ' })).toEqual({ content: '你好' })
})
```

`apps/web/test/features/activities/activity-format.test.ts`：

```ts
import { ACTIVITY_CHANGE_FIELDS, ACTIVITY_TYPES } from '@repo/shared'
import { describe, expect, it } from 'vitest'
import {
  ACTIVITY_FIELD_LABEL_KEYS,
  ACTIVITY_TYPE_LABEL_KEYS,
  getChangedFieldLabelKeys,
} from '@/features/activities/activity-format'

it('活动类型与字段标签映射覆盖所有枚举值', () => {
  expect(Object.keys(ACTIVITY_TYPE_LABEL_KEYS).sort()).toEqual([...ACTIVITY_TYPES].sort())
  expect(Object.keys(ACTIVITY_FIELD_LABEL_KEYS).sort()).toEqual([...ACTIVITY_CHANGE_FIELDS].sort())
})

it('变更字段按出现顺序去重', () => {
  expect(
    getChangedFieldLabelKeys([
      { field: 'status', from: 'todo', to: 'in_progress' },
      { field: 'assigneeId', from: null, to: 'u2' },
      { field: 'status', from: 'in_progress', to: 'completed' },
    ]),
  ).toEqual(['activities.fields.status', 'activities.fields.assigneeId'])
})
```

Run: `pnpm --filter @repo/web test -- test/features/comments test/features/activities`
Expected: FAIL

- [ ] **Step 2: 实现评论与活动数据层 / 格式化工具**

按 Interfaces 实现 `comment-form.ts`、`comment-api.ts`、`comment-hooks.ts`、`activity-api.ts`、`activity-hooks.ts`、`activity-format.ts`；`useCreateComment` 与 `activity-hooks` 之间按模块依赖单向引用（comments → activities），不产生循环。

Run: `pnpm --filter @repo/web test -- test/features/comments test/features/activities`
Expected: PASS

- [ ] **Step 3: 实现评论与活动组件并接入页面**

`task-comments.tsx`：

- `const [page, setPage] = useState(1)`；`const query = { page, pageSize: 10 }`；`useTaskComments(taskId, query)`
- 标题 `comments.title`；添加表单使用 `react-hook-form` + `zodResolver(commentFormSchema)`，默认 `emptyCommentFormValues`；`Textarea`（`comments.placeholder`）+ 提交按钮（`comments.submit`，pending 禁用 + `Loader2`）；提交 `await createMutation.mutateAsync(toCreateCommentInput(values))` 后 `toastSuccess('comments.toast.created')`、`reset()`、`setPage(1)`（最新评论在第一页顶部）；失败 `toastError(error)` 保留内容
- 列表：骨架屏；错误态 `comments.loadError` + `ApiError.message` + 重试；空态 `comments.empty`；每条显示 `authorName`、`formatDateTime(createdAt, language)`、`content`（`whitespace-pre-wrap`）；`Pagination` 控制页码
- 无硬编码文案

`task-activity-section.tsx` / `project-activity-section.tsx`：

- 各自 `const [page, setPage] = useState(1)`，`query = { page, pageSize: 10 }`；分别调用 `useTaskActivities(taskId, query)` / `useProjectActivities(projectId, query)`
- 标题 `activities.taskTitle` / `activities.projectTitle`；骨架屏 / 错误态（`activities.loadError` + `ApiError.message` + 重试）/ 空态 `activities.empty`；`<ActivityList activities={data.items} />`；`<Pagination ... />`

`activity-list.tsx`：

- 每条：`actorName` 加粗 / 正文 `t(ACTIVITY_TYPE_LABEL_KEYS[activity.type], { title: activity.data.title })`；若 `activity.data.changes?.length`，下一行 muted 小字 `t('activities.fieldsChanged', { fields: getChangedFieldLabelKeys(activity.data.changes).map((key) => t(key)).join(', ') })`；右侧时间 `formatDateTime(activity.createdAt, language)`；使用 `<ul className="space-y-3">`

页面接入：

- `routes/_auth/tasks/$taskId.tsx`：主信息卡片下方依次加入 `<TaskComments taskId={task.id} />`、`<TaskActivitySection taskId={task.id} />`
- `routes/_auth/projects/$projectId.tsx`：项目任务区块下方加入 `<ProjectActivitySection projectId={project.id} />`

- [ ] **Step 4: 补齐 i18n 并验证**

新增 Key（中英文同步）：

- `comments.{title,empty,placeholder,submit,loadError}`
- `comments.validation.{contentRequired,contentTooLong}`
- `comments.toast.created`
- `activities.{taskTitle,projectTitle,empty,loadError,fieldsChanged}`
- `activities.type.{task_created,task_updated,task_deleted,comment_created}`
- `activities.fields.{title,description,status,priority,dueAt,projectId,assigneeId}`

Run:

```
pnpm --filter @repo/web test
pnpm --filter @repo/web build
pnpm --filter @repo/web typecheck
```
Expected: PASS

- [ ] **Step 5: 提交（等待用户确认后再执行）**

```bash
git add apps/web/src apps/web/test
git commit -m "feat: 实现前端评论与活动记录"
```

---

### Task 10: P3 / P8.5 整体验收与路线图同步

**Files:**

- Modify: `PROJECT_SPEC.md`（第 2.3、2.4、2.6、4、10、15 P8.5、23、24 节及头部）
- Audit: `packages/*`、`apps/server/src`、`apps/web/src`（分层、权限、文案、依赖白名单）

**Interfaces:**

- Consumes: Task 1–9 全部实现与测试
- Produces: 全量质量门禁通过；`PROJECT_SPEC.md` 中 P3.1–P3.5 与 P8.5 全部勾选；路线图下一阶段切换为 P4

- [ ] **Step 1: 代码审计**

检查并仅在发现违规时修复：

- 后端所有项目 / 任务 / 评论 / 活动查询均带权限条件（`project_member` 或任务可见性条件），无先全表查询再应用层过滤；无硬编码错误文案；`sql.raw` 仅用于白名单排序方向。
- 每个新增 `messageKey` 在 `apps/server/src/common/i18n/messages.ts` 与 `apps/web/src/i18n/locales/{zh-CN,en-US}.json` 均有中英文翻译，`locales.test.ts` 通过。
- 前端业务请求仅经 `request<T>`，无 `any`、无硬编码文案、无新增非白名单依赖（`git diff` 确认 `package.json` 无新增依赖）；所有提交按钮 pending 时禁用。
- 数据库迁移文件完整，`packages/db/drizzle` 中迁移可从头执行（`packages/db/test` 与集成测试均已验证）。
- 若发现重构需求，先单独验证并作为 `refactor: ...` 提交（等待用户确认），再继续本任务。

- [ ] **Step 2: 全量质量门禁**

Run:

```
pnpm exec biome check --write .
pnpm lint
pnpm typecheck
pnpm build
pnpm test
```
Expected: Biome 0 error；全仓 typecheck / build 通过；`@repo/shared`、`@repo/server`（含集成测试，独立库 `taskflow_tasks_test` 与 `taskflow_projects_test`）、`@repo/db`、`@repo/web` 测试全部 PASS；不触碰开发库 `taskflow`。

- [ ] **Step 3: 端到端冒烟（更新路线图前执行）**

1. 启动 `pnpm --filter @repo/server dev` 与 `pnpm --filter @repo/web dev`，确认 `http://localhost:3000/api/health` 与 `http://localhost:5173` 可访问。
2. 浏览器或 HTTP 冒烟（记录结果，使用 `p3-smoke-*@example.com` 临时账号，结束后清理）：
   - 用户 A 创建项目 P；项目列表与详情显示正常；A 在详情页添加用户 B 为成员；重复添加 B 返回 409 且 toast 本地化提示；非 owner B 看不到编辑 / 删除与成员移除按钮，直接调用相应 API 返回 403。
   - A 在项目详情页新建任务并分配给 B；B 登录可看到项目 P 与任务、在任务详情切换负责人 / 状态、发表评论；评论显示作者名；活动区块显示创建 / 更新 / 评论记录，并按时间倒序分页。
   - 用户 C（非成员）直接访问项目 / 任务 / 评论 / 活动 URL 均显示不存在或无权限（后端 404）；任务列表中 C 看不到 P 内任务。
   - B 创建个人任务（不选项目）；A 不可见；个人任务详情负责人区域显示个人任务说明，不提供负责人选择。
   - A 移除成员 B 后，B 访问项目与任务均 404；此前分配给 B 的项目任务负责人变为未分配（A 详情页可见）。
   - A 删除项目后项目下任务 / 评论 / 活动被清理；B 的个人任务不受影响。
   - 语言切换中英文后新增文案与错误 toast 均正确切换；窄屏下项目列表 / 详情 / 评论与活动区块无横向溢出；控制台无未捕获错误。
3. 清理临时数据（删除 `p3-smoke-*@example.com` 用户，项目与任务随外键级联清理），停止 dev 进程。

- [ ] **Step 4: 同步 `PROJECT_SPEC.md` 进度与勾选**

按文件当前内容更新：

1. 头部当前阶段改为：`> 当前阶段：P3 项目与协作功能（含 P8.5 协作界面）已完成 → 下一阶段 P4 — Redis 与缓存。`
2. 第 2.3 节数据库：勾选事务与约束设计（P3 已落库复合主键、CHECK、级联外键与成员移除事务）或按实际实现说明；第 2.4 节权限：补充项目成员权限与任务可见性统一校验说明。
3. 第 2.6 节前端现状：补充项目列表 / 项目详情 / 成员管理 / 任务项目归属与负责人 / 评论与活动记录界面已落地，P8.5 完成。
4. 第 4 节阶段表：P3 状态改为 `已完成`；P8 状态改为 `已完成`（P8.1–P8.5 全部完成）；执行顺序说明更新为 P3 已完成、下一步 P4。
5. 第 10 节：P3.1–P3.5 所有子项改为 `[x]`，并补充实际落地说明（模型字段、角色、权限规则、成员移除取消分配、评论 / 活动结构、API 路径）。
6. 第 15 节 P8.5：项目列表 / 项目详情 / 成员管理 / 任务分配 / 评论与活动记录全部改为 `[x]`；执行时机说明更新为 P8.1–P8.5 全部完成。
7. 第 23 节：`已完成` 追加 P3 与 P8.5 条目；当前阶段改为 `## 当前阶段：P3 已完成，准备进入 P4`；「接下来的执行顺序」改为从 P4 开始（P4 → P5 → P6 → P9 → P10，P7 贯穿）。
8. 第 24 节：第四步改为 `第四步：根据业务需求增加项目协作（P3，已完成）。`，第五步改为 `第五步：引入 Redis 和后台任务（P4、P5，下一步）。`

- [ ] **Step 5: 格式化文档并最终检查**

Run:

```
pnpm exec biome check --write PROJECT_SPEC.md docs/superpowers/plans/2026-12-19-p3-projects-collaboration.md
pnpm lint
```
Expected: 格式化成功，`pnpm lint` 0 error；`grep -n "P3.*待开始\|P8.*部分完成" PROJECT_SPEC.md` 无残留旧状态。

- [ ] **Step 6: 提交（等待用户确认后再执行）**

```bash
git add PROJECT_SPEC.md docs/superpowers/plans/2026-12-19-p3-projects-collaboration.md
git commit -m "docs: 完成 P3 项目与协作功能并同步开发进度"
```

---

## 执行顺序与依赖关系

1. Task 1 → Task 2 → Task 3 → Task 4 → Task 5 严格顺序（数据库表、错误码、服务依赖逐层叠加，Task 5 依赖 Task 1–4 的 TaskService/ProjectService 签名）。
2. Task 6 → Task 7 → Task 8 → Task 9 顺序执行（复用前一步的 hooks / 组件 / i18n Key；Task 8 依赖 Task 7 的 `useProjectMembers` 与项目详情页；Task 9 依赖 Task 8 的任务详情页面结构）。
3. Task 10 在全部代码任务通过后执行；每个任务完成后先等待用户审核再提交，不批量合并提交。
4. 若实现中发现计划中的签名需要调整，先同步修改本计划对应任务与 Interfaces，再实现，确保前后任务类型一致。
