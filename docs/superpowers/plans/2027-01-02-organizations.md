# 组织（团体）与项目归属 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在保持「用户为主体、个人空间不变」的前提下，引入可创建、可邀请加入的多对多组织（团体）；组织项目归属某个组织且访问严格等于 `组织成员 AND 项目成员`，个人项目保持 `project.org_id IS NULL`。

**Architecture:** 新增 `organization` / `organization_member` / `organization_invitation` 三张表与 `project.org_id`（可空、`ON DELETE RESTRICT`），不引入 active-org 会话、不做租户隔离；组织访问门禁集中在 `ProjectService` 与 `task-visibility.ts` 两个既有收口点；成员移除/退出时跨该组织全部项目清理项目成员与任务负责人；项目所有权需先移交给另一名项目成员，才能退出/移除/注销组织项目；组织成员注销账号时保留组织内任务/评论/活动/附件（创建者引用改为 `SET NULL`），个人数据在事务内显式删除。

**Tech Stack:** PostgreSQL + Drizzle ORM（新增 2 个迁移）、NestJS（Controller → Service → Repository、`BusinessException` + 统一响应/i18n）、Zod（`@repo/shared` 契约）、React 19 + TanStack Router/Query + shadcn/ui + `lucide-react` + `sonner` + i18next、Vitest、Biome。

**Spec:** 2027-01-02 对话决策：组织角色仅 `owner / member`；邀请走单次邀请链接（7 天有效，owner 创建/撤销）；退出/移除/注销前必须先移交组织所有权或名下组织项目；组织下仍有项目时拒绝解散；个人项目/任务与现有行为完全兼容；不新增依赖、不手改 `routeTree.gen.ts`。

## Global Constraints

- 访问公式（唯一口径）：组织项目 = `organization_member(org_id, user_id)` 存在 **AND** `project_member(project_id, user_id)` 存在；个人项目（`org_id IS NULL`）与个人任务（`project_id IS NULL`）沿用现状；非组织成员访问组织、组织项目与任务一律按不存在处理（404，不泄露存在性）；组织内非 owner 成员执行 owner 操作返回无权限（403/`FORBIDDEN`）。
- 组织角色只有 `owner` 与 `member`；创建者自动为 `owner`；`organization_member` 上以部分唯一索引保证每个组织至多一个 `owner`；转让所有权必须在事务中先降级旧 owner 再提升新 owner 以避免唯一索引冲突。
- 常量（定义在 `@repo/shared`，前后端与后端校验共用）：`ORGANIZATION_NAME_MAX_LENGTH = 50`、`ORGANIZATION_DESCRIPTION_MAX_LENGTH = 500`、`ORGANIZATION_MAX_OWNED_PER_USER = 10`、`ORGANIZATION_INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000`、`ORGANIZATION_INVITATION_TOKEN_BYTES = 32`（base64url）、`PERSONAL_ORGANIZATION_FILTER = 'personal'`（项目列表/创建表单中代表个人空间的保留值，组织 id 为 uuidv7 不会冲突）。
- 邀请：owner 才能创建/列出/撤销邀请；任意登录用户凭有效 token 接受；单次使用（接受后失效）；同一用户重复接受幂等返回组织；已过期（`expiresAt <= now`）、已撤销、已被他人接受一律返回 `ORGANIZATION_INVITATION_INVALID`（404）；列表只返回仍待接受（未接受、未撤销、未过期）的邀请，并包含 token 供 owner 再次复制链接；不做邮件发送、不做站内通知。
- 限流（沿用现有 IP 维度 `RateLimitGuard`）：`POST /organizations` 10 次/分钟（另加每人最多拥有 10 个组织）；`POST /organizations/:id/invitations` 20 次/分钟；`POST /organizations/invitations/:token/accept` 20 次/分钟。
- 组织解散：owner 才能删除；存在任意项目（active/archived 均算）返回 `ORGANIZATION_HAS_PROJECTS`（409）；删除级联清理成员与邀请。
- 退出/移除：组织 owner 不能退出（`ORGANIZATION_OWNER_CANNOT_LEAVE`，409）；owner 不能移除自己；待移除/退出者在组织内仍拥有任意项目（`project.owner_id = user AND project.org_id = org`）时返回 `ORGANIZATION_MEMBER_OWNS_PROJECTS`（409）；通过后在同一事务内：锁定该组织所有项目下的任务行（按 `project_id` 排序避免死锁）、置空其在这些项目中的任务负责人、删除其在这些项目中的 `project_member` 行、删除组织成员行；提交后失效被移除者及受影响项目其余成员的 `TaskCacheService` 与 `DashboardCacheService` 用户版本缓存。
- 项目所有权转让：仅当前项目 owner 可调用；目标必须是该项目成员；目标为本人时幂等返回当前 DTO；事务内更新 `project.owner_id` 并将原 owner 降为 `member`、目标升为 `owner`；新旧 owner 均不自动获得/失去组织成员身份。**v1 不提供组织 owner 对「自己不是成员的项目」的治理入口**（避免无主项目的唯一路径是先让项目 owner 转让；此限制记录在 `PROJECT_SPEC.md`，不实现额外治理接口/页面）。
- 组织项目创建：任意组织成员可创建，自动成为 `project.owner_id`、`project_member(role=owner)`；非组织成员创建（`orgId` 指向非本人所在组织）返回 `ORGANIZATION_NOT_FOUND`（404）。
- 项目成员添加：组织项目的 `POST /api/projects/:id/members` 要求目标用户同时也是该组织成员，否则返回 `PROJECT_MEMBER_MUST_BE_ORG_MEMBER`（400）；个人项目行为不变。
- 项目列表过滤：`GET /api/projects?orgId=<id>` 先校验调用者是该组织成员（否则 404）；`orgId=personal` 只返回 `org_id IS NULL` 的个人项目；不传 `orgId` 返回当前用户全部可见项目（含组织门禁）；项目创建后不支持修改 `orgId`。
- 账号注销：若用户是任意组织 owner → `ORGANIZATION_OWNER_CANNOT_LEAVE`；若用户拥有任意组织项目 → `ORGANIZATION_MEMBER_OWNS_PROJECTS`；校验通过后在单事务内先删除其个人任务（`project_id IS NULL AND user_id = user`）再删除用户（个人项目级联删除、其组织成员/项目成员/通知/幂等/AI 会话级联清理）；组织项目/任务/评论/活动/附件保留，创建者引用置空；个人任务附件对象由既有每日孤儿清理兜底。
- 内容保留的数据库语义：`task.user_id`、`comment.author_id`、`activity.actor_id`、`task_attachment.uploader_id` 改为可空 + `ON DELETE SET NULL`；新增 CHECK `task_personal_requires_creator`：`project_id IS NOT NULL OR user_id IS NOT NULL`；`project.owner_id` 保持 `NOT NULL` + `ON DELETE CASCADE`（依赖注销前必须移交组织项目，个人项目随注销删除符合预期）。
- 错误码（`ErrorCode`）与 HTTP/MessageKey 映射：`OrganizationNotFound=404/organization.error.not_found`、`OrganizationMemberNotFound=404/organization.error.member_not_found`、`OrganizationOwnerCannotLeave=409/organization.error.owner_cannot_leave`、`OrganizationMemberOwnsProjects=409/organization.error.member_owns_projects`、`OrganizationHasProjects=409/organization.error.has_projects`、`OrganizationLimitReached=409/organization.error.limit_reached`、`OrganizationInvitationInvalid=404/organization.error.invitation_invalid`、`ProjectMemberMustBeOrgMember=400/project.error.member_must_be_org_member`。文案中英文同步写入 `apps/server/src/common/i18n/messages.ts` 与 `apps/web/src/i18n/locales/{zh-CN,en-US}.json`。
- 所有业务错误必须抛 `BusinessException(ErrorCode, MessageKey)`，禁止硬编码中文/英文；响应结构、分页结构不变。
- 不新增 npm 依赖（token 用 `node:crypto` 的 `randomBytes`；图标用 `lucide-react`；提示用 `sonner`）；TypeScript `strict: true`，禁止 `any`；不手改 `apps/web/src/routeTree.gen.ts`（执行 web build/dev 让 TanStack Router 插件生成）。
- 每个 Task 结束运行对应范围测试与 `lint`/`typecheck`，失败先修复；测试命令：`pnpm --filter @repo/shared test`、`pnpm --filter @repo/db test`、`pnpm --filter @repo/server exec vitest run <path>`、`pnpm --filter @repo/web exec vitest run <path>`；集成测试使用独立测试库（`TEST_DATABASE_URL`，库名 `_test` 结尾，通过 `loadScopedTestDatabaseUrl('<scope>')` 派生）。
- 组织与个人数据完全兼容：所有既有个人项目/任务/评论/活动/附件在迁移后行为不变；不实现组织间项目转移、组织头像、组织归档、组织级角色 `admin`、组织级通知、完整多租户。

## Review Focus

1. **残留 `project_member` 绕过组织门禁**：用户被移出组织后若仍能在 `project_member` 留下一行（或测试手工构造这种脏数据），项目详情、项目列表、任务列表/详情、任务搜索、仪表盘统计、附件/评论/活动、AI 工具都必须不可见（404 或不出现在结果中）；仅依赖清理事务不够，SQL 门禁本身要生效。
2. **所有权与生命周期死锁/悬空**：组织 owner 退出、项目 owner 退出/被移除/注销账号时被 409 拦截；先转让项目所有权（且目标必须是项目成员）后再退出/移除/注销成功；组织 owner 转让给成员后原 owner 变成普通成员；最后一名 owner 不能被移除；组织内仍有项目时解散被拒。
3. **邀请 token 生命周期与并发**：过期、已撤销、已被他人接受返回 `ORGANIZATION_INVITATION_INVALID`；同一用户重复接受幂等成功；两个不同用户并发接受同一 token 只成功一个；非 owner 成员创建/列出/撤销邀请返回 `FORBIDDEN`；非成员访问组织任意端点返回 `ORGANIZATION_NOT_FOUND`；token 不出现在非 owner 可读的响应中。
4. **账号注销的数据去向**：普通组织成员注销后，其创建的组织任务、评论、活动记录、附件及对象元数据仍存在且创建者引用为 `null`，个人任务与个人项目被删除，组织成员与项目成员关系被清理，项目成员/任务负责人缓存失效；组织 owner 或组织项目 owner 注销被 409 拦截；数据库拒绝「个人任务且创建者为 null」。
5. **可空创建者的展示与权限退化**：评论/活动作者为 `null` 时前端不崩溃并显示本地化「已注销用户」；附件上传者为 `null` 时仅任务创建者（非 null）或项目 owner 可删；任务 `userId` 为 `null` 时通知收件人集合、缓存失效、通知 outbox 不产生 `null` 收件人且不抛错。

---

## 文件结构总览

**`packages/shared`**

- 新增 `src/schemas/organization.ts`：组织/成员/邀请 DTO、创建/更新/转让 Schema、常量与保留值。
- 修改 `src/schemas/project.ts`：`orgId` 字段与列表过滤。
- 修改 `src/schemas/task.ts`、`comment.ts`、`activity.ts`、`task-attachment.ts`：创建者/作者/操作者/上传者可空。
- 修改 `src/errors/error-codes.ts`、`src/errors/message-keys.ts`、`src/index.ts`。
- 测试：新增 `test/schemas/organization.test.ts`；更新 `test/schemas/project.test.ts`、`comment.test.ts`、`activity.test.ts`、`task.test.ts`、`task-attachment.test.ts` 中受可空字段影响的断言。

**`packages/db`**

- 新增 `src/schema/organization.ts`；修改 `src/schema/project.ts`、`task.ts`、`comment.ts`、`activity.ts`、`task-attachment.ts`、`src/schema/index.ts`。
- 两次 `drizzle-kit generate` 迁移（`--name organizations`、`--name durable_creator_refs`）。
- 测试：新增 `test/organization.test.ts`；更新 `test/collaboration.test.ts`、`test/task.test.ts` 中用户删除级联断言。

**`apps/server`**

- 新增 `src/modules/organizations/`：`organization.repository.ts`、`organization-member.repository.ts`、`organization-invitation.repository.ts`、`organization-invitation.mapper.ts`、`organization.service.ts`、`organization.controller.ts`、`organization.module.ts`。
- 新增 `src/modules/projects/project-visibility.ts`（项目组织门禁 SQL 条件）。
- 修改 `project.repository.ts`、`project-member.repository.ts`、`project.service.ts`、`project.controller.ts`、`project.module.ts`、`task-visibility.ts`、`dashboard.repository.ts`。
- 修改 `me.repository.ts`、`me.service.ts`。
- 修改 `comment.repository.ts`、`comment.service.ts`、`activity.repository.ts`、`activity.mapper.ts`、`task.repository.ts`、`task.service.ts`、`task-attachment.repository.ts`、`task-attachment.service.ts`。
- 修改 `app.module.ts`、`common/exceptions/error-defaults.ts`、`common/i18n/messages.ts`。
- 测试：新增 `test/helpers/organization-stub.ts`、`test/modules/organizations/organization.service.test.ts`、`test/integration/organizations.test.ts`、`test/integration/organization-gate.test.ts`、`test/modules/me/me.service.test.ts`（更新）；更新既有 `ProjectService`/`MeService` 构造点与任务/评论/活动/附件单测（共 7 + 2 + 若干文件，见各 Task）。

**`apps/web`**

- 新增 `src/features/organizations/`：`organization-api.ts`、`organization-hooks.ts`、`organization-form.ts`、`components/organization-form-dialog.tsx`、`components/organization-members-panel.tsx`、`components/organization-invitations-panel.tsx`。
- 新增路由：`src/routes/_auth/organizations/index.tsx`、`src/routes/_auth/organizations/$orgId.tsx`、`src/routes/_auth/invite.$token.tsx`。
- 修改 `src/components/layout/app-header.tsx`、`src/routes/_auth/route.tsx`（如需无）、`src/features/comments/components/task-comments.tsx`、`src/features/activities/components/activity-list.tsx`。
- 修改 `src/features/projects/`：`project-api.ts`、`project-hooks.ts`、`project-form.ts`、`project-query.ts`、`components/project-form-dialog.tsx`、`project-filters.tsx`、`project-card.tsx`、`project-members-panel.tsx`；修改路由 `src/routes/_auth/projects/index.tsx`、`src/routes/_auth/projects/$projectId.tsx`；修改 `src/features/settings/components/delete-account-dialog.tsx` 提示。
- 修改 `src/i18n/locales/zh-CN.json`、`en-US.json`。
- 测试：新增 `test/features/organizations/{organization-form,organization-api,organization-invitations-panel}.test.ts(x)`；更新 `test/features/projects/{project-form,project-api,project-query}.test.ts`。

---

### Task 1: 共享组织契约、错误码与文案键

**Files:**

- Create: `packages/shared/src/schemas/organization.ts`
- Create: `packages/shared/test/schemas/organization.test.ts`
- Modify: `packages/shared/src/errors/error-codes.ts`
- Modify: `packages/shared/src/errors/message-keys.ts`
- Modify: `packages/shared/src/index.ts`

**Interfaces:**

- Produces:
  - `ORGANIZATION_ROLES = ['owner', 'member'] as const`、`organizationRoleSchema`、`OrganizationRole`
  - `ORGANIZATION_NAME_MAX_LENGTH = 50`、`ORGANIZATION_DESCRIPTION_MAX_LENGTH = 500`、`ORGANIZATION_MAX_OWNED_PER_USER = 10`、`ORGANIZATION_INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000`、`ORGANIZATION_INVITATION_TOKEN_BYTES = 32`
  - `ORGANIZATION_INVITATION_STATUSES = ['pending', 'accepted', 'revoked', 'expired'] as const`、`organizationInvitationStatusSchema`、`OrganizationInvitationStatus`
  - `organizationSchema` → `OrganizationDto = { id; name; description: string | null; role: OrganizationRole; createdAt; updatedAt }`
  - `createOrganizationSchema` → `CreateOrganizationInput = { name: string; description?: string | null }`
  - `updateOrganizationSchema` → `UpdateOrganizationInput = { name?: string; description?: string | null }`（至少一个字段）
  - `organizationMemberSchema` → `OrganizationMemberDto = { orgId; userId; email; name; imageUrl: string | null; role: OrganizationRole; joinedAt }`
  - `organizationInvitationSchema` → `OrganizationInvitationDto = { id; orgId; token; status; expiresAt; createdAt; inviterId: string | null; inviterName: string | null }`
  - `organizationInvitationPreviewSchema` → `OrganizationInvitationPreviewDto = { organizationId; organizationName; inviterName: string | null; status; expiresAt }`
  - `transferOwnershipSchema` → `TransferOwnershipInput = { userId: string }`（`z.string().trim().min(1)`）
  - `ErrorCode` 新增：`OrganizationNotFound`、`OrganizationMemberNotFound`、`OrganizationOwnerCannotLeave`、`OrganizationMemberOwnsProjects`、`OrganizationHasProjects`、`OrganizationLimitReached`、`OrganizationInvitationInvalid`、`ProjectMemberMustBeOrgMember`
  - `MessageKey` 新增：`OrganizationNotFound`、`OrganizationMemberNotFound`、`OrganizationOwnerCannotLeave`、`OrganizationMemberOwnsProjects`、`OrganizationHasProjects`、`OrganizationLimitReached`、`OrganizationInvitationInvalid`、`ProjectMemberMustBeOrgMember`（key 字符串见 Global Constraints）
- Consumes: 无

- [ ] **Step 1: 编写失败测试**

`packages/shared/test/schemas/organization.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { ErrorCode, MessageKey } from '../../src/errors/error-codes.js'
import {
  ORGANIZATION_INVITATION_TTL_MS,
  ORGANIZATION_MAX_OWNED_PER_USER,
  ORGANIZATION_NAME_MAX_LENGTH,
  createOrganizationSchema,
  organizationInvitationSchema,
  organizationSchema,
  transferOwnershipSchema,
  updateOrganizationSchema,
} from '../../src/schemas/organization.js'

describe('organization schema', () => {
  it('创建时裁剪名称，长度 1-50，描述最多 500 且可空', () => {
    expect(createOrganizationSchema.parse({ name: '  周末徒步  ' })).toEqual({ name: '周末徒步' })
    expect(createOrganizationSchema.parse({ name: 'x', description: null }).description).toBeNull()
    expect(createOrganizationSchema.safeParse({ name: '   ' }).success).toBe(false)
    expect(createOrganizationSchema.safeParse({ name: 'a'.repeat(51) }).success).toBe(false)
    expect(
      createOrganizationSchema.safeParse({ name: 'x', description: 'a'.repeat(501) }).success,
    ).toBe(false)
  })

  it('更新要求至少一个字段，转让要求非空 userId', () => {
    expect(updateOrganizationSchema.safeParse({}).success).toBe(false)
    expect(updateOrganizationSchema.parse({ description: null })).toEqual({ description: null })
    expect(transferOwnershipSchema.safeParse({ userId: '  ' }).success).toBe(false)
    expect(transferOwnershipSchema.parse({ userId: 'u2' })).toEqual({ userId: 'u2' })
  })

  it('DTO 约束与常量值固定', () => {
    expect(ORGANIZATION_NAME_MAX_LENGTH).toBe(50)
    expect(ORGANIZATION_MAX_OWNED_PER_USER).toBe(10)
    expect(ORGANIZATION_INVITATION_TTL_MS).toBe(604_800_000)
    expect(
      organizationSchema.safeParse({
        id: 'o1',
        name: '组',
        description: null,
        role: 'admin',
        createdAt: '2027-01-02T00:00:00.000Z',
        updatedAt: '2027-01-02T00:00:00.000Z',
      }).success,
    ).toBe(false)
    expect(
      organizationInvitationSchema.safeParse({
        id: 'i1',
        orgId: 'o1',
        token: 't',
        status: 'expired',
        expiresAt: '2027-01-09T00:00:00.000Z',
        createdAt: '2027-01-02T00:00:00.000Z',
        inviterId: null,
        inviterName: null,
      }).success,
    ).toBe(true)
  })

  it('错误码与 messageKey 已导出', () => {
    expect(ErrorCode.OrganizationHasProjects).toBe('ORGANIZATION_HAS_PROJECTS')
    expect(ErrorCode.ProjectMemberMustBeOrgMember).toBe('PROJECT_MEMBER_MUST_BE_ORG_MEMBER')
    expect(MessageKey.OrganizationInvitationInvalid).toBe('organization.error.invitation_invalid')
  })
})
```

- [ ] **Step 2: 运行测试验证失败**

Run: `pnpm --filter @repo/shared exec vitest run test/schemas/organization.test.ts`
Expected: FAIL，提示找不到 `../../src/schemas/organization.js`。

- [ ] **Step 3: 实现契约与常量**

创建 `packages/shared/src/schemas/organization.ts`（字段与常量严格按 Interfaces）；`updateOrganizationSchema` 用 `.refine((v) => Object.keys(v).length > 0)`；`createOrganizationSchema` 的 `description` 为 `z.string().max(500).nullable().optional()`。在 `index.ts` 补 `export * from './schemas/organization.js'`，并在 `error-codes.ts` / `message-keys.ts` 追加枚举项。

- [ ] **Step 4: 运行测试验证通过**

Run: `pnpm --filter @repo/shared test && pnpm --filter @repo/shared typecheck && pnpm --filter @repo/shared lint`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/shared
git commit -m "feat(shared): add organization contracts and error codes"
```

---

### Task 2: 数据库组织表与 project.org_id

**Files:**

- Create: `packages/db/src/schema/organization.ts`
- Create: `packages/db/test/organization.test.ts`
- Modify: `packages/db/src/schema/project.ts`、`packages/db/src/schema/index.ts`
- Create: `packages/db/drizzle/<generated>_organizations/`（由 `drizzle-kit generate --name organizations` 生成）

**Interfaces:**

- Produces：
  - `organization`：`id`(uuidv7 pk)、`name` notNull、`description`、`createdAt`、`updatedAt`；CHECK `organization_name_non_empty`
  - `organizationRoleEnum`（`organization_role`）
  - `organizationMember`：`orgId`(FK `organization.id` cascade)、`userId`(FK `user.id` cascade)、`role` 默认 `member`、`joinedAt`；PK `(orgId, userId)`、索引 `organization_member_user_id_idx`、部分唯一索引 `organization_member_one_owner_uidx`（`on(orgId).where(sql\`role = 'owner'\`)`）
  - `organizationInvitation`：`id`(uuidv7 pk)、`orgId`(FK cascade)、`inviterId`(FK `user.id` cascade, notNull)、`token`(unique notNull)、`expiresAt`、`acceptedAt`、`acceptedByUserId`(FK `user.id` set null)、`revokedAt`、`createdAt`；索引 `organization_invitation_org_id_created_at_idx`
  - `project.orgId`：列 `org_id`，可空，FK `organization.id` `onDelete: 'restrict'`，索引 `project_org_id_created_at_idx (org_id, created_at)`
- Consumes: Task 1 的 `ORGANIZATION_ROLES`

- [ ] **Step 1: 编写失败测试**

`packages/db/test/organization.test.ts`（沿用现有 `getTestDatabaseUrl()` / `createDatabase` 模式）：

```ts
// 关键断言（完整测试套件沿用 db/test 现有 beforeEach TRUNCATE 与 seed 写法）
it('组织创建者加入后 role=owner，部分唯一索引阻止第二个 owner', async () => {
  await seedUser('u1')
  await seedUser('u2')
  const [org] = await db.insert(organization).values({ name: '徒步群' }).returning()
  await db.insert(organizationMember).values({ orgId: org!.id, userId: 'u1', role: 'owner' })
  await expect(
    db.insert(organizationMember).values({ orgId: org!.id, userId: 'u2', role: 'owner' }),
  ).rejects.toMatchObject({ cause: { code: '23505' } })
})

it('project.org_id 存在项目时删除组织被 RESTRICT，删除组织级联成员与邀请', async () => {
  await seedUser('u1')
  const [org] = await db.insert(organization).values({ name: '组' }).returning()
  await db.insert(organizationMember).values({ orgId: org!.id, userId: 'u1', role: 'owner' })
  await db.insert(organizationInvitation).values({
    orgId: org!.id,
    inviterId: 'u1',
    token: 'tok-1',
    expiresAt: new Date(Date.now() + 60_000),
  })
  await db.insert(project).values({ id: 'p1', ownerId: 'u1', name: '组织项目', orgId: org!.id })
  await expect(db.delete(organization).where(eq(organization.id, org!.id))).rejects.toMatchObject({
    cause: { code: '23503' },
  })

  await db.delete(project).where(eq(project.id, 'p1'))
  await db.delete(organization).where(eq(organization.id, org!.id))
  expect(await db.select().from(organizationMember)).toHaveLength(0)
  expect(await db.select().from(organizationInvitation)).toHaveLength(0)
})

it('CHECK 拒绝空白组织名', async () => {
  await expect(db.insert(organization).values({ name: '   ' })).rejects.toMatchObject({
    cause: { code: '23514' },
  })
})
```

- [ ] **Step 2: 运行测试验证失败**

Run: `pnpm --filter @repo/db exec vitest run test/organization.test.ts`
Expected: FAIL，schema 尚不存在或表缺失。

- [ ] **Step 3: 实现 schema 并生成迁移**

按 Interfaces 新增 `organization.ts` 并在 `project.ts` 加 `orgId` 与索引（从 `drizzle-orm/pg-core` 引入 `pgEnum`、`primaryKey`、`uniqueIndex`，按需引入 `sql`）。在 `schema/index.ts` 导出。运行：

```bash
pnpm --filter @repo/db db:generate --name organizations
```

检查生成 SQL：建三表、部分唯一索引、`project.org_id` 外键 `ON DELETE restrict` 与索引；把该迁移文件夹纳入提交。确认 `pnpm --filter @repo/db db:migrate` 可在本地库执行。

- [ ] **Step 4: 运行测试验证通过**

Run: `pnpm --filter @repo/db test && pnpm --filter @repo/db typecheck && pnpm --filter @repo/db lint`
Expected: PASS（既有迁移/约束测试不回归）。

- [ ] **Step 5: Commit**

```bash
git add packages/db
git commit -m "feat(db): add organization tables and project org_id"
```

---

### Task 3: 组织 CRUD、成员治理与所有权转让（server）

**Files:**

- Create: `apps/server/src/modules/organizations/organization.repository.ts`
- Create: `apps/server/src/modules/organizations/organization-member.repository.ts`
- Create: `apps/server/src/modules/organizations/organization.service.ts`
- Create: `apps/server/src/modules/organizations/organization.controller.ts`
- Create: `apps/server/src/modules/organizations/organization.module.ts`
- Modify: `apps/server/src/app.module.ts`、`apps/server/src/common/exceptions/error-defaults.ts`、`apps/server/src/common/i18n/messages.ts`
- Test: `apps/server/test/modules/organizations/organization.service.test.ts`、`apps/server/test/integration/organizations.test.ts`

**Interfaces:**

- Produces（供 Task 4/5/7 使用）:
  - `OrganizationRepository`：`createWithOwner(input: { name: string; description: string | null }, ownerId: string, executor?): Promise<OrganizationRow>`；`listByUser(userId): Promise<OrganizationWithRoleRow[]>`；`findForUser(orgId, userId, executor?): Promise<OrganizationWithRoleRow | null>`；`countOwnedByUser(userId, executor?): Promise<number>`；`countProjects(orgId): Promise<number>`；`updateById(orgId, patch: { name?; description? }): Promise<OrganizationRow | null>`；`deleteById(orgId): Promise<boolean>`
  - `OrganizationMemberRepository`：`listByOrg(orgId): Promise<OrganizationMemberRow[]>`；`findRole(orgId, userId, executor?): Promise<OrganizationRole | null>`；`addMember(orgId, userId, executor?): Promise<{ joinedAt: Date } | null>`（`onConflictDoNothing`）；`removeMember(orgId, userId, executor?): Promise<boolean>`；`transferOwnership(orgId, fromUserId, toUserId, executor): Promise<void>`（先降级旧 owner 再提升新 owner）；`countOwnedProjects(orgId, userId, executor?): Promise<number>`；`removeMemberWithProjectCleanup(orgId, userId, executor): Promise<string[]>`（返回需失效缓存的用户 id，含被移除者与受影响项目其余成员；内部按 `project_id` 排序 `FOR UPDATE` 锁任务、清负责人、删 `project_member` 行）
  - `OrganizationService`：`create(userId, input: CreateOrganizationInput): Promise<OrganizationDto>`；`list(userId): Promise<OrganizationDto[]>`；`get(userId, orgId): Promise<OrganizationDto>`；`update(userId, orgId, input: UpdateOrganizationInput): Promise<OrganizationDto>`；`remove(userId, orgId): Promise<void>`；`listMembers(userId, orgId): Promise<OrganizationMemberDto[]>`；`removeMember(userId, orgId, targetUserId): Promise<void>`；`leave(userId, orgId): Promise<void>`；`transferOwnership(userId, orgId, input: TransferOwnershipInput): Promise<OrganizationDto>`；`assertMember(orgId, userId, executor?): Promise<OrganizationRole>`；`isMember(orgId, userId, executor?): Promise<boolean>`
  - 构造函数：`OrganizationService(repository, memberRepository, transactions, taskCache, dashboardCache, storage)`（Task 4 在末尾追加 `invitationRepository`）
- Consumes: Task 1 的 `CreateOrganizationInput`/`UpdateOrganizationInput`/`TransferOwnershipInput`/DTO/常量、Task 2 的表、既有 `DatabaseTransactionService`、`TaskCacheService`、`DashboardCacheService`、`StorageService`、`BusinessException`

- [ ] **Step 1: 编写失败单测**

`apps/server/test/modules/organizations/organization.service.test.ts`（mock 两个 repository + cache + storage，`transactions.run` mock 以 `txStub` 调用回调；沿用 `project.service.test.ts` 的 vi.hoisted 写法），至少覆盖：

```ts
it('创建组织：事务内写入组织并自动成为 owner；超过 10 个已拥有组织报 LIMIT_REACHED', async () => {
  countOwnedMock.mockResolvedValue(10)
  await expect(service.create('u1', { name: '组' })).rejects.toMatchObject({
    errorCode: ErrorCode.OrganizationLimitReached,
  })
  countOwnedMock.mockResolvedValue(0)
  createWithOwnerMock.mockResolvedValue({
    id: 'o1',
    name: '组',
    description: null,
    createdAt: now,
    updatedAt: now,
  })
  await expect(service.create('u1', { name: ' 组 ', description: null })).resolves.toMatchObject({
    id: 'o1',
    role: 'owner',
  })
  expect(createWithOwnerMock).toHaveBeenCalledWith({ name: '组', description: null }, 'u1', txStub)
})

it('非成员读取/修改一律 NOT_FOUND；成员非 owner 修改/删除 FORBIDDEN', async () => {
  findForUserMock.mockResolvedValue(null)
  await expect(service.get('u1', 'o1')).rejects.toMatchObject({
    errorCode: ErrorCode.OrganizationNotFound,
  })
  findForUserMock.mockResolvedValue({
    id: 'o1',
    role: 'member',
    name: '组',
    description: null,
    createdAt: now,
    updatedAt: now,
  })
  await expect(service.update('u1', 'o1', { name: '新名' })).rejects.toMatchObject({
    errorCode: ErrorCode.Forbidden,
  })
  await expect(service.remove('u1', 'o1')).rejects.toMatchObject({ errorCode: ErrorCode.Forbidden })
})

it('退出/移除：owner 不能退出、owner 不能被移除、拥有组织项目时被拒，否则清理并失效缓存', async () => {
  // owner leave → ORGANIZATION_OWNER_CANNOT_LEAVE
  // removeMember(self) → ORGANIZATION_OWNER_CANNOT_LEAVE（或不允许移除自己，按约束）
  // member leave 且 countOwnedProjects > 0 → ORGANIZATION_MEMBER_OWNS_PROJECTS
  // 正常移除：removeMemberWithProjectCleanup 返回受影响用户 → taskCache/dashboardCache.invalidateUsers 被调用
})

it('转让所有权：目标必须是组织成员；成功后旧 owner 变为 member；目标是自己幂等', async () => {
  // findRole 返回 null → OrganizationMemberNotFound
  // 正常转让调用 transferOwnership 于事务内，返回 dto.role === 'member'
})

it('解散组织：存在项目时 ORGANIZATION_HAS_PROJECTS，否则删除', async () => {
  // countProjects 1 → 409-like error; 0 → deleteById 调用
})
```

- [ ] **Step 2: 运行测试验证失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/organizations/organization.service.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现仓储、服务、控制器与装配**

按 Interfaces 实现；关键规则：

- `requireOwner`：`findForUser` 为 null → `BusinessException(ErrorCode.OrganizationNotFound, MessageKey.OrganizationNotFound)`；`role !== 'owner'` → `BusinessException(ErrorCode.Forbidden)`。
- `create`：`countOwnedByUser >= 10` 抛 `OrganizationLimitReached`；在事务内用 `createWithOwner` 创建组织与 owner 成员；`description` 为 `undefined` 存 `null`。
- `removeMember(targetUserId === userId)` 抛 `OrganizationOwnerCannotLeave`（owner 不能移除自己）；先查目标角色，非成员抛 `OrganizationMemberNotFound`；目标角色为 owner 抛 `OrganizationOwnerCannotLeave`；`countOwnedProjects > 0` 抛 `OrganizationMemberOwnsProjects`；事务内 `removeMemberWithProjectCleanup`，提交后调用 `taskCache.invalidateUsers` 与 `dashboardCache.invalidateUsers`（try/catch 记录 warn，与 `ProjectService.invalidateUserCaches` 一致）。
- `leave`：自身不是成员 → `OrganizationNotFound`；是 owner → `OrganizationOwnerCannotLeave`；拥有项目 → `OrganizationMemberOwnsProjects`；否则同移除清理自身并失效缓存。
- `transferOwnership`：`requireOwner`；`memberRepository.findRole(orgId, input.userId)` 为空抛 `OrganizationMemberNotFound`；与调用者相同则返回 `get`（幂等）；事务内 `transferOwnership`，返回 `{ ...org, role: 'member' }`。
- `remove`：`requireOwner`；`countProjects > 0` 抛 `OrganizationHasProjects`；删除后返回。
- `listMembers`：`assertMember` 后 `memberRepository.listByOrg`，`imageUrl` 用 `storage.toPublicUrl(image)`。
- Controller 路由：`@Controller('organizations')`、`@UseGuards(AuthGuard)`；`POST /`（限流 `organization-create` 10/60s）、`GET /`、`GET invitations/:token`（Task 4 实现，先不注册）、`POST invitations/:token/accept`（Task 4）、`GET :id`、`PATCH :id`、`DELETE :id`、`GET :id/members`、`DELETE :id/members/:userId`、`POST :id/leave`、`POST :id/transfer-ownership`（`@ZodBody(transferOwnershipSchema)`）。`@ZodBody`/`@ZodQuery` 装饰器沿用现有写法。
- `error-defaults.ts` 登记：Task 1 中全部新错误码的 HTTP 状态（`OrganizationOwnerCannotLeave`、`OrganizationMemberOwnsProjects`、`OrganizationHasProjects`、`OrganizationLimitReached` → 409；`OrganizationNotFound`、`OrganizationMemberNotFound`、`OrganizationInvitationInvalid` → 404；`ProjectMemberMustBeOrgMember` 不登记保持 400）与 `ERROR_CODE_MESSAGE_KEY`（除 `OrganizationNotFound` 外均登记；`OrganizationNotFound` 因 `ErrorCode.NotFound` 已存在，继续显式传 key）。
- `messages.ts` 中英文案：`organization.error.not_found` → 组织不存在 / Organization not found；`member_not_found` → 组织成员不存在；`owner_cannot_leave` → 组织所有者需先转让组织所有权或解散组织；`member_owns_projects` → 你在该组织内仍拥有项目，请先转让项目所有权；`has_projects` → 组织内仍有项目，无法解散；`limit_reached` → 最多只能拥有 10 个组织；`invitation_invalid` → 邀请链接无效或已过期；`project.error.member_must_be_org_member` → 该用户不是组织成员，无法加入项目。
- `OrganizationModule`：`imports: [DatabaseModule, CacheModule]`（`StorageModule` 为 `@Global` 无需重复引入），`controllers: [OrganizationController]`，`providers: [OrganizationRepository, OrganizationMemberRepository, OrganizationService]`，`exports: [OrganizationService]`；在 `AppModule` 的 `imports` 注册 `OrganizationModule`（放在 `ProjectModule` 之前）。

- [ ] **Step 4: 编写并运行集成测试**

新建 `apps/server/test/integration/organizations.test.ts`（`loadScopedTestDatabaseUrl('organizations')`，参考 `projects.test.ts` 的建库/迁移/重建模式，直接构造 repository/service，缓存使用现有 disabled stub）。覆盖：创建/列表/详情/更新/删除；拥有上限 10；第二个成员加入后读取 200 语义、更新/删除/移除他人被 `FORBIDDEN`；非成员访问抛 `ORGANIZATION_NOT_FOUND`；owner 不能退出；成员退出后组织成员行与（如有）项目成员行被清理；拥有组织项目的成员退出/被移除被 409 拦截；成员仅拥有个人项目时可退出；转让所有权后角色互换且旧 owner 不能再执行 owner 操作；有项目时解散被拒、清空后解散级联成员。

Run: `pnpm --filter @repo/server exec vitest run test/modules/organizations/organization.service.test.ts test/integration/organizations.test.ts && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add apps/server
git commit -m "feat(server): organization CRUD, members and ownership transfer"
```

---

### Task 4: 邀请链接生命周期（server）

**Files:**

- Create: `apps/server/src/modules/organizations/organization-invitation.repository.ts`
- Create: `apps/server/src/modules/organizations/organization-invitation.mapper.ts`
- Modify: `apps/server/src/modules/organizations/organization.service.ts`（构造函数末尾追加 `invitationRepository`）
- Modify: `apps/server/src/modules/organizations/organization.controller.ts`
- Modify: `apps/server/src/modules/organizations/organization.module.ts`（注册 `OrganizationInvitationRepository`）
- Test: `apps/server/test/modules/organizations/organization.service.test.ts`（追加 + 构造参数更新）、`apps/server/test/integration/organizations.test.ts`（追加 + 构造参数更新）

**Interfaces:**

- Consumes: Task 3 的 `OrganizationService`、`OrganizationRepository.findForUser`、`OrganizationMemberRepository.addMember/findRole`、`organization_invitation` 表、Task 1 的 `ORGANIZATION_INVITATION_TTL_MS`/`ORGANIZATION_INVITATION_TOKEN_BYTES`/邀请 DTO
- Produces:
  - `resolveInvitationStatus(row: OrganizationInvitationRow, now?: Date): OrganizationInvitationStatus`（`acceptedAt` → accepted；`revokedAt` → revoked；`expiresAt <= now` → expired；否则 pending）
  - `toOrganizationInvitationDto(row: OrganizationInvitationRow & { inviterName: string | null }, now?: Date): OrganizationInvitationDto`
  - `OrganizationInvitationRepository`：`create(input: { orgId; inviterId; token; expiresAt }, executor?): Promise<OrganizationInvitationRow>`；`findByToken(token, executor?): Promise<OrganizationInvitationWithMetaRow | null>`（join 组织名与邀请人 name，`leftJoin` 用户）；`findRowForUpdateByToken(token, executor): Promise<OrganizationInvitationRow | null>`（`FOR UPDATE`）；`findById(id): Promise<OrganizationInvitationRow | null>`；`listPendingByOrg(orgId, now): Promise<OrganizationInvitationWithMetaRow[]>`；`markAccepted(id, userId, now, executor): Promise<boolean>`（条件 `acceptedAt IS NULL AND revokedAt IS NULL AND expiresAt > now`）；`markRevoked(id, executor?): Promise<boolean>`（条件 `acceptedAt IS NULL AND revokedAt IS NULL`）
  - `OrganizationService` 构造函数末尾追加 `invitationRepository: OrganizationInvitationRepository`；新增：`createInvitation(userId, orgId): Promise<OrganizationInvitationDto>`；`listInvitations(userId, orgId): Promise<OrganizationInvitationDto[]>`；`revokeInvitation(userId, invitationId): Promise<void>`；`previewInvitation(token: string): Promise<OrganizationInvitationPreviewDto>`；`acceptInvitation(userId: string, token: string): Promise<OrganizationDto>`

- [ ] **Step 1: 编写失败测试**

在 `organization.service.test.ts` 追加单测（mock invitation repo）：

```ts
it('仅 owner 可创建/列出/撤销邀请；token 为 43 位 base64url，7 天后过期', async () => {
  // member → createInvitation/listInvitations 抛 FORBIDDEN
  // owner → createInvitation 返回 status=pending，token 匹配 /^[A-Za-z0-9_-]{43}$/，create 入参 expiresAt 与当前时间差在 7 天 ± 1 秒内
  // listInvitations 仅返回 pending 且按 createdAt desc
})

it('接受邀请：过期/撤销/被他人接受返回 INVITATION_INVALID；同用户重复接受幂等；已是成员不重复插入', async () => {
  // expiresAt 过去 → OrganizationInvitationInvalid
  // revokedAt 非空 → OrganizationInvitationInvalid
  // acceptedAt 非空且 acceptedByUserId !== userId → OrganizationInvitationInvalid
  // acceptedAt 非空且 acceptedByUserId === userId → 返回组织 DTO（role=member）
  // pending + 已是成员 → 仍标记 accepted 并返回现有角色
  // pending + 新用户 → addMember 调用一次，markAccepted 成功，返回 role=member
})

it('预览邀请返回组织名、邀请人、状态；不存在抛 INVITATION_INVALID', async () => {
  // findByToken 返回 expired → preview.status === 'expired'；null → error
})

it('撤销邀请：非 owner 或非本人组织邀请 FORBIDDEN/NOT_FOUND；已接受不可撤销', async () => {
  // findById null → INVITATION_INVALID; 组织 owner 校验沿用 requireOwner; markRevoked false → INVITATION_INVALID
})
```

- [ ] **Step 2: 运行测试验证失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/organizations/organization.service.test.ts`
Expected: FAIL，方法未实现。

- [ ] **Step 3: 实现邀请仓储、映射、服务与路由**

实现要点：

- `createInvitation`：`requireOwner(orgId, userId)`；`token = randomBytes(ORGANIZATION_INVITATION_TOKEN_BYTES).toString('base64url')`；`expiresAt = new Date(Date.now() + ORGANIZATION_INVITATION_TTL_MS)`；落库后返回 `{ id, orgId, token, status: 'pending', expiresAt, createdAt, inviterId: userId, inviterName: null }`（inviterName 可留空，不参与 UI 必需展示；或从 `findForUser` 的调用者信息补，保持可选 null）。
- `listInvitations`：`requireOwner`；`listPendingByOrg(orgId, new Date())`；映射为 `OrganizationInvitationDto`（含 token，供 owner 再次复制），`status` 一律 `pending`。
- `revokeInvitation`：`findById` 空或找不到所属组织 → `OrganizationInvitationInvalid`；对 `invitation.orgId` 调 `requireOwner`；`markRevoked` 返回 false → `OrganizationInvitationInvalid`。
- `previewInvitation`：`findByToken` 为空 → `OrganizationInvitationInvalid`；返回 `{ organizationId: row.orgId, organizationName, inviterName, status: resolveInvitationStatus(row), expiresAt }`。
- `acceptInvitation`：事务内 `findRowForUpdateByToken`；空 → `OrganizationInvitationInvalid`；计算状态：
  - `accepted && acceptedByUserId === userId` → 用 `findForUser` 返回组织 DTO（若已退出组织则按 `OrganizationInvitationInvalid` 处理）；
  - 非 `pending` → `OrganizationInvitationInvalid`；
  - 已是成员（`findRole` 非空）→ `markAccepted(id, userId, now, tx)` 并返回 `{ ...org, role }`；
  - 非成员 → `addMember(orgId, userId, tx)`（返回 null 说明并发已加入，同样视为成功）→ `markAccepted(...)` → 返回 `{ ...org, role: 'member' }`。
  - 数据库唯一约束/并发：两个不同用户并发时，事务 `FOR UPDATE` + `markAccepted` 条件更新保证只有一个成功，后到者拿到 `markAccepted=false` → 抛 `OrganizationInvitationInvalid` 并回滚；若后到者在锁等待后读到已接受状态也按上面分支拒绝。
- Controller 追加（放在 `:id` 相关路由之前，避免被 `:id` 通配吞掉）：`GET invitations/:token`（返回 preview）、`POST invitations/:token/accept`（限流 `organization-invitation-accept` 20/60s）、`POST :id/invitations`（限流 `organization-invitation-create` 20/60s）、`GET :id/invitations`、`DELETE invitations/:id`。
- `OrganizationModule` 注册 `OrganizationInvitationRepository`。

- [ ] **Step 4: 编写并运行集成测试**

在 `organizations.test.ts` 追加：owner 创建邀请 → 新用户 preview 为 pending → 接受后成为成员、邀请状态变 accepted、组织成员列表新增；同一用户再次接受幂等；第二个新用户用同一 token 被拒；撤销后接受被拒；手工把 `expiresAt` 改为过去后接受被拒；并发下用 `Promise.allSettled([acceptInvitation('u2', token), acceptInvitation('u3', token)])` 断言仅一个成功、组织成员只新增对应一人；非 owner 成员创建邀请抛 `FORBIDDEN`；非成员调用任何邀请/组织端点抛 `ORGANIZATION_NOT_FOUND`；`listInvitations` 不返回已撤销/已过期/已接受记录。

Run: `pnpm --filter @repo/server exec vitest run test/modules/organizations/organization.service.test.ts test/integration/organizations.test.ts && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add apps/server
git commit -m "feat(server): organization invitation links"
```

---

### Task 5: 组织门禁贯穿项目/任务/仪表盘 + 项目归属与所有权转让（shared + server）

**Files:**

- Modify: `packages/shared/src/schemas/project.ts`、`packages/shared/test/schemas/project.test.ts`
- Create: `apps/server/src/modules/projects/project-visibility.ts`
- Modify: `apps/server/src/modules/projects/project.repository.ts`、`project-member.repository.ts`、`project.service.ts`、`project.controller.ts`、`project.module.ts`
- Modify: `apps/server/src/modules/tasks/task-visibility.ts`、`apps/server/src/modules/dashboard/dashboard.repository.ts`
- Create: `apps/server/test/helpers/organization-stub.ts`
- Create: `apps/server/test/integration/organization-gate.test.ts`
- Modify: `apps/server/test/modules/projects/project.service.test.ts`、`apps/web/test/features/projects/project-form.test.ts`
- Modify（构造点与夹具）：`apps/server/test/integration/{projects,tasks,task-attachments,task-cache,notifications,notification-outbox}.test.ts`

**Interfaces:**

- Produces:
  - `@repo/shared`：`PERSONAL_ORGANIZATION_FILTER = 'personal'`；`projectSchema` 增加 `orgId: string | null`；`createProjectSchema` 增加 `orgId: z.string().min(1).nullable().default(null)`；`projectListQuerySchema` 增加 `orgId: z.string().min(1).optional()`
  - `project-visibility.ts`：`projectOrganizationGate(db: Database, userId: string): SQL` —— `project.org_id IS NULL OR EXISTS (SELECT 1 FROM organization_member om WHERE om.org_id = project.org_id AND om.user_id = userId)`
  - `ProjectRepository`：`create...` 入参增加 `orgId: string | null`；`PROJECT_SELECTION` 增加 `orgId`；`listVisibleToUser(userId, query)` 过滤组织门禁 + `orgId`（`personal` → `IS NULL`；具体 id → 等值）；`findVisibleById(id, userId)` 加组织门禁；`findRole` 删除，新方法 `findAccessibleRole(projectId, userId, executor?): Promise<{ role: ProjectRole; orgId: string | null } | null>`（单条 SQL 同时校验 `project_member` 与组织门禁）；新增 `updateOwnerId(projectId, ownerId, executor): Promise<ProjectRow | null>`
  - `ProjectMemberRepository`：新增 `findMemberRole(projectId, userId, executor?): Promise<ProjectRole | null>`、`transferOwnership(projectId, fromUserId, toUserId, executor): Promise<void>`
  - `ProjectService`：构造函数末尾新增参数 `private readonly organizations: OrganizationService`；`list`：`query.orgId` 非空且不是 `PERSONAL_ORGANIZATION_FILTER` 时先 `organizations.assertMember(query.orgId, userId)`；`create`：`input.orgId` 非空时在事务内 `organizations.assertMember(input.orgId, userId, tx)`；`assertMember/isMember` 改用 `findAccessibleRole`（非组织成员视为无项目访问权）；`addMember`：组织项目校验目标 `organizations.isMember(project.orgId, target.id)`，否则抛 `BusinessException(ErrorCode.ProjectMemberMustBeOrgMember, MessageKey.ProjectMemberMustBeOrgMember)`；新增 `transferOwnership(userId, projectId, input): Promise<ProjectDto>`
  - `ProjectController`：新增 `POST :id/transfer-ownership`（`@ZodBody(transferOwnershipSchema)` → `TransferOwnershipInput`，返回 `ProjectDto`）
  - `task-visibility.ts`：`visibleTaskCondition` 的项目子查询 join `project` 并附加 `projectOrganizationGate(db, userId)`（个人任务分支 `isNull(task.projectId) AND task.userId = userId` 不变）
  - `DashboardRepository.getProjectCounts`、`getTopProjectsByOpenTasks`：在 `where` 加入 `projectOrganizationGate(this.db, userId)`
- Consumes: Task 1 的 `transferOwnershipSchema`/`TransferOwnershipInput`、Task 3 的 `OrganizationService`、Task 4 的 `OrganizationModule` 导出

- [ ] **Step 1: 编写失败测试**

`packages/shared/test/schemas/project.test.ts` 追加：`createProjectSchema.parse({ name: 'x' }).orgId === null`（同步更新既有 `createProjectSchema.parse` 的 `.toEqual` 期望补 `orgId: null`）；`orgId: 'o1'` 保留；`orgId: ''` 拒绝；`projectListQuerySchema.parse({ orgId: 'personal' })` 与 `{ orgId: 'o1' }` 通过；`projectSchema` 要求 `orgId`。

`apps/server/test/modules/projects/project.service.test.ts` 追加（mock `organizations = { assertMember, isMember }`）：

```ts
it('组织项目创建必须先是组织成员；个人项目不触碰组织服务', async () => {
  assertMemberMock.mockRejectedValue(
    new BusinessException(ErrorCode.OrganizationNotFound, MessageKey.OrganizationNotFound),
  )
  await expect(
    service.create('u1', { name: 'x', description: null, status: 'active', orgId: 'o1' }),
  ).rejects.toMatchObject({ errorCode: ErrorCode.OrganizationNotFound })
  assertMemberMock.mockResolvedValue('member')
  // 成功时 createWithOwner 入参含 orgId: 'o1'，DTO.orgId === 'o1'
  // orgId: null 时 assertMember 未被调用
})

it('组织项目添加成员要求目标为组织成员', async () => {
  // findVisibleById 返回 orgId: 'o1', role: 'owner'; findUserByEmail 返回目标; isMember='false' → ProjectMemberMustBeOrgMember，addMember 未被调用
})

it('项目所有权转让：非 owner FORBIDDEN，目标非项目成员 NOT_FOUND，本人幂等，成功交换角色', async () => {
  // requireOwner 角色 member → Forbidden
  // findMemberRole null → ProjectMemberNotFound
  // 目标本人 → 不调用 updateOwnerId
  // 正常 → 事务内 updateOwnerId + transferOwnership，返回 ownerId=目标, role='member'
})
```

`apps/server/test/integration/organization-gate.test.ts`（scope `'org_gate'`）核心断言：

```ts
it('非项目成员的组织成员看不到项目与任务；项目成员可见；被移出组织但残留 project_member 行仍不可见', async () => {
  // seed org(o1) + members u1(owner), u2(member), u3(非成员)
  // u1 创建组织项目 p1 并加入 u2 为项目成员（project_member 手工插入或经 service），插入任务 t1
  // u2：projects.list 含 p1；project.get 成功；tasks.list 含 t1；dashboard 汇总含 t1
  // u3：project.get → ProjectNotFound；projects.list 为空；tasks.list 为空；dashboard 总数为 0；即使手工给 u3 插入 project_member(p1) 行，以上仍全部不可见
  // 组织成员 u4（非项目成员）：同样看不到 p1 / t1
})

it('组织成员退出/被移除后，其 project_member 行被清、任务负责人置空；项目仍被其余成员可见', async () => {
  // 加入 u2→p1，t1.assigneeId=u2；removeMember/leave 后 project_member 无 u2、task.assigneeId=null、u2 看不到任务
})

it('project list 过滤：orgId=personal 只返回个人项目，orgId=<组织> 需组织成员，未传返回全部可见', async () => {
  // u1 有个人项目 p0 与组织项目 p1；list({orgId:'personal'}) → 仅 p0；list({orgId:'o1'}) → 仅 p1；非成员 list({orgId:'o1'}) → OrganizationNotFound
})

it('转让项目所有权后新 owner 可管理项目、旧 owner 成为普通成员', async () => {
  // u1 owner → transfer 给 u2 → u2 可 addMember / 删除项目；u1 调用 update 抛 Forbidden（role member）
})
```

- [ ] **Step 2: 运行测试验证失败**

Run: `pnpm --filter @repo/shared exec vitest run test/schemas/project.test.ts` 与 `pnpm --filter @repo/server exec vitest run test/modules/projects/project.service.test.ts test/integration/organization-gate.test.ts`
Expected: FAIL（缺少 orgId 字段/方法/门禁）。

- [ ] **Step 3: 实现门禁、项目归属与转让**

按 Interfaces 实现。要点：

- `projectOrganizationGate` 统一用 `exists(db.select({ one: sql\`1\` }).from(schema.organizationMember).where(and(eq(schema.organizationMember.orgId, schema.project.orgId), eq(schema.organizationMember.userId, userId))))`与`or(isNull(schema.project.orgId), ...)` 组合；`task-visibility.ts`的`inArray`子查询`.from(schema.projectMember).innerJoin(schema.project, eq(schema.project.id, schema.projectMember.projectId)).where(and(eq(schema.projectMember.userId, userId), projectOrganizationGate(db, userId)))`。
- `ProjectService.create` 的 `orgId` 校验放在 `createInTx` 内（幂等重放不重复校验也可接受，按现有 idempotency 执行路径）；`toProjectDto` 增加 `orgId: row.orgId`；`CreateProjectRecord` 增加 `orgId`。
- `ProjectService.addMember`、`requireOwner`、`assertMember`、`isMember` 使用更新后的仓储方法；`removeMember` 逻辑不变（仍按单项目清理任务负责人与成员行）。
- `transferOwnership`：`requireOwner` 拿到项目；目标等于 `project.ownerId` 直接 `toProjectDto(project)`；否则事务内 `findMemberRole` 非空、`updateOwnerId`、`transferOwnership(projectId, project.ownerId, input.userId, tx)`，返回 `toProjectDto({ ...updatedRow, role: 'member' })`。
- `ProjectModule` 引入 `OrganizationModule`；`OrganizationService` 需在 `exports` 中（Task 3 已做）。`organization-gate.test.ts` 中构造真实的 `OrganizationService`（含 Task 4 的 `invitationRepository` 参数）与真实 `ProjectService`。
- `test/helpers/organization-stub.ts`：

```ts
export function createOrganizationServiceStub(
  overrides: Partial<Pick<OrganizationService, 'assertMember' | 'isMember'>> = {},
) {
  return {
    assertMember: async () => 'member' as const,
    isMember: async () => true,
    ...overrides,
  } as unknown as OrganizationService
}
```

- 更新全部 `new ProjectService(...)` 调用点（7 个文件，`projects.test.ts` 等既有集成测试传 stub；`project.service.test.ts` 传带 mock 的对象并同步 `findRoleMock` → `findAccessibleRoleMock`、mock 返回值 `{ role, orgId }`，`ProjectWithRoleRow` 夹具补 `orgId: null`）；更新 `project-form.test.ts` 的 `ProjectDto` 夹具补 `orgId: null`。
- 现有集成测试 `project_member` 相关用例因 `task-visibility`/`projects` 门禁只对 `org_id IS NULL` 生效，应无需改断言（如 `listVisibleToUser` 夹具需补 `orgId: null` 按编译错误修正）。

- [ ] **Step 4: 运行测试验证通过**

Run:
`pnpm --filter @repo/shared test && pnpm --filter @repo/server exec vitest run test/modules/projects/project.service.test.ts test/integration/organization-gate.test.ts test/integration/projects.test.ts test/integration/tasks.test.ts && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/server apps/web/test/features/projects/project-form.test.ts
git commit -m "feat: gate organization projects and tasks by organization membership"
```

---

### Task 6: 创建者引用可空化（组织内容不随成员注销丢失）

**Files:**

- Modify: `packages/shared/src/schemas/{task,comment,activity,task-attachment}.ts` 与对应 shared 测试
- Modify: `packages/db/src/schema/{task,comment,activity,task-attachment}.ts`
- Create: `packages/db/drizzle/<generated>_durable_creator_refs/`（`--name durable_creator_refs`）
- Modify: `packages/db/test/{collaboration,task}.test.ts`
- Modify: `apps/server/src/modules/comments/comment.repository.ts`、`comment.service.ts`
- Modify: `apps/server/src/modules/activities/activity.repository.ts`、`activity.mapper.ts`
- Modify: `apps/server/src/modules/tasks/task.repository.ts`（如需类型）、`task.service.ts`、`task-attachment.service.ts`、`task-attachment.repository.ts`
- Modify: `apps/web/src/features/comments/components/task-comments.tsx`、`apps/web/src/features/activities/components/activity-list.tsx`
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`en-US.json`（新增 `common.deletedUser`）
- Test: `apps/server/test/modules/{tasks,comments,activities}/*` 相关单测按类型/行为变化更新；`apps/web/test/features/comments/task-comments-deleted-author.test.tsx`、`apps/web/test/features/activities/activity-list-deleted-actor.test.tsx`

**Interfaces:**

- Produces（数据库与契约）:
  - `task.userId: string | null`、FK `ON DELETE SET NULL`；CHECK `task_personal_requires_creator`（`project_id IS NOT NULL OR user_id IS NOT NULL`）
  - `comment.authorId: string | null`、FK `ON DELETE SET NULL`
  - `activity.actorId: string | null`、FK `ON DELETE SET NULL`
  - `task_attachment.uploaderId: string | null`、FK `ON DELETE SET NULL`
  - 对应共享 Schema：`TaskDto.userId`、`CommentDto.authorId/authorName`、`ActivityDto.actorId/actorName`、`TaskAttachmentDto.uploaderId` 均为 nullable
  - `CommentWithAuthorRow.authorName/authorImage: string | null`；`ActivityWithActorRow.actorName: string | null`；仓储查询由 `innerJoin(user)` 改为 `leftJoin(user, ...)`
  - `TaskService.invalidateTaskCaches(userIds: Array<string | null>, projectIds?)` 内部过滤 null；`CommentService.create` 收件人集合仅加入非 null 的 `task.userId`/`task.assigneeId`
- Consumes: Task 2 的组织表迁移、现有任务/评论/活动/附件模块

- [ ] **Step 1: 编写失败测试**

`packages/db/test/collaboration.test.ts` 修改/追加（原「删除用户级联删除其评论/活动」改为保留并置空）：

```ts
it('删除评论作者只将其评论 authorId 置空，评论保留', async () => {
  await seedUser('u1')
  await seedUser('u2')
  await db.insert(task).values({ id: 't1', userId: 'u1', title: '任务' })
  await db.insert(comment).values({ id: 'c1', taskId: 't1', authorId: 'u2', content: '你好' })
  await db.delete(user).where(eq(user.id, 'u2'))
  const [row] = await db.select().from(comment).where(eq(comment.id, 'c1'))
  expect(row?.authorId).toBeNull()
  expect(row?.content).toBe('你好')
})
```

同类追加：删除活动操作者 → `actorId` 为 null、活动保留；删除附件上传者 → `uploaderId` 为 null、附件行保留；删除任务创建者（非个人任务）→ `userId` 为 null、任务保留；插入 `{ projectId: null, userId: null }` 个人任务被 CHECK 23514 拒绝。

`packages/shared/test/schemas/{task,comment,activity,task-attachment}.test.ts` 追加 nullable 断言（用 `safeParse` 验证 `authorId: null`/`actorName: null`/`userId: null`/`uploaderId: null` 通过）。

`apps/server/test/modules/comments/comment.service.test.ts` 追加：`task.userId` 为 null 时创建评论不向 `null` 发通知 outbox，且仍通知 `assigneeId`（若存在）；附件/任务服务测试补：`uploaderId: null` 时仅 `task.userId`（非 null）或项目 owner 可删。前端新增渲染测试：mock 评论查询返回 `authorId: null, authorName: null` 的评论，断言页面显示 `common.deletedUser` 文案且不抛错；活动列表同理 mock `actorId: null, actorName: null` 断言显示「已注销用户」。

- [ ] **Step 2: 运行测试验证失败**

Run: `pnpm --filter @repo/shared exec vitest run test/schemas/comment.test.ts test/schemas/activity.test.ts && pnpm --filter @repo/db exec vitest run test/collaboration.test.ts`
Expected: FAIL（nullable 断言失败/级联删除仍发生）。

- [ ] **Step 3: 实现数据库、服务端与前端适配**

- 修改四个 DB schema（`text('user_id')` 等去 `.notNull()`，`onDelete: 'set null'`；task 表追加 check `sql\`${table.projectId} IS NOT NULL OR ${table.userId} IS NOT NULL\``），运行 `pnpm --filter @repo/db db:generate --name durable_creator_refs`，检查 SQL（`ALTER COLUMN DROP NOT NULL`、外键改为 `SET NULL`、新增 CHECK）。
- 同步共享 Schema nullable；服务端 DTO mapper 类型同步；仓储 `innerJoin` → `leftJoin`（`comment.repository.ts` 的 `findWithAuthorById`/`listByTask`、`activity.repository.ts` 的 `list`）；`CommentWithAuthorRow`/`ActivityWithActorRow` 类型调整。
- `task.service.ts`：`invalidateTaskCaches` 参数改 `Array<string | null>` 并在函数内过滤 null（调用方无需更改）；通知 outbox 收件人（任务分配等）确认不会放入 null `userId`，若有 `new Set([task.userId, ...])` 先过滤 null。
- `comment.service.ts`：`recipients` 构造改为先判空加入 `task.userId` 与 `task.assigneeId`。
- `task-attachment.service.ts`：`toTaskAttachmentDto` 的 `uploaderId` 类型适配 nullable；`assertCanDelete` 保持原逻辑（`row.uploaderId === userId` 对 null 安全，`task.userId === userId` 对 null 安全）。
- 前端：`task-comments.tsx` 用 `const authorName = comment.authorName ?? t('common.deletedUser')` 渲染头像与名称；`activity-list.tsx` 用 `const actorName = activity.actorName ?? t('common.deletedUser')`；两份语言包新增 `common.deletedUser`（zh：已注销用户 / en：Deleted user）。
- 更新受影响的单测夹具（`comment.service.test.ts`、`task.service.test.ts`、`task-attachment.service.test.ts` 等若因 mock 行缺字段/类型报错，按 nullable 补齐）。修完用 `pnpm --filter @repo/server typecheck` 找出所有编译点。

- [ ] **Step 4: 运行测试验证通过**

Run:
`pnpm --filter @repo/shared test && pnpm --filter @repo/db exec vitest run test/collaboration.test.ts test/task.test.ts && pnpm --filter @repo/server exec vitest run test/modules/comments test/modules/tasks test/modules/activities && pnpm --filter @repo/web exec vitest run test/features/comments/task-comments-deleted-author.test.tsx test/features/activities/activity-list-deleted-actor.test.tsx && pnpm --filter @repo/server typecheck && pnpm --filter @repo/web typecheck`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/shared packages/db apps/server apps/web
git commit -m "feat: preserve organization content when creator accounts are deleted"
```

---

### Task 7: 用户注销的组织感知与个人数据事务清理（server）

**Files:**

- Modify: `apps/server/src/modules/me/me.repository.ts`、`me.service.ts`
- Modify: `apps/server/src/modules/me/me.module.ts`（如需引入 `DatabaseModule` 已在）
- Test: `apps/server/test/modules/me/me.service.test.ts`、`apps/server/test/integration/me.test.ts`

**Interfaces:**

- Produces（`MeRepository`）:
  - `isOrganizationOwner(userId: string): Promise<boolean>`（`organization_member` 存在 `role='owner'` 行）
  - `ownsOrganizationProject(userId: string): Promise<boolean>`（`project` 存在 `org_id IS NOT NULL AND owner_id=userId`）
  - `deletePersonalTasks(userId: string, executor?: DbExecutor): Promise<void>`（`DELETE FROM task WHERE project_id IS NULL AND user_id = userId`）
  - `deleteById(userId: string, executor?: DbExecutor): Promise<boolean>`（新增可选 executor）
- `MeService` 构造函数末尾追加 `private readonly transactions: DatabaseTransactionService`；`deleteAccount` 新流程见下
- Consumes: Task 3/4 错误码、`DatabaseTransactionService`（`DatabaseModule` 已导出）

- [ ] **Step 1: 编写失败测试**

`apps/server/test/modules/me/me.service.test.ts` 追加（mock repository 新增方法与 transactions）：

```ts
it('组织所有者注销被拒；拥有组织项目的成员注销被拒', async () => {
  isOrganizationOwnerMock.mockResolvedValue(true)
  await expect(
    service.deleteAccount('u1', { confirmEmail: 'u1@example.com' }),
  ).rejects.toMatchObject({ errorCode: ErrorCode.OrganizationOwnerCannotLeave })
  expect(deleteByIdMock).not.toHaveBeenCalled()

  isOrganizationOwnerMock.mockResolvedValue(false)
  ownsOrganizationProjectMock.mockResolvedValue(true)
  await expect(
    service.deleteAccount('u1', { confirmEmail: 'u1@example.com' }),
  ).rejects.toMatchObject({ errorCode: ErrorCode.OrganizationMemberOwnsProjects })
})

it('普通成员注销在同一事务内先删个人任务再删用户', async () => {
  // 断言 transactions.run 被调用；回调中调用顺序 deletePersonalTasks → deleteById(userId, tx)
  // 成功后缓存失效与头像清理仍执行
})
```

`apps/server/test/integration/me.test.ts` 追加：普通组织成员（在组织项目里创建过任务/评论/附件/活动）注销成功后：个人任务与个人项目消失；组织项目、其创建的组织任务/评论/活动/附件行仍在且对应创建者字段为 null；`organization_member`、`project_member` 不再含该用户；组织 owner 注销抛 `ORGANIZATION_OWNER_CANNOT_LEAVE`；组织项目 owner 注销抛 `ORGANIZATION_MEMBER_OWNS_PROJECTS`；转让项目所有权给他人后再注销成功；注销前需清除其组织 owner 身份（转让组织所有权或解散组织）。

- [ ] **Step 2: 运行测试验证失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/me/me.service.test.ts test/integration/me.test.ts`
Expected: FAIL（未校验组织、未事务化删除个人任务）。

- [ ] **Step 3: 实现注销新流程**

`MeService.deleteAccount` 顺序：

1. 读取用户、校验确认邮箱（现有逻辑）；
2. `if (await repository.isOrganizationOwner(userId)) throw new BusinessException(ErrorCode.OrganizationOwnerCannotLeave)`；
3. `if (await repository.ownsOrganizationProject(userId)) throw new BusinessException(ErrorCode.OrganizationMemberOwnsProjects)`；
4. `coMemberIds = await repository.listCoMemberIds(userId)`；
5. `deleted = await transactions.run(async (tx) => { await repository.deletePersonalTasks(userId, tx); return repository.deleteById(userId, tx) })`；
6. 失败抛 Unauthorized；成功后删除头像对象、失效 `coMemberIds` 任务缓存（现有逻辑保留）。
   `MeModule` 已 import `DatabaseModule`（提供 `DatabaseTransactionService`），无需改 imports；仅更新 `MeService` 构造签名及全部构造点（`test/modules/me/me.service.test.ts`、`test/integration/me.test.ts`）。

- [ ] **Step 4: 运行测试验证通过**

Run: `pnpm --filter @repo/server exec vitest run test/modules/me/me.service.test.ts test/integration/me.test.ts && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add apps/server
git commit -m "feat(server): organization-aware account deletion"
```

---

### Task 8: Web 组织 API/Hooks、团体页面与邀请落地页

**Files:**

- Create: `apps/web/src/features/organizations/organization-api.ts`
- Create: `apps/web/src/features/organizations/organization-hooks.ts`
- Create: `apps/web/src/features/organizations/organization-form.ts`
- Create: `apps/web/src/features/organizations/components/organization-form-dialog.tsx`
- Create: `apps/web/src/features/organizations/components/organization-members-panel.tsx`
- Create: `apps/web/src/features/organizations/components/organization-invitations-panel.tsx`
- Create: `apps/web/src/routes/_auth/organizations/index.tsx`
- Create: `apps/web/src/routes/_auth/organizations/$orgId.tsx`
- Create: `apps/web/src/routes/_auth/invite.$token.tsx`
- Modify: `apps/web/src/components/layout/app-header.tsx`
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`en-US.json`
- Test: `apps/web/test/features/organizations/organization-form.test.ts`、`organization-api.test.ts`、`organization-invitations-panel.test.tsx`

**Interfaces:**

- Produces:
  - API 函数（均经 `@/lib/api-client` 的 `request`）：`listOrganizations()`、`getOrganization(id)`、`createOrganization(input)`、`updateOrganization(id, input)`、`removeOrganization(id)`、`listOrganizationMembers(id)`、`removeOrganizationMember(id, userId)`、`leaveOrganization(id)`、`transferOrganizationOwnership(id, input)`、`createOrganizationInvitation(id)`、`listOrganizationInvitations(id)`、`revokeOrganizationInvitation(invitationId)`、`previewOrganizationInvitation(token)`、`acceptOrganizationInvitation(token)`
  - `organizationKeys = { all: ['organizations'], lists, detail(id), members(id), invitations(id), preview(token) }`
  - hooks：`useOrganizations()`、`useOrganization(id)`、`useOrganizationMembers(id)`、`useOrganizationInvitations(id)`（owner 才 `enabled`）、`useOrganizationInvitationPreview(token)`；mutation：`useCreateOrganization`、`useUpdateOrganization`、`useDeleteOrganization`、`useRemoveOrganizationMember`、`useLeaveOrganization`、`useTransferOrganizationOwnership`、`useCreateOrganizationInvitation`、`useRevokeOrganizationInvitation`、`useAcceptOrganizationInvitation`
  - `organization-form.ts`：`organizationFormSchema`（name trim 1..50、description ≤500，错误 message 用 i18n key `organizations.validation.nameRequired` 等）、`OrganizationFormValues`、`emptyOrganizationFormValues`、`toCreateOrganizationInput(values)`、`toUpdateOrganizationInput(values)`；`buildInvitationLink(origin: string, token: string): string`（返回 `${origin}/invite/${token}`）
- Consumes: Task 1 的 shared 类型/常量、既有 `@/lib/api-client`、`@/lib/utils` 的 `toastSuccess/toastError`、`@/components/confirm-dialog`、`@/components/ui/*`、`@/components/user-avatar`

- [ ] **Step 1: 编写失败测试**

`organization-form.test.ts`：

```ts
it('表单裁剪名称、空描述转 null、超长拒绝', () => {
  expect(organizationFormSchema.safeParse({ name: '   ', description: '' }).success).toBe(false)
  expect(organizationFormSchema.safeParse({ name: 'a'.repeat(51), description: '' }).success).toBe(
    false,
  )
  expect(toCreateOrganizationInput({ name: '  徒步群 ', description: '  ' })).toEqual({
    name: '徒步群',
    description: null,
  })
  expect(toUpdateOrganizationInput({ name: '新名', description: '说明' })).toEqual({
    name: '新名',
    description: '说明',
  })
})
it('邀请链接拼接', () => {
  expect(buildInvitationLink('https://app.example.com', 'abc_DEF-123')).toBe(
    'https://app.example.com/invite/abc_DEF-123',
  )
})
```

`organization-api.test.ts`（mock `@/lib/api-client` 的 `request`）：断言各函数方法、路径与 body（如 `revokeOrganizationInvitation('i1')` → `DELETE organizations/invitations/i1`；`acceptOrganizationInvitation('tok')` → `POST organizations/invitations/tok/accept`；`leaveOrganization('o1')` → `POST organizations/o1/leave`；`transferOrganizationOwnership` → `POST organizations/o1/transfer-ownership`）。

`organization-invitations-panel.test.tsx`：owner 渲染「生成邀请链接」按钮；生成后显示完整链接与复制按钮；pending 列表每条有撤销按钮并调用撤销；非 owner 不渲染面板（或页面层不渲染）。

- [ ] **Step 2: 运行测试验证失败**

Run: `pnpm --filter @repo/web exec vitest run test/features/organizations`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 API、hooks、表单、组件与路由**

- `organization-api.ts`：按 Interfaces 实现，使用 `encodeURIComponent` 处理 id/token；`POST` 创建邀请不需要 body。
- `organization-hooks.ts`：按 Interfaces 实现；失效策略：
  - `useCreateOrganization`/`useUpdateOrganization`/`useDeleteOrganization`：失效 `organizationKeys.lists()`、`detail(id)`；
  - `useRemoveOrganizationMember`/`useLeaveOrganization`：失效 `lists/detail/members`，并失效 `projectKeys.lists()`、`taskKeys.lists()`、`dashboardKeys.all`（与 `project-hooks.ts` 的既有 key 导入方式一致，避免循环依赖：organizations feature 引用 projects/tasks/dashboard 的 key 即可）；
  - `useTransferOrganizationOwnership`：失效 `lists/detail/members`；
  - `useCreateOrganizationInvitation`/`useRevokeOrganizationInvitation`：失效 `invitations(id)`；
  - `useAcceptOrganizationInvitation`：失效 `organizationKeys.lists()` 及项目/任务/仪表盘列表缓存。
- `organization-form.ts`：实现校验与转换，`toCreateOrganizationInput` 输出符合 Task 1 schema。
- 组件：
  - `organization-form-dialog.tsx`：复用 `ProjectFormDialog` 的弹窗/表单骨架（react-hook-form + zodResolver + `pendingKeyRef` 不需要幂等键，直接 mutate），字段：名称（Input）、简介（Textarea，可空），创建/编辑共用；成功后 `toastSuccess('organizations.toast.saved')` 并关闭。
  - `organization-members-panel.tsx`：展示成员列表（`UserAvatar` + name + email + 角色徽章 + joinedAt 格式化）；当前用户是 owner 时：对非 owner 成员提供「移除」按钮（`ConfirmDialog` → `useRemoveOrganizationMember`）与「转让所有权」按钮（`ConfirmDialog` → `useTransferOrganizationOwnership`）；当前用户是 member 时显示「退出团体」按钮（`ConfirmDialog` → `useLeaveOrganization`），owner 不渲染退出按钮；错误通过 `toastError(error)` 展示后端文案。
  - `organization-invitations-panel.tsx`：仅 owner 渲染；顶部「生成邀请链接」按钮调用 `useCreateOrganizationInvitation`，成功后展示 `buildInvitationLink(window.location.origin, invitation.token)` 与复制按钮（`navigator.clipboard.writeText`，成功后 toast）；下方列出 `useOrganizationInvitations` 的待接受邀请（创建时间/过期时间 + 复制 + 撤销）。
- 路由：
  - `organizations/index.tsx`：标题/说明 + 「创建团体」按钮 → `OrganizationFormDialog`；`useOrganizations` 列表卡片（名称、简介、角色徽章、进入详情链接）。空状态与骨架屏沿用 `projects/index.tsx` 的 UI 结构。
  - `organizations/$orgId.tsx`：`Route.useParams()` 取 `orgId`；`useOrganization(orgId)`：owner 时提供编辑按钮（`OrganizationFormDialog` 预填）；渲染 `OrganizationMembersPanel`；owner 渲染 `OrganizationInvitationsPanel`；owner 显示「解散组织」按钮（`ConfirmDialog` → `useDeleteOrganization`，成功后 `navigate({ to: '/organizations' })`），非 owner 的退出入口在成员面板内；404/加载/错误态处理参照项目详情页。
  - `invite.$token.tsx`：`Route.useParams()` 取 `token`；`useOrganizationInvitationPreview(token)`；`status === 'pending'` 显示「{inviter} 邀请你加入 {organizationName}」与「接受邀请」按钮 → `useAcceptOrganizationInvitation` → 成功后 `navigate({ to: '/organizations/$orgId', params: { orgId: organizationId } })`；`expired`/`accepted`/`revoked` 显示对应提示与「返回我的团体」链接；失败（含 token 无效）显示统一错误态。
- `app-header.tsx`：登录态导航加 `<Link to="/organizations">{t('nav.organizations')}</Link>`。
- i18n：两份语言包同步新增 `nav.organizations`、`organizations` 命名空间（title/description/empty/create/edit/form/members/invitations/invite/toast/confirm/errors 等 UI 文案）、以及后端新增 messageKey 对应文案（`organization.error.*`、`project.error.member_must_be_org_member`）。所有新增 Key 中英文同时补齐，禁止只加一份。

- [ ] **Step 4: 生成路由并验证**

Run:
`pnpm --filter @repo/web build && pnpm --filter @repo/web typecheck && pnpm --filter @repo/web exec vitest run test/features/organizations && pnpm --filter @repo/web lint`
Expected: build 生成 `routeTree.gen.ts`（确认包含 `/organizations`、`/organizations/$orgId`、`/invite/$token`，不手改该文件），测试与类型检查 PASS。

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): organization pages and invitation links"
```

---

### Task 9: Web 项目归属、空间筛选与项目所有权转让

**Files:**

- Modify: `apps/web/src/features/projects/project-form.ts`、`project-api.ts`、`project-query.ts`（如需）、`project-hooks.ts`、`components/project-form-dialog.tsx`、`components/project-filters.tsx`、`components/project-card.tsx`、`components/project-members-panel.tsx`
- Modify: `apps/web/src/routes/_auth/projects/index.tsx`、`apps/web/src/routes/_auth/projects/$projectId.tsx`
- Modify: `apps/web/src/features/settings/components/delete-account-dialog.tsx`
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`en-US.json`
- Test: `apps/web/test/features/projects/{project-form,project-api,project-query}.test.ts`

**Interfaces:**

- Produces:
  - `projectFormSchema` 增加 `orgId: z.string().min(1)`，默认 `PERSONAL_ORGANIZATION_FILTER`；`toCreateProjectInput` 将 `'personal'` 映射为 `null`，其余原样传组织 id；`toUpdateProjectInput` **不包含** `orgId`；`projectToFormValues(project)` → `orgId: project.orgId ?? PERSONAL_ORGANIZATION_FILTER`
  - `toProjectListSearchParams` 在 `query.orgId` 存在时 `params.set('orgId', query.orgId)`
  - `project-api.ts` 新增 `transferProjectOwnership(projectId: string, input: TransferOwnershipInput): Promise<ProjectDto>` → `POST projects/:id/transfer-ownership`；`project-hooks.ts` 新增 `useTransferProjectOwnership(projectId: string)`，成功后失效 `members(projectId)`、`detail(projectId)`、`lists()` 并 toast 成功由组件处理
  - `ProjectFormDialog` 创建模式渲染「所属空间」Select：`个人项目` + `useOrganizations()` 的每个组织；编辑模式显示只读归属（或禁用 Select）且不提交 `orgId`
  - `ProjectFilters` 增加「所属空间」筛选：全部（不传 `orgId`）、个人空间（`'personal'`）、各组织；`updateSearch`/重置逻辑包含 `orgId`
  - `ProjectCard` 接受可选 `organizationName`，当项目 `orgId` 非空时显示归属徽章/文本
  - `ProjectMembersPanel`：当前用户是项目 owner 时，对非 owner 成员显示「转让所有权」操作（`ConfirmDialog` → `useTransferProjectOwnership`），成功后刷新成员/项目；非 owner 不显示
  - 项目详情页显示所属组织（非空时链接到 `/organizations/$orgId`，名称来自 `useOrganizations`）
  - `delete-account-dialog.tsx`：说明文案补充「若是组织所有者或组织项目所有者，需先转让所有权或解散组织」的提示 Key
- Consumes: Task 5 的 `ProjectDto.orgId`/`PERSONAL_ORGANIZATION_FILTER`/`TransferOwnershipInput`、Task 8 的 `useOrganizations`/`organizationKeys`

- [ ] **Step 1: 编写失败测试**

更新 `project-form.test.ts`：夹具 `ProjectDto` 已有 `orgId: null`（Task 5 补过）；断言：

```ts
it('创建时个人空间映射为 null，组织空间传 orgId；编辑不提交 orgId', () => {
  expect(
    toCreateProjectInput({ ...emptyProjectFormValues, name: ' x ', orgId: 'personal' }),
  ).toEqual({ name: 'x', description: null, status: 'active', orgId: null })
  expect(toCreateProjectInput({ ...emptyProjectFormValues, name: 'x', orgId: 'o1' }).orgId).toBe(
    'o1',
  )
  expect(
    toUpdateProjectInput({ name: '新名', description: '', status: 'active', orgId: 'o1' }),
  ).toEqual({ name: '新名', description: null, status: 'active' })
  expect(projectToFormValues({ ...project, orgId: 'o1' }).orgId).toBe('o1')
  expect(projectToFormValues(project).orgId).toBe('personal')
})
```
`project-api.test.ts`：`toProjectListSearchParams` 带 `orgId: 'office'` 时含 `orgId=office`，`orgId: undefined` 不含该参数；`transferProjectOwnership('p1', { userId: 'u2' })` 调用 `request('projects/p1/transfer-ownership', { method: 'POST', json: { userId: 'u2' } })`。`project-query.test.ts`：解析 `?orgId=personal` 保留该值、非法空串回退默认。

- [ ] **Step 2: 运行测试验证失败**

Run: `pnpm --filter @repo/web exec vitest run test/features/projects/project-form.test.ts test/features/projects/project-api.test.ts test/features/projects/project-query.test.ts`
Expected: FAIL（orgId 未进入表单/查询参数/API）。

- [ ] **Step 3: 实现前端项目归属 UI**

按 Interfaces 实现：

- `project-form.ts` / `project-form-dialog.tsx`：创建时加载 `useOrganizations()`（加载失败不阻塞个人项目选项，只显示个人项目）；编辑模式预填当前组织名称/「个人项目」并禁用切换；提交后 toast 与现有逻辑一致，创建成功后若带组织可失效 `organizationKeys` 无需（列表不依赖）。
- `projects/index.tsx`：`const { data: organizations = [] } = useOrganizations()`；把 organizations 传给 `ProjectFilters` 与 `ProjectCard`（用 `Map<id,name>` 查 `organizationName`）；搜索参数校验沿用 `parseProjectListSearch`（Task 5 已让 schema 接受 `orgId`）。`hasFilters` 包含 `query.orgId`，重置清空 `orgId`。
- `project-filters.tsx`：新增 Select（全部/个人空间/各组织），onChange 传 `{ orgId: value === 'all' ? undefined : value }`；与现有状态/排序筛选布局一致。
- `projects/$projectId.tsx`：`useOrganizations()` 查组织名并渲染归属链接（`Link to="/organizations/$orgId" params={{ orgId }}`）；`project-members-panel.tsx` 增加转让所有权操作，成功后失效缓存并提示 `projects.toast.ownerTransferred`。
- `delete-account-dialog.tsx`：在确认说明中加入组织/项目所有权提示（仅文案）。
- i18n 两份语言包同步新增：
  - `projects.form.space`（所属空间）、`projects.form.spacePersonal`（个人项目）、`projects.space.all`（全部空间）、`projects.space.personal`（个人空间）、`projects.filters.space`（空间）、`projects.detail.organization`（所属团体）、`projects.members.transferOwnership`（转让所有权）、`projects.members.transferConfirmTitle/Description`、`projects.toast.ownerTransferred`（已转让项目所有权）；
  - `settings.danger.deleteAccountOwnershipHint`（组织/项目所有权提示）；
  - 后端 messageKey 镜像：`organization.error.*`、`project.error.member_must_be_org_member`（若 Task 8 尚未补全则补齐）。

- [ ] **Step 4: 验证通过**

Run:
`pnpm --filter @repo/web exec vitest run test/features/projects && pnpm --filter @repo/web typecheck && pnpm --filter @repo/web build && pnpm --filter @repo/web lint`
Expected: PASS，构建通过。

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): project organization ownership and space filter"
```

---

### Task 10: 全链路回归、检查与文档同步

**Files:**

- Modify: `PROJECT_SPEC.md`（数据库设计/API 约定/账号注销语义小节）
- 其余为检查与缺陷修复

**Interfaces:**

- Consumes: Task 1–9 的全部产物

- [ ] **Step 1: 跑全量检查**

Run（需本地 Postgres/Redis 与测试库已启动）：

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```
Expected: 全部 PASS；若 `pnpm test` 因集成测试数据库并行冲突失败，单独重跑对应 `vitest` 文件确认是环境问题而非回归。

- [ ] **Step 2: 手工端到端冒烟**

启动 `pnpm --filter @repo/server dev` 与 `pnpm --filter @repo/web dev`，用两个账号 A/B 验证：A 创建组织并生成邀请链接 → B 访问 `/invite/<token>` 登录后接受 → A/B 在 `/organizations` 看到组织；A 创建组织项目并添加 B 为项目成员；B 在 `/projects?orgId=...` 与任务列表看到项目任务；A 添加非组织成员邮箱为项目成员返回 400 文案；A 创建个人项目不受影响；移除 B 后 B 立即看不到项目/任务；A 转让组织给 B 后退出；解散空组织成功；含项目组织解散显示错误提示；B 注销账号（非 owner、无组织项目）后组织内历史任务/评论仍存在且显示「已注销用户」；A 作为组织项目 owner 注销被拦截并提示先转让。

- [ ] **Step 3: 更新 `PROJECT_SPEC.md`**

在现有数据库设计/API 约定结构内补充：`organization`/`organization_member`/`organization_invitation` 表与 `project.org_id`；组织访问公式与邀请/退出/解散规则；`task.user_id` 等创建者引用 `SET NULL` 与账号注销语义；已知限制（v1 无组织 owner 代管非成员项目、无组织间项目迁移、无组织级通知）。

- [ ] **Step 4: Commit**

```bash
git add PROJECT_SPEC.md
git commit -m "docs: document organizations, project ownership and account deletion semantics"
```
