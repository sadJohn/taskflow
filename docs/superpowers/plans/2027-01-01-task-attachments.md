# 任务附件上传 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为已存在的任务提供私有附件能力：任务详情页上传/下载/删除附件，后端校验类型、单文件大小、数量与总大小上限，附件仅经短时预签名下载，删除任务时清理对象并有每日孤儿清理兜底。

**Architecture:** 新建独立**私有桶**（`S3_PRIVATE_BUCKET`，不开启公共读），复用 `StorageService` 的 S3 预签名 `PutObject` 直传 + `HeadObject` 校验模式；新增 `task_attachment` 表记录附件元数据，对象 key 为 `task-attachments/{taskId}/{uploaderId}/{uuidv7}.{ext}`；上传只在任务详情页（任务已存在）发起：`POST upload-url` → 浏览器带规范 `Content-Type` 直传 → `POST attachments` 在事务内锁定任务行并校验数量/总大小后落库；下载由后端鉴权后签发 5 分钟 `GetObject` 预签名 URL（`Content-Disposition: attachment`）；删除权限 = 上传者 / 任务创建者 / 项目所有者，其余可见成员可查看、下载、上传但不可删除；任务删除后即时尽力删除对象，另有每日 UTC `04:30` 孤儿清理 Job 清理超过 24 小时且未被引用的对象。

**Tech Stack:** NestJS、Drizzle ORM（新增 `task_attachment` 表与迁移）、`@aws-sdk/client-s3`（`PutObjectCommand` / `HeadObjectCommand` / `GetObjectCommand` / `ListObjectsV2Command` / `DeleteObjectCommand`）、BullMQ 现有 `taskflow-schedules` 队列、React 19、`@tanstack/react-query`、`lucide-react`、Vitest、Biome。

**Spec:** 本次用户需求决策（2027-01-01 对话）：私有桶；仅任务详情页上传；删除权限按“上传者 + 任务创建者 + 项目所有者”；文件类型按轻度白名单（PDF、TXT、MD、CSV、DOCX、XLSX、PPTX、ZIP，排除 html/svg/js 等可内联类型）；限制按建议值（单文件 20MB、每任务 10 个、每任务总大小 100MB）；所有附件一律强制下载、不做在线预览、服务端不解压不解析；复用 `AGENTS.md` 技术栈白名单与 API/i18n 规范。

## Global Constraints

- 附件存储使用独立私有桶 `S3_PRIVATE_BUCKET`（如 `taskflow-private`）；未配置时附件能力降级（上传/下载返回 `STORAGE_UNAVAILABLE`），但头像、任务图片上传与清理必须继续可用。禁止将附件写入公共读的 `S3_BUCKET`（`taskflow-media`）。
- 对象 key 固定格式 `task-attachments/{taskId}/{uploaderId}/{uuidv7}.{pdf|txt|md|csv|docx|xlsx|pptx|zip}`；不把原始文件名写入 key；上传/下载预签名 URL 有效期均为 `TASK_ATTACHMENT_UPLOAD_URL_TTL_SECONDS = 300` / `TASK_ATTACHMENT_DOWNLOAD_URL_TTL_SECONDS = 300`。
- 允许类型（规范 MIME，前后端统一使用扩展名映射出的规范值，不信任浏览器 `file.type`）：`application/pdf`(.pdf)、`text/plain`(.txt)、`text/markdown`(.md)、`text/csv`(.csv)、`application/vnd.openxmlformats-officedocument.wordprocessingml.document`(.docx)、`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`(.xlsx)、`application/vnd.openxmlformats-officedocument.presentationml.presentation`(.pptx)、`application/zip`(.zip)；**禁止 html、svg、js、exe 等其他类型**。
- 限制常量：`TASK_ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024`（单文件 20MB）、`TASK_ATTACHMENT_MAX_COUNT = 10`（每任务最多 10 个）、`TASK_ATTACHMENT_MAX_TOTAL_BYTES = 100 * 1024 * 1024`（每任务总计 100MB）；`TaskAttachmentUploadRequest` 的 `sizeBytes` 上限同为 20MB。
- 下载一律 `Content-Disposition: attachment; filename*=UTF-8''...`；不提供公共 URL、不做内联预览、服务端不解压/解析附件内容。
- 可见性：附件所有接口先校验任务可见性（个人任务仅创建者；项目任务对项目成员可见），不可见统一抛 `BusinessException(ErrorCode.NotFound, MessageKey.TaskNotFound)`；删除仅允许上传者、任务创建者（`task.userId`）或项目所有者（`ProjectService.assertMember(...) === 'owner'`），否则抛 `ErrorCode.TaskAttachmentDeleteForbidden` / `MessageKey.TaskAttachmentDeleteForbidden`。
- 附件不进入 `TaskDto`、不改任务列表/详情缓存失效逻辑；不新增任务活动（activity）与通知；不修改 `TaskFormDialog` 创建流程。
- 后端业务错误必须使用 `BusinessException(ErrorCode, MessageKey)`，禁止硬编码提示文案；新增错误码同步登记 `apps/server/src/common/exceptions/error-defaults.ts` 与 `apps/server/src/common/i18n/messages.ts` 中英文案，并在 `apps/web/src/i18n/locales/{zh-CN,en-US}.json` 补充后端 messageKey 对应文案；前端新增 Key 必须同时更新两份语言包。
- 不新增任何依赖（复用现有 `@aws-sdk/client-s3`、`lucide-react`、`lucide-react` 图标、TanStack Query 等）；TypeScript `strict: true`，禁止 `any`；不手改 `apps/web/src/routeTree.gen.ts`。
- 每个 Task 完成后运行对应测试、typecheck 与 lint/格式检查；**先展示改动与测试结果，待用户审核确认后再执行 Commit**。
- 集成测试使用独立测试库（`TEST_DATABASE_URL`，库名以 `_test` 结尾），测试内执行真实迁移；`TaskService` 构造函数签名变化时必须同步更新全部调用点（共 6 个测试文件）。

## Review Focus

1. 私有桶未配置（`S3_PRIVATE_BUCKET` 为空）时：附件上传/下载返回 `STORAGE_UNAVAILABLE`，头像/任务描述图片上传与 `TaskImageCleanupService` 不受影响；附件清理 Job 直接跳过且不列举对象。
2. 越权与伪造 key：非成员/他人个人任务的全部附件接口返回 `TASK_NOT_FOUND`；项目普通成员可查看/下载/上传，但删除他人上传的附件返回 `TASK_ATTACHMENT_DELETE_FORBIDDEN` 且记录保留；伪造 key（他人目录、其他任务、非白名单后缀）在发起 `HeadObject` 前被拒。
3. 限额边界与并发：恰好第 10 个、总计恰好 100MB、单文件恰好 20MB 允许；第 11 个、总计超过 100MB、单文件超过 20MB 拒绝；绕过 `upload-url` 直接 `confirm` 仍受事务内限额约束；同一 `objectKey` 重复确认返回 `TASK_ATTACHMENT_ALREADY_BOUND` 且仅保留一行；两个并发确认在第 10 个临界点只成功一个。
4. 删除与孤儿清理：删除任务级联删除附件行并在事务提交后尽力删除对应对象（S3 删除失败不阻断任务删除）；上传后未确认、删除失败残留、账号注销级联产生的对象由每日清理在超过 24 小时后回收；已绑定附件对象即使超过 24 小时也不删除。
5. 文件名与类型一致性：原始文件名含路径分隔符/控制字符/超长/纯空白时被净化且不写入对象 key；扩展名与存储 `Content-Type` 不一致（如 `.pdf` 存成 `image/png`）确认失败；下载响应带 `attachment; filename*=UTF-8''...` 且中文/括号正确编码。
6. 前端上传状态：无效类型/超限文件不发起上传请求并提示；上传失败或组件卸载后按钮恢复可用、不出现重复上传或卡死；达到 10 个后上传按钮禁用；无删除权限的附件不渲染删除按钮。

---

## 文件结构总览

**`packages/shared`**

- 新增 `src/schemas/task-attachment.ts`：附件常量、规范 MIME/扩展名映射、Zod Schema 与 DTO 类型。
- 新增 `src/utils/task-attachment.ts`：按扩展名解析规范 MIME、原始文件名净化纯函数。
- 修改 `src/errors/error-codes.ts`、`src/errors/message-keys.ts`：附件错误码与 messageKey。
- 修改 `src/index.ts`：导出以上两个新模块。
- 测试：新增 `test/schemas/task-attachment.test.ts`、`test/utils/task-attachment.test.ts`。

**`apps/server`**

- 修改 `src/config/env.ts`：新增可选 `S3_PRIVATE_BUCKET`。
- 新增 `src/modules/storage/task-attachment-storage.ts`：附件对象 key 生成/归属校验/元数据校验/Content-Disposition 构建纯函数。
- 修改 `src/modules/storage/storage.service.ts`：私有桶附件上传地址、对象校验、下载地址、列举与删除。
- 修改 `src/common/exceptions/error-defaults.ts`、`src/common/i18n/messages.ts`：附件错误码 HTTP 状态、messageKey 映射与双语文案。
- 新增 `packages/db/src/schema/task-attachment.ts` + 迁移，修改 `packages/db/src/schema/index.ts`。
- 新增 `src/modules/tasks/task-attachment.repository.ts`、`task-attachment.service.ts`、`task-attachment.controller.ts`。
- 修改 `src/modules/tasks/task.module.ts`：注册新控制器与服务/仓储。
- 修改 `src/modules/tasks/task.service.ts`：删除任务时收集并尽力删除附件对象。
- 新增 `src/modules/schedules/task-attachment-cleanup/task-attachment-cleanup.{repository,service}.ts`。
- 修改 `src/modules/schedules/schedule.constants.ts`、`job-scheduler.service.ts`、`schedule-queue.module.ts`、`schedule.processor.ts`：注册并执行每日附件孤儿清理 Job。
- 测试：新增 `test/modules/storage/task-attachment-storage.test.ts`、`test/modules/tasks/task-attachment.controller.test.ts`、`test/modules/schedules/task-attachment-cleanup.service.test.ts`、`test/integration/task-attachments.test.ts`；修改 `test/modules/storage/storage.service.test.ts`、`test/modules/tasks/task.service.test.ts`、`test/modules/schedules/job-scheduler.service.test.ts`、`test/modules/schedules/schedule.processor.test.ts`、`test/integration/scheduled-jobs.test.ts`、`test/helpers/storage-stub.ts` 及全部 `TaskService` 构造调用点。

**配置与部署文档**

- 修改 `.env.example`、`.env.production.example`：新增 `S3_PRIVATE_BUCKET=taskflow-private`。
- 修改 `docker-compose.dev.yml`：`minio-init` 创建 `taskflow-private` 桶并设置 CORS（不执行 `mc anonymous set download`）。
- 修改 `docs/deployment.md`、`docs/digitalocean-r2-deploy.md`：私有桶创建、Token 授权与变量说明。

**`apps/web`**

- 新增 `src/features/tasks/task-attachment.ts`：扩展名→规范 MIME、文件校验、大小格式化、`accept` 常量。
- 新增 `src/features/tasks/task-attachment-api.ts`：附件 API 封装与 `uploadTaskAttachment(taskId, file)`。
- 新增 `src/features/tasks/task-attachment-hooks.ts`：附件列表查询、上传/删除 Mutation 与 query key。
- 新增 `src/features/tasks/components/task-attachments.tsx`：详情页附件区块（上传、列表、下载、删除、限额与错误提示）。
- 修改 `src/routes/_auth/tasks/$taskId.tsx`：在描述卡片后渲染 `TaskAttachmentsSection`。
- 修改 `src/i18n/locales/zh-CN.json`、`en-US.json`：附件 UI 文案与后端 messageKey 对应文案。
- 测试：新增 `test/features/tasks/task-attachment.test.ts`、`test/features/tasks/task-attachment-api.test.ts`、`test/features/tasks/task-attachments.test.tsx`。

---

### Task 1: 共享附件契约、错误码与文件工具

**Files:**

- Create: `packages/shared/src/schemas/task-attachment.ts`
- Create: `packages/shared/src/utils/task-attachment.ts`
- Modify: `packages/shared/src/errors/error-codes.ts`
- Modify: `packages/shared/src/errors/message-keys.ts`
- Modify: `packages/shared/src/index.ts`
- Test: `packages/shared/test/schemas/task-attachment.test.ts`、`packages/shared/test/utils/task-attachment.test.ts`

**Interfaces:**

- Produces:
  - `TASK_ATTACHMENT_CONTENT_TYPES`（8 个规范 MIME，见 Global Constraints）、`taskAttachmentContentTypeSchema`、`TaskAttachmentContentType`
  - `TASK_ATTACHMENT_EXTENSIONS = ['pdf', 'txt', 'md', 'csv', 'docx', 'xlsx', 'pptx', 'zip'] as const`、`TaskAttachmentExtension`
  - `TASK_ATTACHMENT_EXTENSION_BY_CONTENT_TYPE: Record<TaskAttachmentContentType, TaskAttachmentExtension>`
  - `TASK_ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024`、`TASK_ATTACHMENT_MAX_COUNT = 10`、`TASK_ATTACHMENT_MAX_TOTAL_BYTES = 100 * 1024 * 1024`
  - `TASK_ATTACHMENT_UPLOAD_URL_TTL_SECONDS = 300`、`TASK_ATTACHMENT_DOWNLOAD_URL_TTL_SECONDS = 300`
  - `TASK_ATTACHMENT_OBJECT_KEY_PREFIX = 'task-attachments'`、`TASK_ATTACHMENT_FILENAME_MAX_LENGTH = 255`
  - `taskAttachmentUploadRequestSchema` → `TaskAttachmentUploadRequest = { contentType: TaskAttachmentContentType; sizeBytes: number }`
  - `taskAttachmentUploadUrlSchema` → `TaskAttachmentUploadUrlDto = { uploadUrl: string; objectKey: string; expiresIn: number }`
  - `confirmTaskAttachmentUploadSchema` → `ConfirmTaskAttachmentUploadInput = { objectKey: string; originalName: string }`
  - `taskAttachmentSchema` → `TaskAttachmentDto = { id: string; taskId: string; uploaderId: string; originalName: string; contentType: TaskAttachmentContentType; sizeBytes: number; createdAt: string; canDelete: boolean }`
  - `taskAttachmentDownloadUrlSchema` → `TaskAttachmentDownloadUrlDto = { url: string; expiresIn: number }`
  - `resolveTaskAttachmentContentType(fileName: string): TaskAttachmentContentType | null`
  - `sanitizeTaskAttachmentFileName(fileName: string): string`
  - ErrorCode 新增：`InvalidTaskAttachmentType`、`TaskAttachmentTooLarge`、`TaskAttachmentNotFound`、`InvalidTaskAttachmentKey`、`TooManyTaskAttachments`、`TaskAttachmentTotalTooLarge`、`TaskAttachmentAlreadyBound`、`TaskAttachmentDeleteForbidden`
  - MessageKey 新增：`InvalidTaskAttachmentType = 'storage.error.invalid_task_attachment_type'`、`TaskAttachmentTooLarge = 'storage.error.task_attachment_too_large'`、`TaskAttachmentNotFound = 'storage.error.task_attachment_not_found'`、`InvalidTaskAttachmentKey = 'storage.error.invalid_task_attachment_key'`、`TooManyTaskAttachments = 'task.error.too_many_attachments'`、`TaskAttachmentTotalTooLarge = 'task.error.attachment_total_too_large'`、`TaskAttachmentAlreadyBound = 'task.error.attachment_already_bound'`、`TaskAttachmentDeleteForbidden = 'task.error.attachment_delete_forbidden'`
- Consumes: 无

- [ ] **Step 1: 编写失败测试**

`packages/shared/test/schemas/task-attachment.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import {
  TASK_ATTACHMENT_MAX_BYTES,
  TASK_ATTACHMENT_MAX_COUNT,
  TASK_ATTACHMENT_MAX_TOTAL_BYTES,
  confirmTaskAttachmentUploadSchema,
  taskAttachmentUploadRequestSchema,
} from '../../src/schemas/task-attachment.js'

describe('task-attachment schema', () => {
  it('仅接受 8 种白名单规范 MIME 并拒绝 html/svg/exe', () => {
    expect(
      taskAttachmentUploadRequestSchema.safeParse({
        contentType: 'application/pdf',
        sizeBytes: 1024,
      }).success,
    ).toBe(true)
    expect(
      taskAttachmentUploadRequestSchema.safeParse({ contentType: 'application/zip', sizeBytes: 1 })
        .success,
    ).toBe(true)
    for (const bad of [
      'text/html',
      'image/svg+xml',
      'application/javascript',
      'application/octet-stream',
    ]) {
      expect(
        taskAttachmentUploadRequestSchema.safeParse({ contentType: bad, sizeBytes: 1 }).success,
      ).toBe(false)
    }
  })

  it('拒绝非正数、非整数与超过 20MB 的 sizeBytes', () => {
    for (const sizeBytes of [0, -1, 1.5, TASK_ATTACHMENT_MAX_BYTES + 1]) {
      expect(
        taskAttachmentUploadRequestSchema.safeParse({ contentType: 'application/pdf', sizeBytes })
          .success,
      ).toBe(false)
    }
    expect(
      taskAttachmentUploadRequestSchema.safeParse({
        contentType: 'application/pdf',
        sizeBytes: TASK_ATTACHMENT_MAX_BYTES,
      }).success,
    ).toBe(true)
  })

  it('限额常量为 20MB / 10 个 / 100MB', () => {
    expect(TASK_ATTACHMENT_MAX_BYTES).toBe(20 * 1024 * 1024)
    expect(TASK_ATTACHMENT_MAX_COUNT).toBe(10)
    expect(TASK_ATTACHMENT_MAX_TOTAL_BYTES).toBe(100 * 1024 * 1024)
  })

  it('确认输入裁剪 objectKey 与 originalName 并拒绝空白/超长', () => {
    expect(
      confirmTaskAttachmentUploadSchema.parse({
        objectKey: '  task-attachments/t1/u1/a.pdf  ',
        originalName: '  报告.pdf  ',
      }),
    ).toEqual({
      objectKey: 'task-attachments/t1/u1/a.pdf',
      originalName: '报告.pdf',
    })
    expect(
      confirmTaskAttachmentUploadSchema.safeParse({ objectKey: '   ', originalName: 'a.pdf' })
        .success,
    ).toBe(false)
    expect(
      confirmTaskAttachmentUploadSchema.safeParse({
        objectKey: 'task-attachments/t1/u1/a.pdf',
        originalName: 'a'.repeat(256),
      }).success,
    ).toBe(false)
  })
})
```

`packages/shared/test/utils/task-attachment.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import {
  resolveTaskAttachmentContentType,
  sanitizeTaskAttachmentFileName,
} from '../../src/utils/task-attachment.js'

describe('resolveTaskAttachmentContentType', () => {
  it('按扩展名（大小写不敏感）映射规范 MIME', () => {
    expect(resolveTaskAttachmentContentType('a.pdf')).toBe('application/pdf')
    expect(resolveTaskAttachmentContentType('A.TXT')).toBe('text/plain')
    expect(resolveTaskAttachmentContentType('notes.md')).toBe('text/markdown')
    expect(resolveTaskAttachmentContentType('data.csv')).toBe('text/csv')
    expect(resolveTaskAttachmentContentType('a.docx')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
    expect(resolveTaskAttachmentContentType('a.xlsx')).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    expect(resolveTaskAttachmentContentType('a.pptx')).toBe(
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    )
    expect(resolveTaskAttachmentContentType('a.zip')).toBe('application/zip')
  })

  it('拒绝 html/svg/exe、无扩展名与仅后缀', () => {
    for (const name of ['index.html', 'logo.svg', 'run.exe', 'README', '.pdf']) {
      expect(resolveTaskAttachmentContentType(name)).toBeNull()
    }
  })
})

describe('sanitizeTaskAttachmentFileName', () => {
  it('取 basename、去控制字符、裁剪并限制 255 字符，空名回退 attachment', () => {
    expect(sanitizeTaskAttachmentFileName('../../报告 v2 (final).pdf')).toBe('报告 v2 (final).pdf')
    expect(sanitizeTaskAttachmentFileName('a\\b\\notes.txt')).toBe('notes.txt')
    expect(sanitizeTaskAttachmentFileName('bad\u0000\nname.csv')).toBe('badname.csv')
    expect(sanitizeTaskAttachmentFileName('   ')).toBe('attachment')
    expect(sanitizeTaskAttachmentFileName(`${'a'.repeat(300)}.pdf`)).toHaveLength(255)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/shared exec vitest run test/schemas/task-attachment.test.ts test/utils/task-attachment.test.ts`
Expected: FAIL，提示 `src/schemas/task-attachment.ts` / `src/utils/task-attachment.ts` 不存在。

- [ ] **Step 3: 实现共享契约、错误码与工具**

`packages/shared/src/schemas/task-attachment.ts`：

```ts
import { z } from 'zod'

export const TASK_ATTACHMENT_CONTENT_TYPES = [
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip',
] as const
export const taskAttachmentContentTypeSchema = z.enum(TASK_ATTACHMENT_CONTENT_TYPES)
export type TaskAttachmentContentType = z.infer<typeof taskAttachmentContentTypeSchema>

export const TASK_ATTACHMENT_EXTENSIONS = [
  'pdf',
  'txt',
  'md',
  'csv',
  'docx',
  'xlsx',
  'pptx',
  'zip',
] as const
export type TaskAttachmentExtension = (typeof TASK_ATTACHMENT_EXTENSIONS)[number]

export const TASK_ATTACHMENT_EXTENSION_BY_CONTENT_TYPE: Record<
  TaskAttachmentContentType,
  TaskAttachmentExtension
> = {
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/markdown': 'md',
  'text/csv': 'csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/zip': 'zip',
}

export const TASK_ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024
export const TASK_ATTACHMENT_MAX_COUNT = 10
export const TASK_ATTACHMENT_MAX_TOTAL_BYTES = 100 * 1024 * 1024
export const TASK_ATTACHMENT_UPLOAD_URL_TTL_SECONDS = 300
export const TASK_ATTACHMENT_DOWNLOAD_URL_TTL_SECONDS = 300
export const TASK_ATTACHMENT_OBJECT_KEY_PREFIX = 'task-attachments'
export const TASK_ATTACHMENT_FILENAME_MAX_LENGTH = 255

export const taskAttachmentUploadRequestSchema = z.object({
  contentType: taskAttachmentContentTypeSchema,
  sizeBytes: z.number().int().min(1).max(TASK_ATTACHMENT_MAX_BYTES),
})
export const taskAttachmentUploadUrlSchema = z.object({
  uploadUrl: z.url(),
  objectKey: z.string(),
  expiresIn: z.number().int().positive(),
})
export const confirmTaskAttachmentUploadSchema = z.object({
  objectKey: z.string().trim().min(1).max(300),
  originalName: z.string().trim().min(1).max(TASK_ATTACHMENT_FILENAME_MAX_LENGTH),
})
export const taskAttachmentSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  uploaderId: z.string(),
  originalName: z.string(),
  contentType: taskAttachmentContentTypeSchema,
  sizeBytes: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  canDelete: z.boolean(),
})
export const taskAttachmentDownloadUrlSchema = z.object({
  url: z.url(),
  expiresIn: z.number().int().positive(),
})

export type TaskAttachmentUploadRequest = z.infer<typeof taskAttachmentUploadRequestSchema>
export type TaskAttachmentUploadUrlDto = z.infer<typeof taskAttachmentUploadUrlSchema>
export type ConfirmTaskAttachmentUploadInput = z.infer<typeof confirmTaskAttachmentUploadSchema>
export type TaskAttachmentDto = z.infer<typeof taskAttachmentSchema>
export type TaskAttachmentDownloadUrlDto = z.infer<typeof taskAttachmentDownloadUrlSchema>
```

`packages/shared/src/utils/task-attachment.ts`：

- `resolveTaskAttachmentContentType(fileName: string): TaskAttachmentContentType | null`：取最后一个 `.` 后的后缀转小写；在 `TASK_ATTACHMENT_EXTENSION_BY_CONTENT_TYPE` 中反向查找（后缀必须位于末尾且 `.` 前至少 1 个字符），未命中返回 `null`。
- `sanitizeTaskAttachmentFileName(fileName: string): string`：按 `/`、`\` 分割取最后一段；移除 `[\u0000-\u001f\u007f]` 控制字符；`trim()`；截断到 `TASK_ATTACHMENT_FILENAME_MAX_LENGTH` 字符；结果为空返回 `'attachment'`。

`packages/shared/src/index.ts` 追加：

```ts
export * from './schemas/task-attachment.js'
export * from './utils/task-attachment.js'
```

`error-codes.ts` 与 `message-keys.ts` 按 Interfaces 中列出的 8 个键值追加。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter @repo/shared exec vitest run test/schemas/task-attachment.test.ts test/utils/task-attachment.test.ts && pnpm --filter @repo/shared typecheck`
Expected: PASS，类型检查无错误。

- [ ] **Step 5: 展示改动，确认后 Commit**

```bash
git add packages/shared/src/schemas/task-attachment.ts packages/shared/src/utils/task-attachment.ts packages/shared/src/errors/error-codes.ts packages/shared/src/errors/message-keys.ts packages/shared/src/index.ts packages/shared/test/schemas/task-attachment.test.ts packages/shared/test/utils/task-attachment.test.ts
git commit -m "feat(shared): 新增任务附件契约、错误码与文件工具"
```

---

### Task 2: 私有桶配置、存储层附件能力与错误文案

**Files:**

- Modify: `apps/server/src/config/env.ts`
- Modify: `.env.example`、`.env.production.example`
- Modify: `docker-compose.dev.yml`
- Modify: `docs/deployment.md`、`docs/digitalocean-r2-deploy.md`
- Create: `apps/server/src/modules/storage/task-attachment-storage.ts`
- Modify: `apps/server/src/modules/storage/storage.service.ts`
- Modify: `apps/server/src/common/exceptions/error-defaults.ts`
- Modify: `apps/server/src/common/i18n/messages.ts`
- Test: `apps/server/test/modules/storage/task-attachment-storage.test.ts`、`apps/server/test/modules/storage/storage.service.test.ts`

**Interfaces:**

- Consumes: Task 1 的附件常量、`TaskAttachmentContentType`、`TaskAttachmentUploadUrlDto`、`TaskAttachmentDownloadUrlDto`、错误码与 `MessageKey`。
- Produces:
  - `ConfigService.get('S3_PRIVATE_BUCKET'): string | undefined`（env 新增可选字段 `S3_PRIVATE_BUCKET: optionalString()`）
  - `buildTaskAttachmentObjectKey(taskId: string, uploaderId: string, id: string, contentType: TaskAttachmentContentType): string`
  - `isOwnedTaskAttachmentKey(taskId: string, uploaderId: string, objectKey: string): boolean`
  - `validateTaskAttachmentMetadata(objectKey: string, metadata: { contentLength?: number; contentType?: string }): { ok: true; contentType: TaskAttachmentContentType; sizeBytes: number } | { ok: false; code: ErrorCode }`
  - `buildTaskAttachmentContentDisposition(fileName: string): string`
  - `StorageService` 新增：
    - `isAttachmentsEnabled(): boolean`
    - `createTaskAttachmentUploadUrl(taskId: string, uploaderId: string, contentType: TaskAttachmentContentType): Promise<TaskAttachmentUploadUrlDto>`
    - `verifyTaskAttachmentObject(taskId: string, uploaderId: string, objectKey: string): Promise<{ contentType: TaskAttachmentContentType; sizeBytes: number }>`
    - `createTaskAttachmentDownloadUrl(objectKey: string, originalName: string): Promise<TaskAttachmentDownloadUrlDto>`
    - `listTaskAttachmentObjects(): Promise<TaskAttachmentObject[]>`，导出 `interface TaskAttachmentObject { key: string; lastModified: Date }`
    - `deleteTaskAttachmentObject(objectKey: string): Promise<boolean>`
  - `ERROR_CODE_HTTP_STATUS` 新增：`TaskAttachmentNotFound`→404、`TaskAttachmentTooLarge`→413、`TaskAttachmentAlreadyBound`→409、`TaskAttachmentDeleteForbidden`→403；`ERROR_CODE_MESSAGE_KEY` 登记 8 个新错误码。
  - 后端 messages 新增 8 个 messageKey 的中英文文案（文案与下方 Step 3 一致）。

- [ ] **Step 1: 编写失败测试**

`apps/server/test/modules/storage/task-attachment-storage.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import {
  buildTaskAttachmentContentDisposition,
  buildTaskAttachmentObjectKey,
  isOwnedTaskAttachmentKey,
  validateTaskAttachmentMetadata,
} from '../../../src/modules/storage/task-attachment-storage.js'

describe('task-attachment-storage', () => {
  it('按任务/上传者目录生成对象 key 并使用规范扩展名', () => {
    expect(buildTaskAttachmentObjectKey('t1', 'u1', 'id-1', 'application/pdf')).toBe(
      'task-attachments/t1/u1/id-1.pdf',
    )
    expect(buildTaskAttachmentObjectKey('t1', 'u1', 'id-1', 'application/zip')).toBe(
      'task-attachments/t1/u1/id-1.zip',
    )
  })

  it('仅允许指定任务与上传者目录下的白名单后缀 key', () => {
    expect(isOwnedTaskAttachmentKey('t1', 'u1', 'task-attachments/t1/u1/id-1.pdf')).toBe(true)
    expect(isOwnedTaskAttachmentKey('t1', 'u1', 'task-attachments/t1/u2/id-1.pdf')).toBe(false)
    expect(isOwnedTaskAttachmentKey('t1', 'u1', 'task-attachments/t2/u1/id-1.pdf')).toBe(false)
    expect(isOwnedTaskAttachmentKey('t1', 'u1', 'task-attachments/t1/u1/../u2/id-1.pdf')).toBe(
      false,
    )
    expect(isOwnedTaskAttachmentKey('t1', 'u1', 'task-attachments/t1/u1/id-1.PDF')).toBe(false)
    expect(isOwnedTaskAttachmentKey('t1', 'u1', 'task-attachments/t1/u1/id-1.exe')).toBe(false)
    expect(isOwnedTaskAttachmentKey('t1', 'u1', 'avatars/u1/id-1.pdf')).toBe(false)
  })

  it('校验 key 后缀与存储元数据一致且大小在 (0, 20MB]', () => {
    expect(
      validateTaskAttachmentMetadata('task-attachments/t1/u1/id-1.pdf', {
        contentType: 'application/pdf',
        contentLength: 1024,
      }),
    ).toEqual({ ok: true, contentType: 'application/pdf', sizeBytes: 1024 })
    expect(
      validateTaskAttachmentMetadata('task-attachments/t1/u1/id-1.pdf', {
        contentType: 'image/png',
        contentLength: 1024,
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_TASK_ATTACHMENT_TYPE' })
    expect(
      validateTaskAttachmentMetadata('task-attachments/t1/u1/id-1.pdf', {
        contentType: 'application/pdf',
        contentLength: 20 * 1024 * 1024 + 1,
      }),
    ).toMatchObject({ ok: false, code: 'TASK_ATTACHMENT_TOO_LARGE' })
    expect(
      validateTaskAttachmentMetadata('task-attachments/t1/u1/id-1.pdf', {
        contentType: 'application/pdf',
        contentLength: 0,
      }),
    ).toMatchObject({ ok: false, code: 'TASK_ATTACHMENT_NOT_FOUND' })
  })

  it('生成 RFC 5987 attachment 下载头', () => {
    expect(buildTaskAttachmentContentDisposition('设计 稿(1).pdf')).toBe(
      "attachment; filename*=UTF-8''%E8%AE%BE%E8%AE%A1%20%E7%A8%BF%281%29.pdf",
    )
  })
})
```

在 `apps/server/test/modules/storage/storage.service.test.ts` 的 `fullConfig` 增加 `S3_PRIVATE_BUCKET: 'taskflow-private'`，并追加（导入 `GetObjectCommand`）：

```ts
it('未配置 S3_PRIVATE_BUCKET 时附件能力不可用，且不影响图片能力', async () => {
  const service = createService({ ...fullConfig, S3_PRIVATE_BUCKET: undefined })
  expect(service.isAttachmentsEnabled()).toBe(false)
  expect(service.isEnabled()).toBe(true)
  await expect(
    service.createTaskAttachmentUploadUrl('t1', 'u1', 'application/pdf'),
  ).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE' })
})

it('createTaskAttachmentUploadUrl 在私有桶生成预签名上传地址', async () => {
  const service = createService()
  getSignedUrlMock.mockResolvedValueOnce('https://upload.test/attachment')
  await expect(
    service.createTaskAttachmentUploadUrl('t1', 'u1', 'application/pdf'),
  ).resolves.toMatchObject({
    uploadUrl: 'https://upload.test/attachment',
    expiresIn: 300,
    objectKey: expect.stringMatching(/^task-attachments\/t1\/u1\/[A-Za-z0-9-]+\.pdf$/),
  })
  const [, command, options] = getSignedUrlMock.mock.calls[0] as [
    S3Client,
    PutObjectCommand,
    { expiresIn: number },
  ]
  expect(command.input).toMatchObject({
    Bucket: 'taskflow-private',
    ContentType: 'application/pdf',
  })
  expect(options).toEqual({ expiresIn: 300 })
})

it('verifyTaskAttachmentObject 拒绝伪造 key 且不发起 HeadObject', async () => {
  const service = createService()
  await expect(
    service.verifyTaskAttachmentObject('t1', 'u1', 'task-attachments/t1/u2/a.pdf'),
  ).rejects.toMatchObject({ code: 'INVALID_TASK_ATTACHMENT_KEY' })
  expect(sendSpy).not.toHaveBeenCalled()
})

it('verifyTaskAttachmentObject 校验私有桶对象并返回规范元数据', async () => {
  const service = createService()
  sendSpy.mockResolvedValueOnce({ ContentType: 'application/pdf', ContentLength: 1024 } as never)
  await expect(
    service.verifyTaskAttachmentObject('t1', 'u1', 'task-attachments/t1/u1/a.pdf'),
  ).resolves.toEqual({ contentType: 'application/pdf', sizeBytes: 1024 })
  expect(sendSpy.mock.calls[0]?.[0]).toBeInstanceOf(HeadObjectCommand)
  expect((sendSpy.mock.calls[0]?.[0] as HeadObjectCommand).input).toMatchObject({
    Bucket: 'taskflow-private',
    Key: 'task-attachments/t1/u1/a.pdf',
  })

  sendSpy.mockRejectedValueOnce(
    Object.assign(new Error('NotFound'), { name: 'NotFound', $metadata: { httpStatusCode: 404 } }),
  )
  await expect(
    service.verifyTaskAttachmentObject('t1', 'u1', 'task-attachments/t1/u1/a.pdf'),
  ).rejects.toMatchObject({ code: 'TASK_ATTACHMENT_NOT_FOUND' })

  sendSpy.mockResolvedValueOnce({ ContentType: 'image/png', ContentLength: 1024 } as never)
  await expect(
    service.verifyTaskAttachmentObject('t1', 'u1', 'task-attachments/t1/u1/a.pdf'),
  ).rejects.toMatchObject({ code: 'INVALID_TASK_ATTACHMENT_TYPE' })
})

it('createTaskAttachmentDownloadUrl 签发带 attachment 头的短时 GET 地址', async () => {
  const service = createService()
  getSignedUrlMock.mockResolvedValueOnce('https://download.test/attachment')
  await expect(
    service.createTaskAttachmentDownloadUrl('task-attachments/t1/u1/a.pdf', '报告(1).pdf'),
  ).resolves.toEqual({ url: 'https://download.test/attachment', expiresIn: 300 })
  const [, command, options] = getSignedUrlMock.mock.calls[0] as [
    S3Client,
    GetObjectCommand,
    { expiresIn: number },
  ]
  expect(command).toBeInstanceOf(GetObjectCommand)
  expect(command.input).toMatchObject({
    Bucket: 'taskflow-private',
    Key: 'task-attachments/t1/u1/a.pdf',
    ResponseContentDisposition: "attachment; filename*=UTF-8''%E6%8A%A5%E5%91%8A%281%29.pdf",
  })
  expect(options).toEqual({ expiresIn: 300 })
})

it('listTaskAttachmentObjects 分页列举私有桶 task-attachments 前缀', async () => {
  const service = createService()
  const old = new Date('2027-01-01T00:00:00.000Z')
  sendSpy.mockResolvedValueOnce({
    Contents: [{ Key: 'task-attachments/t1/u1/a.pdf', LastModified: old }],
    IsTruncated: false,
  } as never)
  await expect(service.listTaskAttachmentObjects()).resolves.toEqual([
    { key: 'task-attachments/t1/u1/a.pdf', lastModified: old },
  ])
  const command = sendSpy.mock.calls[0]?.[0] as ListObjectsV2Command
  expect(command.input).toMatchObject({ Bucket: 'taskflow-private', Prefix: 'task-attachments/' })
})

it('deleteTaskAttachmentObject 成功返回 true，S3 报错 warn 并返回 false', async () => {
  const service = createService()
  await expect(service.deleteTaskAttachmentObject('task-attachments/t1/u1/a.pdf')).resolves.toBe(
    true,
  )
  expect((sendSpy.mock.calls[0]?.[0] as DeleteObjectCommand).input).toMatchObject({
    Bucket: 'taskflow-private',
  })
  sendSpy.mockRejectedValueOnce(new Error('s3 down'))
  await expect(service.deleteTaskAttachmentObject('task-attachments/t1/u1/a.pdf')).resolves.toBe(
    false,
  )
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/storage/task-attachment-storage.test.ts test/modules/storage/storage.service.test.ts`
Expected: FAIL，`task-attachment-storage.ts` 不存在、`StorageService` 无附件方法。

- [ ] **Step 3: 实现私有桶配置与存储层**

1. `env.ts` 的 S3 区块新增 `S3_PRIVATE_BUCKET: optionalString()`，注释说明为附件私有桶，未配置时附件能力降级。
2. 配置与文档同步：
   - `.env.example`、`.env.production.example` S3 区块加 `S3_PRIVATE_BUCKET=taskflow-private`。
   - `docker-compose.dev.yml` 的 `minio-init` 在现有两行后追加 `mc mb --ignore-existing local/taskflow-private` 与 `mc cors set local/taskflow-private /tmp/cors.xml`；**不要**对 `taskflow-private` 执行 `mc anonymous set download`。
   - `docs/deployment.md` 环境变量表 S3 行补充 `S3_PRIVATE_BUCKET` 并说明私有桶/未配置降级；`docs/digitalocean-r2-deploy.md` 第 5 节补充创建私有桶 `taskflow-private`（不开启 Public Development URL）、API Token 覆盖两个桶、`.env.production` 增加 `S3_PRIVATE_BUCKET=taskflow-private`，并说明附件走预签名 GET 无需公网访问。
3. `apps/server/src/modules/storage/task-attachment-storage.ts`：
   - `buildTaskAttachmentObjectKey(taskId, uploaderId, id, contentType)` → `${TASK_ATTACHMENT_OBJECT_KEY_PREFIX}/${taskId}/${uploaderId}/${id}.${TASK_ATTACHMENT_EXTENSION_BY_CONTENT_TYPE[contentType]}`。
   - `isOwnedTaskAttachmentKey(taskId, uploaderId, objectKey)`：`split('/')` 必须恰好 4 段；前缀等于 `task-attachments`；第 2/3 段等于 taskId/uploaderId；文件名匹配 `/^[A-Za-z0-9-]+\.(pdf|txt|md|csv|docx|xlsx|pptx|zip)$/`。
   - `validateTaskAttachmentMetadata(objectKey, metadata)`：先由 key 后缀经扩展名映射得到期望规范 MIME（未知后缀 → `InvalidTaskAttachmentType`）；`metadata.contentType !== expected` → `InvalidTaskAttachmentType`；`contentLength === undefined || contentLength <= 0` → `TaskAttachmentNotFound`；`contentLength > TASK_ATTACHMENT_MAX_BYTES` → `TaskAttachmentTooLarge`；成功返回 `{ ok: true, contentType: expected, sizeBytes: contentLength }`。
   - `buildTaskAttachmentContentDisposition(fileName)` → `attachment; filename*=UTF-8''${encodeRFC5987(fileName)}`，其中 `encodeRFC5987` 在 `encodeURIComponent` 基础上额外把 `'`→`%27`、`(`→`%28`、`)`→`%29`、`*`→`%2A`。
4. `StorageService`：
   - 构造函数读取 `S3_PRIVATE_BUCKET` 存入 `attachmentsBucket: string | undefined`；`isAttachmentsEnabled()` 返回 `this.client !== null && this.attachmentsBucket !== undefined`。
   - 私有 `requireAttachmentsClient(): { client: S3Client; bucket: string }`：任一缺失抛出 `BusinessException(ErrorCode.StorageUnavailable)`。
   - `createTaskAttachmentUploadUrl`：`requireAttachmentsClient()` → `buildTaskAttachmentObjectKey(taskId, uploaderId, uuidv7(), contentType)` → `PutObjectCommand({ Bucket: bucket, Key, ContentType: contentType })` → `getSignedUrl(..., { expiresIn: TASK_ATTACHMENT_UPLOAD_URL_TTL_SECONDS })` → 返回 `{ uploadUrl, objectKey, expiresIn }`。
   - `verifyTaskAttachmentObject`：先 `isOwnedTaskAttachmentKey`，不通过抛 `ErrorCode.InvalidTaskAttachmentKey`（**不得先发请求**）；`requireAttachmentsClient()` → `HeadObjectCommand` → 404 按 `TaskAttachmentNotFound` 抛出；调用 `validateTaskAttachmentMetadata`，失败按映射 `TASK_ATTACHMENT_ERROR_MESSAGE_KEYS = { InvalidTaskAttachmentType: MessageKey.InvalidTaskAttachmentType, TaskAttachmentNotFound: MessageKey.TaskAttachmentNotFound, TaskAttachmentTooLarge: MessageKey.TaskAttachmentTooLarge }` 抛 `BusinessException`；成功返回 `{ contentType, sizeBytes }`。
   - `createTaskAttachmentDownloadUrl`：`requireAttachmentsClient()` → `GetObjectCommand({ Bucket: bucket, Key: objectKey, ResponseContentDisposition: buildTaskAttachmentContentDisposition(originalName) })` → `getSignedUrl(..., { expiresIn: TASK_ATTACHMENT_DOWNLOAD_URL_TTL_SECONDS })` → 返回 `{ url, expiresIn }`。
   - `listTaskAttachmentObjects`、`deleteTaskAttachmentObject`：与现有 `listTaskImages` / `deleteTaskImageObject` 同构，但使用 `requireAttachmentsClient()` / `attachmentsBucket` 与 `TASK_ATTACHMENT_OBJECT_KEY_PREFIX` 前缀；`deleteTaskAttachmentObject` 在未配置附件桶时直接返回 `false`，S3 异常 warn 后返回 `false`。
   - 不修改现有 avatar / task-image 方法及其桶。
5. `error-defaults.ts` 与 `common/i18n/messages.ts`：
   - 状态码：`TaskAttachmentNotFound: 404`、`TaskAttachmentTooLarge: 413`、`TaskAttachmentAlreadyBound: 409`、`TaskAttachmentDeleteForbidden: 403`。
   - `ERROR_CODE_MESSAGE_KEY` 登记 8 个新错误码到对应 `MessageKey`。
   - 文案（zh-CN / en-US）：
     - `storage.error.invalid_task_attachment_type`: `附件类型不支持，仅支持 PDF、TXT、MD、CSV、DOCX、XLSX、PPTX、ZIP` / `Unsupported attachment type. Only PDF, TXT, MD, CSV, DOCX, XLSX, PPTX, and ZIP are allowed`
     - `storage.error.task_attachment_too_large`: `附件大小超过 20MB 限制` / `Attachment size exceeds the 20MB limit`
     - `storage.error.task_attachment_not_found`: `附件不存在` / `Attachment not found`
     - `storage.error.invalid_task_attachment_key`: `附件对象 key 无效` / `Invalid attachment object key`
     - `task.error.too_many_attachments`: `任务最多只能包含 10 个附件` / `A task can contain at most 10 attachments`
     - `task.error.attachment_total_too_large`: `任务附件总大小超过 100MB 限制` / `Total attachment size exceeds the 100MB limit`
     - `task.error.attachment_already_bound`: `该附件已被绑定，请勿重复确认` / `This attachment is already bound`
     - `task.error.attachment_delete_forbidden`: `只有上传者、任务创建者或项目所有者可以删除附件` / `Only the uploader, task creator, or project owner can delete this attachment`

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter @repo/server exec vitest run test/modules/storage/task-attachment-storage.test.ts test/modules/storage/storage.service.test.ts && pnpm --filter @repo/server typecheck`
Expected: PASS；现有 storage/image 测试全部通过。

- [ ] **Step 5: 展示改动，确认后 Commit**

```bash
git add apps/server/src/config/env.ts .env.example .env.production.example docker-compose.dev.yml docs/deployment.md docs/digitalocean-r2-deploy.md apps/server/src/modules/storage/task-attachment-storage.ts apps/server/src/modules/storage/storage.service.ts apps/server/src/common/exceptions/error-defaults.ts apps/server/src/common/i18n/messages.ts apps/server/test/modules/storage/task-attachment-storage.test.ts apps/server/test/modules/storage/storage.service.test.ts
git commit -m "feat(server): 支持私有桶任务附件上传地址、对象校验与短时下载"
```

---

### Task 3: 附件数据表、迁移、仓储与服务

**Files:**

- Create: `packages/db/src/schema/task-attachment.ts`
- Modify: `packages/db/src/schema/index.ts`
- Create: 迁移目录 `packages/db/drizzle/<timestamp>_*/migration.sql`（由 `db:generate` 生成）
- Create: `apps/server/src/modules/tasks/task-attachment.repository.ts`
- Create: `apps/server/src/modules/tasks/task-attachment.service.ts`
- Modify: `apps/server/src/modules/tasks/task.module.ts`（providers 增加 `TaskAttachmentRepository`、`TaskAttachmentService`）
- Test: `apps/server/test/integration/task-attachments.test.ts`

**Interfaces:**

- Consumes: Task 1 常量/类型与 `sanitizeTaskAttachmentFileName`；Task 2 `StorageService` 附件方法；现有 `TaskRepository.findAccessibleById / findAccessibleByIdForUpdate`、`ProjectService.assertMember`、`DatabaseTransactionService.run`。
- Produces:
  - `packages/db` schema 导出 `taskAttachment`（表 `task_attachment`）。
  - `TaskAttachmentRow = typeof schema.taskAttachment.$inferSelect`
  - `CreateTaskAttachmentRecord = { taskId: string; uploaderId: string; objectKey: string; originalName: string; contentType: TaskAttachmentContentType; sizeBytes: number }`
  - `TaskAttachmentRepository`：
    - `constructor(@Inject(DATABASE) db: Database)`
    - `create(input: CreateTaskAttachmentRecord, executor: DbExecutor = this.db): Promise<TaskAttachmentRow>`
    - `listByTask(taskId: string): Promise<TaskAttachmentRow[]>`（`createdAt asc, id asc`）
    - `findByIdInTask(taskId: string, id: string, executor: DbExecutor = this.db): Promise<TaskAttachmentRow | null>`
    - `findByObjectKey(objectKey: string, executor: DbExecutor = this.db): Promise<TaskAttachmentRow | null>`
    - `getTaskUsage(taskId: string, executor: DbExecutor = this.db): Promise<{ count: number; totalBytes: number }>`
    - `deleteByIdInTask(taskId: string, id: string, executor: DbExecutor = this.db): Promise<boolean>`
    - `listObjectKeysByTask(taskId: string, executor: DbExecutor = this.db): Promise<string[]>`
  - `TaskAttachmentService`（构造参数顺序固定：`repository, taskRepository, projectService, storage, transactions`）：
    - `createUploadUrl(userId: string, taskId: string, input: TaskAttachmentUploadRequest): Promise<TaskAttachmentUploadUrlDto>`
    - `confirmUpload(userId: string, taskId: string, input: ConfirmTaskAttachmentUploadInput): Promise<TaskAttachmentDto>`
    - `list(userId: string, taskId: string): Promise<TaskAttachmentDto[]>`
    - `createDownloadUrl(userId: string, taskId: string, attachmentId: string): Promise<TaskAttachmentDownloadUrlDto>`
    - `remove(userId: string, taskId: string, attachmentId: string): Promise<void>`

- [ ] **Step 1: 编写失败集成测试**

`apps/server/test/integration/task-attachments.test.ts`（结构参照 `apps/server/test/integration/tasks.test.ts`；使用独立测试库 scope `taskattachments`）：

```ts
import { fileURLToPath } from 'node:url'
import { createDatabase, schema } from '@repo/db'
import {
  ErrorCode,
  MessageKey,
  TASK_ATTACHMENT_MAX_BYTES,
  TASK_ATTACHMENT_MAX_COUNT,
  TASK_ATTACHMENT_MAX_TOTAL_BYTES,
  type TaskAttachmentContentType,
} from '@repo/shared'
import { eq, sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../../src/common/exceptions/business.exception.js'
import { ActivityRepository } from '../../src/modules/activities/activity.repository.js'
import { CacheService } from '../../src/modules/cache/cache.service.js'
import { SingleflightService } from '../../src/modules/cache/singleflight.service.js'
import { TaskCacheService } from '../../src/modules/cache/task-cache.service.js'
import { DatabaseTransactionService } from '../../src/modules/database/database-transaction.service.js'
import { IdempotencyRepository } from '../../src/modules/idempotency/idempotency.repository.js'
import { IdempotencyService } from '../../src/modules/idempotency/idempotency.service.js'
import { ProjectRepository } from '../../src/modules/projects/project.repository.js'
import { ProjectService } from '../../src/modules/projects/project.service.js'
import { ProjectMemberRepository } from '../../src/modules/projects/project-member.repository.js'
import type { RedisService } from '../../src/modules/redis/redis.service.js'
import type { StorageService } from '../../src/modules/storage/storage.service.js'
import { buildTaskAttachmentObjectKey } from '../../src/modules/storage/task-attachment-storage.js'
import { TaskAttachmentRepository } from '../../src/modules/tasks/task-attachment.repository.js'
import { TaskAttachmentService } from '../../src/modules/tasks/task-attachment.service.js'
import { TaskRepository } from '../../src/modules/tasks/task.repository.js'
import {
  dropScopedTestDatabase,
  loadScopedTestDatabaseUrl,
  recreateScopedTestDatabase,
} from './helpers.js'

const databaseUrl = loadScopedTestDatabaseUrl('taskattachments')
const { db, pool } = createDatabase(databaseUrl)
const activityRepository = new ActivityRepository(db)
const disabledTaskCache = new TaskCacheService(
  new CacheService(
    { enabled: false, getClient: () => null } as unknown as RedisService,
    new SingleflightService(),
  ),
)
const transactions = new DatabaseTransactionService(db)
const idempotencyService = new IdempotencyService(new IdempotencyRepository(db), transactions)

let seq = 0
const objects = new Map<string, { contentType: TaskAttachmentContentType; sizeBytes: number }>()
const deletedKeys: string[] = []
const storage = {
  isAttachmentsEnabled: vi.fn(() => true),
  createTaskAttachmentUploadUrl: vi.fn(
    async (taskId: string, uploaderId: string, contentType: TaskAttachmentContentType) => {
      const objectKey = buildTaskAttachmentObjectKey(taskId, uploaderId, `id-${++seq}`, contentType)
      objects.set(objectKey, { contentType, sizeBytes: 1024 })
      return { uploadUrl: `https://upload.test/${objectKey}`, objectKey, expiresIn: 300 }
    },
  ),
  verifyTaskAttachmentObject: vi.fn(
    async (_taskId: string, _uploaderId: string, objectKey: string) => {
      const object = objects.get(objectKey)
      if (!object) {
        throw new BusinessException(
          ErrorCode.TaskAttachmentNotFound,
          MessageKey.TaskAttachmentNotFound,
        )
      }
      return object
    },
  ),
  createTaskAttachmentDownloadUrl: vi.fn(async (objectKey: string, originalName: string) => ({
    url: `https://download.test/${objectKey}?name=${encodeURIComponent(originalName)}`,
    expiresIn: 300,
  })),
  deleteTaskAttachmentObject: vi.fn(async (objectKey: string) => {
    deletedKeys.push(objectKey)
    return true
  }),
} as unknown as StorageService

const projectService = new ProjectService(
  new ProjectRepository(db),
  new ProjectMemberRepository(db),
  activityRepository,
  disabledTaskCache,
  transactions,
  idempotencyService,
  storage,
)
const taskRepository = new TaskRepository(db)
const attachmentRepository = new TaskAttachmentRepository(db)
const service = new TaskAttachmentService(
  attachmentRepository,
  taskRepository,
  projectService,
  storage,
  transactions,
)

async function insertTask(id: string, userId: string, projectId: string | null = null) {
  await db.insert(schema.task).values({ id, userId, projectId, title: `任务 ${id}` })
}

async function insertProject(projectId: string) {
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: 'u1', name: `项目 ${projectId}` })
  await db.insert(schema.projectMember).values([
    { projectId, userId: 'u1', role: 'owner' },
    { projectId, userId: 'u2', role: 'member' },
    { projectId, userId: 'u3', role: 'member' },
  ])
}

async function prepareUpload(
  taskId: string,
  userId: string,
  contentType: TaskAttachmentContentType = 'application/pdf',
  originalName = 'report.pdf',
  sizeBytes = 1024,
) {
  const created = await service.createUploadUrl(userId, taskId, { contentType, sizeBytes })
  objects.set(created.objectKey, { contentType, sizeBytes })
  return created.objectKey
}

async function upload(
  taskId: string,
  userId: string,
  contentType: TaskAttachmentContentType = 'application/pdf',
  originalName = 'report.pdf',
  sizeBytes = 1024,
) {
  const objectKey = await prepareUpload(taskId, userId, contentType, originalName, sizeBytes)
  return service.confirmUpload(userId, taskId, { objectKey, originalName })
}

beforeAll(async () => {
  await recreateScopedTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

beforeEach(async () => {
  objects.clear()
  deletedKeys.length = 0
  seq = 0
  vi.clearAllMocks()
  await db.execute(
    sql`TRUNCATE TABLE "task_attachment", "task", "project_member", "project", "user" RESTART IDENTITY CASCADE`,
  )
  await db.insert(schema.user).values([
    { id: 'u1', name: 'User 1', email: 'u1@example.com' },
    { id: 'u2', name: 'User 2', email: 'u2@example.com' },
    { id: 'u3', name: 'User 3', email: 'u3@example.com' },
  ])
})

afterAll(async () => {
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('TaskAttachmentService 集成', () => {
  it('上传确认、列表、下载地址与跨用户隔离', async () => {
    await insertTask('t1', 'u1')
    const dto = await upload('t1', 'u1', 'application/pdf', ' 需求文档.pdf ')
    expect(dto).toMatchObject({
      taskId: 't1',
      uploaderId: 'u1',
      originalName: '需求文档.pdf',
      contentType: 'application/pdf',
      sizeBytes: 1024,
      canDelete: true,
    })
    expect(dto.createdAt).toMatch(/Z$/)

    await expect(service.list('u1', 't1')).resolves.toHaveLength(1)
    await expect(service.list('u2', 't1')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      messageKey: 'task.error.not_found',
    })
    await expect(
      service.createUploadUrl('u2', 't1', { contentType: 'application/pdf', sizeBytes: 1 }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(service.createDownloadUrl('u2', 't1', dto.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })

    const download = await service.createDownloadUrl('u1', 't1', dto.id)
    expect(download.expiresIn).toBe(300)
    expect(storage.createTaskAttachmentDownloadUrl).toHaveBeenCalledWith(
      expect.stringMatching(/^task-attachments\/t1\/u1\//),
      '需求文档.pdf',
    )
    await expect(service.createDownloadUrl('u1', 't1', 'missing')).rejects.toMatchObject({
      code: 'TASK_ATTACHMENT_NOT_FOUND',
    })
  })

  it('数量上限 10：第 10 个允许，第 11 个在 upload-url 与 confirm 均被拒绝', async () => {
    await insertTask('t2', 'u1')
    for (let i = 0; i < TASK_ATTACHMENT_MAX_COUNT; i += 1) {
      await upload('t2', 'u1')
    }
    await expect(
      service.createUploadUrl('u1', 't2', { contentType: 'application/pdf', sizeBytes: 1 }),
    ).rejects.toMatchObject({ code: 'TOO_MANY_TASK_ATTACHMENTS' })

    const extraKey = buildTaskAttachmentObjectKey('t2', 'u1', 'id-extra', 'application/pdf')
    objects.set(extraKey, { contentType: 'application/pdf', sizeBytes: 1024 })
    await expect(
      service.confirmUpload('u1', 't2', { objectKey: extraKey, originalName: 'extra.pdf' }),
    ).rejects.toMatchObject({ code: 'TOO_MANY_TASK_ATTACHMENTS' })
    await expect(attachmentRepository.listByTask('t2')).resolves.toHaveLength(
      TASK_ATTACHMENT_MAX_COUNT,
    )
  })
})
```

> 接续同一测试文件编写其余必须覆盖的用例：

```ts
it('总大小上限 100MB：5 个 20MB 允许，再上传 1 字节拒绝', async () => {
  await insertTask('t3', 'u1')
  for (let i = 0; i < 5; i += 1) {
    await upload('t3', 'u1', 'application/pdf', `f${i}.pdf`, TASK_ATTACHMENT_MAX_BYTES)
  }
  await expect(
    service.createUploadUrl('u1', 't3', { contentType: 'application/pdf', sizeBytes: 1 }),
  ).rejects.toMatchObject({ code: 'TASK_ATTACHMENT_TOTAL_TOO_LARGE' })
  const extraKey = buildTaskAttachmentObjectKey('t3', 'u1', 'id-extra', 'application/pdf')
  objects.set(extraKey, { contentType: 'application/pdf', sizeBytes: 1 })
  await expect(
    service.confirmUpload('u1', 't3', { objectKey: extraKey, originalName: 'extra.pdf' }),
  ).rejects.toMatchObject({ code: 'TASK_ATTACHMENT_TOTAL_TOO_LARGE' })
})

it('同一 objectKey 重复确认返回 ALREADY_BOUND 且只保留一行', async () => {
  await insertTask('t4', 'u1')
  const objectKey = await prepareUpload('t4', 'u1')
  await service.confirmUpload('u1', 't4', { objectKey, originalName: 'a.pdf' })
  await expect(
    service.confirmUpload('u1', 't4', { objectKey, originalName: 'b.pdf' }),
  ).rejects.toMatchObject({ code: 'TASK_ATTACHMENT_ALREADY_BOUND' })
  await expect(attachmentRepository.listByTask('t4')).resolves.toHaveLength(1)
})

it('项目任务删除权限：上传者/任务创建者/项目所有者可删，普通成员不可删', async () => {
  await insertProject('p1')
  await insertTask('t5', 'u1', 'p1')
  const byU2 = await upload('t5', 'u2', 'application/pdf', 'u2.pdf')
  const byU3 = await upload('t5', 'u3', 'application/zip', 'u3.zip')

  const listForU3 = await service.list('u3', 't5')
  expect(listForU3.find((item) => item.id === byU2.id)?.canDelete).toBe(false)
  expect(listForU3.find((item) => item.id === byU3.id)?.canDelete).toBe(true)
  const listForU1 = await service.list('u1', 't5')
  expect(listForU1.every((item) => item.canDelete)).toBe(true)

  await expect(service.remove('u3', 't5', byU2.id)).rejects.toMatchObject({
    code: 'TASK_ATTACHMENT_DELETE_FORBIDDEN',
  })
  await expect(attachmentRepository.findByIdInTask('t5', byU2.id)).resolves.toMatchObject({
    id: byU2.id,
  })

  await service.remove('u2', 't5', byU2.id)
  await expect(service.remove('u1', 't5', byU3.id)).resolves.toBeUndefined()
  expect(deletedKeys).toHaveLength(2)
  await expect(attachmentRepository.listByTask('t5')).resolves.toHaveLength(0)
})

it('并发确认在第 10 个临界点只成功一个', async () => {
  await insertTask('t6', 'u1')
  for (let i = 0; i < TASK_ATTACHMENT_MAX_COUNT - 1; i += 1) {
    await upload('t6', 'u1')
  }
  const keyA = await prepareUpload('t6', 'u1')
  const keyB = await prepareUpload('t6', 'u1')
  const results = await Promise.allSettled([
    service.confirmUpload('u1', 't6', { objectKey: keyA, originalName: 'a.pdf' }),
    service.confirmUpload('u1', 't6', { objectKey: keyB, originalName: 'b.pdf' }),
  ])
  expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(1)
  const rejected = results.find((item) => item.status === 'rejected')
  expect(rejected).toMatchObject({
    status: 'rejected',
    reason: { code: 'TOO_MANY_TASK_ATTACHMENTS' },
  })
  await expect(attachmentRepository.listByTask('t6')).resolves.toHaveLength(
    TASK_ATTACHMENT_MAX_COUNT,
  )
})

it('删除上传者账号后附件行级联清理', async () => {
  await insertTask('t7', 'u1')
  await upload('t7', 'u1')
  await db.delete(schema.user).where(eq(schema.user.id, 'u1'))
  await expect(attachmentRepository.listByTask('t7')).resolves.toHaveLength(0)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/integration/task-attachments.test.ts`
Expected: FAIL，模块 `task-attachment.repository.ts` / `task-attachment.service.ts` 缺失或表 `task_attachment` 不存在。

- [ ] **Step 3: 建表、迁移、仓储与服务**

1. `packages/db/src/schema/task-attachment.ts`：

```ts
import { sql } from 'drizzle-orm'
import { check, index, integer, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'
import { user } from './auth.js'
import { task } from './task.js'

export const taskAttachment = pgTable(
  'task_attachment',
  {
    id: text('id').primaryKey().default(sql`uuidv7()`),
    taskId: text('task_id')
      .notNull()
      .references(() => task.id, { onDelete: 'cascade' }),
    uploaderId: text('uploader_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    objectKey: text('object_key').notNull(),
    originalName: text('original_name').notNull(),
    contentType: text('content_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('task_attachment_object_key_unique_idx').on(table.objectKey),
    index('task_attachment_task_id_created_at_idx').on(table.taskId, table.createdAt),
    check('task_attachment_size_positive', sql`${table.sizeBytes} > 0`),
  ],
)
```

`packages/db/src/schema/index.ts` 追加 `export * from './task-attachment.js'`；运行 `pnpm --filter @repo/db db:generate` 生成迁移并审查 SQL 包含表、唯一索引、普通索引、check 与两条 `ON DELETE CASCADE` 外键。

2. `TaskAttachmentRepository`：方法签名见 Interfaces；`create` 使用 `insert(...).values(input).returning()`，无返回行时抛 `Error('附件创建未返回记录')`；`listByTask` 按 `asc(createdAt), asc(id)`；`getTaskUsage` 用 `select({ count: sql<number>'count(*)::int', totalBytes: sql<string>'coalesce(sum(size_bytes), 0)::bigint' })` 并 `Number()` 转换返回 `{ count, totalBytes }`；`deleteByIdInTask` 以 `and(eq(taskId), eq(id))` 删除并 `.returning({ id })`；`listObjectKeysByTask` 返回去重前的全部 `objectKey` 数组。

3. `TaskAttachmentService`：
   - 私有 `taskNotFound()`：`new BusinessException(ErrorCode.NotFound, MessageKey.TaskNotFound)`；`assertTaskAccessible(userId, taskId, executor?)` 调用 `taskRepository.findAccessibleById`，null 则抛 `taskNotFound()`。
   - 私有 `assertUsageWithinLimits(usage, incomingBytes)`：`usage.count >= TASK_ATTACHMENT_MAX_COUNT` → `BusinessException(ErrorCode.TooManyTaskAttachments, MessageKey.TooManyTaskAttachments)`；`usage.totalBytes + incomingBytes > TASK_ATTACHMENT_MAX_TOTAL_BYTES` → `BusinessException(ErrorCode.TaskAttachmentTotalTooLarge, MessageKey.TaskAttachmentTotalTooLarge)`（`>=`/`>` 严格按此，恰好 10 个与恰好 100MB 必须通过）。
   - `createUploadUrl`：`assertTaskAccessible` → `getTaskUsage` → `assertUsageWithinLimits(usage, input.sizeBytes)` → `storage.createTaskAttachmentUploadUrl(taskId, userId, input.contentType)`。
   - `confirmUpload`：`assertTaskAccessible` → `storage.verifyTaskAttachmentObject(taskId, userId, input.objectKey)`（先外部 HEAD；key 归属校验在存储层内先于 HEAD）→ `sanitizeTaskAttachmentFileName(input.originalName)` → `transactions.run(tx => ...)`：`taskRepository.findAccessibleByIdForUpdate`（null → `taskNotFound()`）→ `repository.findByObjectKey(objectKey, tx)` 命中 → `BusinessException(ErrorCode.TaskAttachmentAlreadyBound, MessageKey.TaskAttachmentAlreadyBound)` → `repository.getTaskUsage(taskId, tx)` + `assertUsageWithinLimits(usage, verified.sizeBytes)` → `repository.create({ taskId, uploaderId: userId, objectKey: input.objectKey, originalName, contentType: verified.contentType, sizeBytes: verified.sizeBytes }, tx)` → 返回 `toTaskAttachmentDto(row, true)`。
   - `list`：`const task = await assertTaskAccessible(userId, taskId)`；`const canDeleteAll = task.userId === userId || (task.projectId !== null && (await projectService.assertMember(task.projectId, userId)) === 'owner')`；`repository.listByTask(taskId)` 映射 `toTaskAttachmentDto(row, canDeleteAll || row.uploaderId === userId)`。
   - `createDownloadUrl`：`assertTaskAccessible` → `repository.findByIdInTask(taskId, attachmentId)`，null → `BusinessException(ErrorCode.TaskAttachmentNotFound, MessageKey.TaskAttachmentNotFound)` → `storage.createTaskAttachmentDownloadUrl(row.objectKey, row.originalName)`。
   - `remove`：`const task = await assertTaskAccessible`；`const row = await repository.findByIdInTask(taskId, attachmentId)`，null → `TaskAttachmentNotFound`；`assertCanDelete(task, row, userId)`（允许条件：`row.uploaderId === userId || task.userId === userId || (task.projectId !== null && (await projectService.assertMember(task.projectId, userId)) === 'owner')`，否则抛 `BusinessException(ErrorCode.TaskAttachmentDeleteForbidden, MessageKey.TaskAttachmentDeleteForbidden)`）；`repository.deleteByIdInTask(taskId, attachmentId)`（单条 DELETE 自带原子性，无需包事务），返回 false 抛 `TaskAttachmentNotFound`；随后 `await storage.deleteTaskAttachmentObject(row.objectKey)`（返回值忽略）。
   - `toTaskAttachmentDto(row, canDelete): TaskAttachmentDto`：`createdAt: row.createdAt.toISOString()`，不输出 `objectKey`。
4. `task.module.ts` providers 追加 `TaskAttachmentRepository`、`TaskAttachmentService`。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter @repo/server exec vitest run test/integration/task-attachments.test.ts && pnpm --filter @repo/server typecheck`
Expected: PASS，全部用例通过。

- [ ] **Step 5: 展示改动，确认后 Commit**

```bash
git add packages/db/src/schema/task-attachment.ts packages/db/src/schema/index.ts packages/db/drizzle apps/server/src/modules/tasks/task-attachment.repository.ts apps/server/src/modules/tasks/task-attachment.service.ts apps/server/src/modules/tasks/task.module.ts apps/server/test/integration/task-attachments.test.ts
git commit -m "feat(server): 新增任务附件表、仓储与附件服务"
```

---

### Task 4: 任务附件接口与任务删除清理

**Files:**

- Create: `apps/server/src/modules/tasks/task-attachment.controller.ts`
- Modify: `apps/server/src/modules/tasks/task.module.ts`（controllers 增加 `TaskAttachmentController`）
- Modify: `apps/server/src/modules/tasks/task.service.ts`（构造函数末尾追加两个依赖 + 删除任务清理对象）
- Modify: `apps/server/test/helpers/storage-stub.ts`
- Modify: `apps/server/test/modules/tasks/task.service.test.ts`
- Modify: `apps/server/test/integration/task-attachments.test.ts`（新增任务删除清理用例）
- Modify: `apps/server/test/integration/task-cache.test.ts`、`notifications.test.ts`、`projects.test.ts`、`tasks.test.ts`、`notification-outbox.test.ts`（全部 `new TaskService(...)` 调用点）
- Test: `apps/server/test/modules/tasks/task-attachment.controller.test.ts`

**Interfaces:**

- Consumes: Task 3 的 `TaskAttachmentService` 五个方法、`TaskAttachmentRepository.listObjectKeysByTask`、`StorageService.deleteTaskAttachmentObject`。
- Produces:
  - `TaskAttachmentController`（`@Controller('tasks/:taskId/attachments')`、`@UseGuards(AuthGuard)`）：
    - `createUploadUrl(@CurrentUser() user, @Param('taskId') taskId: string, @ZodBody(taskAttachmentUploadRequestSchema) body: TaskAttachmentUploadRequest): Promise<TaskAttachmentUploadUrlDto>` — `POST upload-url`，`RateLimitGuard` + `@RateLimit({ name: 'task-attachment-upload-url', limit: 30, windowMs: 60_000 })`
    - `confirmUpload(@CurrentUser() user, @Param('taskId') taskId, @ZodBody(confirmTaskAttachmentUploadSchema) body: ConfirmTaskAttachmentUploadInput): Promise<TaskAttachmentDto>` — `POST ''`，`RateLimitGuard` + `@RateLimit({ name: 'task-attachment-confirm', limit: 60, windowMs: 60_000 })`
    - `list(@CurrentUser() user, @Param('taskId') taskId): Promise<TaskAttachmentDto[]>` — `GET ''`
    - `createDownloadUrl(@CurrentUser() user, @Param('taskId') taskId, @Param('attachmentId') attachmentId): Promise<TaskAttachmentDownloadUrlDto>` — `GET ':attachmentId/download-url'`，`RateLimitGuard` + `@RateLimit({ name: 'task-attachment-download-url', limit: 120, windowMs: 60_000 })`
    - `remove(@CurrentUser() user, @Param('taskId') taskId, @Param('attachmentId') attachmentId): Promise<null>` — `DELETE ':attachmentId'`；调用 `service.remove(...)` 后返回 `null`
  - `TaskService` 构造函数顺序变为：`repository, projectService, activityRepository, taskCache, transactions, idempotency, outbox, attachmentRepository, storage`；`remove(userId, id)` 在事务内 `listObjectKeysByTask(id, tx)` 收集 key，事务提交与缓存失效后逐个调用 `storage.deleteTaskAttachmentObject(key)`（对象删除失败不影响方法成功）。

- [ ] **Step 1: 编写失败测试**

`apps/server/test/modules/tasks/task-attachment.controller.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest'
import type { SessionUser } from '../../../src/modules/auth/auth.service.js'
import { TaskAttachmentController } from '../../../src/modules/tasks/task-attachment.controller.js'
import type { TaskAttachmentService } from '../../../src/modules/tasks/task-attachment.service.js'

const user: SessionUser = { id: 'u1', email: 'u1@example.com', isAdmin: false }

describe('TaskAttachmentController', () => {
  it('把当前用户、taskId 与请求体透传给服务，删除返回 null', async () => {
    const service = {
      createUploadUrl: vi.fn(),
      confirmUpload: vi.fn(),
      list: vi.fn(),
      createDownloadUrl: vi.fn(),
      remove: vi.fn(),
    }
    const controller = new TaskAttachmentController(service as unknown as TaskAttachmentService)
    const upload = {
      uploadUrl: 'https://upload.test',
      objectKey: 'task-attachments/t1/u1/a.pdf',
      expiresIn: 300,
    }
    const dto = {
      id: 'a1',
      taskId: 't1',
      uploaderId: 'u1',
      originalName: 'a.pdf',
      contentType: 'application/pdf' as const,
      sizeBytes: 1024,
      createdAt: '2027-01-01T00:00:00.000Z',
      canDelete: true,
    }
    service.createUploadUrl.mockResolvedValue(upload)
    service.confirmUpload.mockResolvedValue(dto)
    service.list.mockResolvedValue([dto])
    service.createDownloadUrl.mockResolvedValue({ url: 'https://download.test', expiresIn: 300 })
    service.remove.mockResolvedValue(undefined)

    await expect(
      controller.createUploadUrl(user, 't1', { contentType: 'application/pdf', sizeBytes: 1024 }),
    ).resolves.toEqual(upload)
    expect(service.createUploadUrl).toHaveBeenCalledWith('u1', 't1', {
      contentType: 'application/pdf',
      sizeBytes: 1024,
    })

    await expect(
      controller.confirmUpload(user, 't1', {
        objectKey: 'task-attachments/t1/u1/a.pdf',
        originalName: 'a.pdf',
      }),
    ).resolves.toEqual(dto)
    expect(service.confirmUpload).toHaveBeenCalledWith('u1', 't1', {
      objectKey: 'task-attachments/t1/u1/a.pdf',
      originalName: 'a.pdf',
    })

    await expect(controller.list(user, 't1')).resolves.toEqual([dto])
    expect(service.list).toHaveBeenCalledWith('u1', 't1')

    await expect(controller.createDownloadUrl(user, 't1', 'a1')).resolves.toEqual({
      url: 'https://download.test',
      expiresIn: 300,
    })
    expect(service.createDownloadUrl).toHaveBeenCalledWith('u1', 't1', 'a1')

    await expect(controller.remove(user, 't1', 'a1')).resolves.toBeNull()
    expect(service.remove).toHaveBeenCalledWith('u1', 't1', 'a1')
  })
})
```

在 `apps/server/test/integration/task-attachments.test.ts` 追加任务删除清理用例（引入 `TaskAttachmentRepository` 已有，再引入 `TaskService` 与 `ActivityRepository` 已有、`NotificationOutboxService` 类型 stub）：

```ts
it('删除任务后级联删附件行并尽力删除对象', async () => {
  await insertTask('t-del', 'u1')
  const first = await upload('t-del', 'u1', 'application/pdf', 'a.pdf')
  await upload('t-del', 'u1', 'application/zip', 'b.zip')
  const outbox = {
    stage: async () => 'outbox-id',
    publish: async () => undefined,
  } as unknown as NotificationOutboxService
  const taskService = new TaskService(
    taskRepository,
    projectService,
    activityRepository,
    disabledTaskCache,
    transactions,
    idempotencyService,
    outbox,
    attachmentRepository,
    storage,
  )
  await taskService.remove('u1', 't-del')
  await expect(db.select().from(schema.taskAttachment)).resolves.toEqual([])
  expect(deletedKeys).toHaveLength(2)
  await expect(service.list('u1', 't-del')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  expect(first.id).toBeTruthy()
})
```

> 同时修改 `storageStub`（`apps/server/test/helpers/storage-stub.ts`）新增 `deleteTaskAttachmentObject: async () => true`；更新上述引用的 5 个集成测试文件中所有 `new TaskService(...)` 追加参数 `new TaskAttachmentRepository(db), storageStub`（含 `tasks.test.ts` 的 `failingService` 两处）。`task.service.test.ts` 追加 mock `listObjectKeysByTask` 与 `deleteTaskAttachmentObject`，并在 `beforeEach` 中设置 `listObjectKeysByTaskMock.mockReset().mockResolvedValue([])` 与 `deleteTaskAttachmentObjectMock.mockReset().mockResolvedValue(true)` 以保证现有 `remove` 用例通过；新增「删除任务后尽力删除附件对象」单测（`listObjectKeysByTaskMock.mockResolvedValue(['task-attachments/t1/u1/a.pdf'])` 时断言 `deleteTaskAttachmentObject` 以该 key 调用）。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/tasks/task-attachment.controller.test.ts test/modules/tasks/task.service.test.ts`
Expected: FAIL，控制器模块不存在 / `TaskService` 删除未调用附件对象清理。

- [ ] **Step 3: 实现控制器、模块装配与任务删除清理**

1. `TaskAttachmentController` 按 Interfaces 装饰器与方法实现；`@Post()` 路由方法路径留空，`@Delete(':attachmentId')` 调用服务后返回 `null`；不在这里做权限/限额判断，全部委托 `TaskAttachmentService`。
2. `task.module.ts` controllers 增加 `TaskAttachmentController`。
3. `TaskService`：
   - 构造函数末尾追加 `private readonly attachmentRepository: TaskAttachmentRepository, private readonly storage: StorageService`（导入对应模块；`StorageModule` 为全局模块，无需在 `TaskModule` imports 中添加）。
   - `remove` 事务回调在 `findAccessibleById` 之后、`deleteAccessible` 之前收集 `const attachmentKeys = await this.attachmentRepository.listObjectKeysByTask(id, tx)`，并把 `{ current, attachmentKeys }` 作为事务返回值；事务后完成 `invalidateTaskCaches`，再 `for (const key of attachmentKeys) await this.storage.deleteTaskAttachmentObject(key)`。
4. 同步更新所有调用点与 `storageStub`（见 Step 1 说明）。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter @repo/server exec vitest run test/modules/tasks test/modules/storage test/integration/task-attachments.test.ts test/integration/tasks.test.ts test/integration/projects.test.ts test/integration/task-cache.test.ts test/integration/notifications.test.ts test/integration/notification-outbox.test.ts && pnpm --filter @repo/server typecheck`
Expected: PASS（集成测试需本地测试 Postgres/Redis 可用，与现有测试前置一致）。

- [ ] **Step 5: 展示改动，确认后 Commit**

```bash
git add apps/server/src/modules/tasks/task-attachment.controller.ts apps/server/src/modules/tasks/task.module.ts apps/server/src/modules/tasks/task.service.ts apps/server/test/helpers/storage-stub.ts apps/server/test/modules/tasks/task-attachment.controller.test.ts apps/server/test/modules/tasks/task.service.test.ts apps/server/test/integration/task-attachments.test.ts apps/server/test/integration/task-cache.test.ts apps/server/test/integration/notifications.test.ts apps/server/test/integration/projects.test.ts apps/server/test/integration/tasks.test.ts apps/server/test/integration/notification-outbox.test.ts
git commit -m "feat(server): 新增任务附件接口并在删除任务时清理附件对象"
```

---

### Task 5: 孤儿附件定时清理 Job

**Files:**

- Create: `apps/server/src/modules/schedules/task-attachment-cleanup/task-attachment-cleanup.repository.ts`
- Create: `apps/server/src/modules/schedules/task-attachment-cleanup/task-attachment-cleanup.service.ts`
- Modify: `apps/server/src/modules/schedules/schedule.constants.ts`
- Modify: `apps/server/src/modules/schedules/job-scheduler.service.ts`
- Modify: `apps/server/src/modules/schedules/schedule-queue.module.ts`
- Modify: `apps/server/src/modules/schedules/schedule.processor.ts`
- Test: `apps/server/test/modules/schedules/task-attachment-cleanup.service.test.ts`
- Test: `apps/server/test/modules/schedules/job-scheduler.service.test.ts`、`schedule.processor.test.ts`、`apps/server/test/integration/scheduled-jobs.test.ts`

**Interfaces:**

- Consumes: Task 2 `StorageService.isAttachmentsEnabled / listTaskAttachmentObjects / deleteTaskAttachmentObject`；Task 3 表 `schema.taskAttachment`。
- Produces:
  - `TaskAttachmentCleanupRepository.listObjectKeys(): Promise<string[]>`
  - `TaskAttachmentCleanupService.run(now: Date): Promise<{ scanned: number; deleted: number }>`
  - `SCHEDULE_JOB_NAMES.TaskAttachmentCleanup = 'task-attachment-cleanup'`、`SCHEDULER_IDS.TaskAttachmentCleanup = 'task-attachment-cleanup-scheduler'`、`TASK_ATTACHMENT_CLEANUP_PATTERN = '30 4 * * *'`、`TASK_ATTACHMENT_CLEANUP_TIMEOUT_MS = 60_000`、`TASK_ATTACHMENT_ORPHAN_RETENTION_MS = DAY_MS`（24 小时）
  - `ScheduleProcessor` 构造参数在 `taskImageCleanup` 之后、`outbox` 之前插入 `taskAttachmentCleanup: TaskAttachmentCleanupService`。

- [ ] **Step 1: 编写失败测试**

`apps/server/test/modules/schedules/task-attachment-cleanup.service.test.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TaskAttachmentCleanupRepository } from '../../../src/modules/schedules/task-attachment-cleanup/task-attachment-cleanup.repository.js'
import { TaskAttachmentCleanupService } from '../../../src/modules/schedules/task-attachment-cleanup/task-attachment-cleanup.service.js'
import type { StorageService } from '../../../src/modules/storage/storage.service.js'

const listObjectKeys = vi.fn()
const isAttachmentsEnabled = vi.fn()
const listTaskAttachmentObjects = vi.fn()
const deleteTaskAttachmentObject = vi.fn()

const repository = { listObjectKeys } as unknown as TaskAttachmentCleanupRepository
const storage = {
  isAttachmentsEnabled,
  listTaskAttachmentObjects,
  deleteTaskAttachmentObject,
} as unknown as StorageService
const service = new TaskAttachmentCleanupService(repository, storage)

const now = new Date('2027-01-02T12:00:00.000Z')
const oldDate = new Date(now.getTime() - 25 * 3_600_000)
const freshDate = new Date(now.getTime() - 23 * 3_600_000)

beforeEach(() => {
  listObjectKeys.mockReset().mockResolvedValue([])
  isAttachmentsEnabled.mockReset().mockReturnValue(true)
  listTaskAttachmentObjects.mockReset().mockResolvedValue([])
  deleteTaskAttachmentObject.mockReset().mockResolvedValue(true)
})

describe('TaskAttachmentCleanupService', () => {
  it('只删除超过 24 小时且未被 task_attachment 引用的对象', async () => {
    listObjectKeys.mockResolvedValue(['task-attachments/t1/u1/keep.pdf'])
    listTaskAttachmentObjects.mockResolvedValue([
      { key: 'task-attachments/t1/u1/keep.pdf', lastModified: oldDate },
      { key: 'task-attachments/t1/u1/orphan-old.pdf', lastModified: oldDate },
      { key: 'task-attachments/t1/u1/orphan-fresh.pdf', lastModified: freshDate },
    ])

    await expect(service.run(now)).resolves.toEqual({ scanned: 3, deleted: 1 })
    expect(deleteTaskAttachmentObject).toHaveBeenCalledTimes(1)
    expect(deleteTaskAttachmentObject).toHaveBeenCalledWith('task-attachments/t1/u1/orphan-old.pdf')
  })

  it('私有桶未配置时直接跳过，不列举对象', async () => {
    isAttachmentsEnabled.mockReturnValue(false)
    await expect(service.run(now)).resolves.toEqual({ scanned: 0, deleted: 0 })
    expect(listTaskAttachmentObjects).not.toHaveBeenCalled()
    expect(deleteTaskAttachmentObject).not.toHaveBeenCalled()
  })
})
```

更新既有测试：

- `job-scheduler.service.test.ts`：标题改“六个调度器”，调用次数 10→12，`expected` 在 `TaskImageCleanup` 后追加 `[SCHEDULER_IDS.TaskAttachmentCleanup, { pattern: TASK_ATTACHMENT_CLEANUP_PATTERN, tz: DAILY_SUMMARY_TZ }, { name: SCHEDULE_JOB_NAMES.TaskAttachmentCleanup, opts: DEFAULT_JOB_OPTIONS }]`。
- `schedule.processor.test.ts`：新增 `taskAttachmentCleanupRunMock`，两处 `new ScheduleProcessor(...)` 构造在 `taskImageCleanupRunMock` 后插入 `{ run: taskAttachmentCleanupRunMock } as unknown as TaskAttachmentCleanupService`；`beforeEach` 重置并 resolve `{ scanned: 0, deleted: 0 }`；新增用例 `task-attachment-cleanup 调用孤儿附件清理服务一次`（断言调用一次、参数为 Date、其他服务未被调用）。
- `scheduled-jobs.test.ts`：调度器数量 5→6、keys 列表加入 `SCHEDULER_IDS.TaskAttachmentCleanup`；新增集成用例：插入任务与 `task_attachment` 行（引用 `keep.pdf`），fake storage 返回 `isAttachmentsEnabled: () => true`、`listTaskAttachmentObjects`（keep old、orphan-old、fresh）与 `deleteTaskAttachmentObject`，断言返回 `{ scanned: 3, deleted: 1 }` 且仅删 orphan-old。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/schedules/task-attachment-cleanup.service.test.ts test/modules/schedules/job-scheduler.service.test.ts test/modules/schedules/schedule.processor.test.ts`
Expected: FAIL，清理服务模块与常量不存在。

- [ ] **Step 3: 实现清理 Job 并注册调度**

1. `task-attachment-cleanup.repository.ts`：注入 `DATABASE`，`listObjectKeys()` 执行 `select({ objectKey: schema.taskAttachment.objectKey }).from(schema.taskAttachment)` 并返回映射后的字符串数组。
2. `task-attachment-cleanup.service.ts`：`run(now)` 逻辑与 `TaskImageCleanupService` 同构：`!storage.isAttachmentsEnabled()` 返回 `{ scanned: 0, deleted: 0 }`；`referenced = new Set(await repository.listObjectKeys())`；`cutoff = now.getTime() - TASK_ATTACHMENT_ORPHAN_RETENTION_MS`；遍历 `storage.listTaskAttachmentObjects()`，跳过 `lastModified >= cutoff` 或 `referenced.has(key)`，其余 `await storage.deleteTaskAttachmentObject(key)` 成功则 `deleted += 1`；返回 `{ scanned: objects.length, deleted }`。
3. `schedule.constants.ts` 追加 Interfaces 中 5 个常量；`job-scheduler.service.ts` 在 `TaskImageCleanup` 注册之后追加 `upsertJobScheduler(SCHEDULER_IDS.TaskAttachmentCleanup, { pattern: TASK_ATTACHMENT_CLEANUP_PATTERN, tz: DAILY_SUMMARY_TZ }, { name: SCHEDULE_JOB_NAMES.TaskAttachmentCleanup, opts: DEFAULT_JOB_OPTIONS })`；`schedule-queue.module.ts` providers 增加 `TaskAttachmentCleanupRepository`、`TaskAttachmentCleanupService`；`schedule.processor.ts` 注入新服务并增加 `case SCHEDULE_JOB_NAMES.TaskAttachmentCleanup: await withJobTimeout(this.taskAttachmentCleanup.run(new Date()), TASK_ATTACHMENT_CLEANUP_TIMEOUT_MS, label); return`。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter @repo/server exec vitest run test/modules/schedules test/integration/scheduled-jobs.test.ts && pnpm --filter @repo/server typecheck`
Expected: PASS。

- [ ] **Step 5: 展示改动，确认后 Commit**

```bash
git add apps/server/src/modules/schedules/task-attachment-cleanup apps/server/src/modules/schedules/schedule.constants.ts apps/server/src/modules/schedules/job-scheduler.service.ts apps/server/src/modules/schedules/schedule-queue.module.ts apps/server/src/modules/schedules/schedule.processor.ts apps/server/test/modules/schedules/task-attachment-cleanup.service.test.ts apps/server/test/modules/schedules/job-scheduler.service.test.ts apps/server/test/modules/schedules/schedule.processor.test.ts apps/server/test/integration/scheduled-jobs.test.ts
git commit -m "feat(server): 新增任务附件孤儿对象每日清理任务"
```

---

### Task 6: 前端附件工具、API、Hooks 与文案

**Files:**

- Create: `apps/web/src/features/tasks/task-attachment.ts`
- Create: `apps/web/src/features/tasks/task-attachment-api.ts`
- Create: `apps/web/src/features/tasks/task-attachment-hooks.ts`
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`apps/web/src/i18n/locales/en-US.json`
- Test: `apps/web/test/features/tasks/task-attachment.test.ts`、`apps/web/test/features/tasks/task-attachment-api.test.ts`

**Interfaces:**

- Consumes: Task 1 的 `resolveTaskAttachmentContentType`、附件常量/类型；现有 `request`、`ApiError`、`translateKey`、React Query。
- Produces:
  - `TASK_ATTACHMENT_ACCEPT: string`（由 `TASK_ATTACHMENT_EXTENSIONS` 拼接 `.pdf,.txt,...`）
  - `TaskAttachmentValidationErrorKey = 'tasks.attachments.invalidType' | 'tasks.attachments.tooLarge'`
  - `validateTaskAttachmentFile(file: File): TaskAttachmentValidationErrorKey | null`（按 `file.name` 扩展名解析规范 MIME，而非 `file.type`；大小 > `TASK_ATTACHMENT_MAX_BYTES` 返回 tooLarge）
  - `formatAttachmentSize(bytes: number): string`
  - API：
    - `createTaskAttachmentUploadUrl(taskId: string, input: TaskAttachmentUploadRequest): Promise<TaskAttachmentUploadUrlDto>`
    - `uploadTaskAttachmentObject(uploadUrl: string, file: Blob, contentType: TaskAttachmentContentType): Promise<void>`（PUT 头固定 `Content-Type: contentType`；`!response.ok` 抛 `ApiError({ code: 'TASK_ATTACHMENT_UPLOAD_FAILED', messageKey: 'tasks.attachments.uploadFailed', message: translateKey('tasks.attachments.uploadFailed'), status: response.status })`）
    - `confirmTaskAttachment(taskId: string, input: ConfirmTaskAttachmentUploadInput): Promise<TaskAttachmentDto>`
    - `listTaskAttachments(taskId: string): Promise<TaskAttachmentDto[]>`
    - `getTaskAttachmentDownloadUrl(taskId: string, attachmentId: string): Promise<TaskAttachmentDownloadUrlDto>`
    - `removeTaskAttachment(taskId: string, attachmentId: string): Promise<void>`
    - `uploadTaskAttachment(taskId: string, file: File): Promise<TaskAttachmentDto>`：解析 `contentType = resolveTaskAttachmentContentType(file.name)`（为空抛 `ApiError` code `INVALID_TASK_ATTACHMENT_TYPE`、messageKey `tasks.attachments.invalidType`、status 400）→ `createTaskAttachmentUploadUrl(taskId, { contentType, sizeBytes: file.size })` → `uploadTaskAttachmentObject(uploadUrl, file, contentType)` → `confirmTaskAttachment(taskId, { objectKey, originalName: file.name })`
  - Hooks：
    - `taskAttachmentKeys = { all: ['tasks', 'attachments'] as const, list: (taskId: string) => [...taskAttachmentKeys.all, taskId] as const }`
    - `useTaskAttachments(taskId: string)`（queryFn `listTaskAttachments(taskId)`）
    - `useUploadTaskAttachment(taskId: string)`（mutationFn `(file: File) => uploadTaskAttachment(taskId, file)`；成功 invalidate `taskAttachmentKeys.list(taskId)`）
    - `useDeleteTaskAttachment(taskId: string)`（mutationFn `(attachmentId: string) => removeTaskAttachment(taskId, attachmentId)`；成功 invalidate `taskAttachmentKeys.list(taskId)`）
  - i18n 新增 `tasks.attachments.*`：`title`、`upload`、`uploading`、`empty`、`download`、`delete`、`limitReached`、`invalidType`、`tooLarge`、`totalTooLarge`、`loadError`、`downloadFailed`、`uploadFailed`、`deleteFailed`；并新增后端 messageKey 文案：`task.error.too_many_attachments`、`task.error.attachment_total_too_large`、`task.error.attachment_already_bound`、`task.error.attachment_delete_forbidden`、`storage.error.invalid_task_attachment_type`、`storage.error.task_attachment_too_large`、`storage.error.task_attachment_not_found`、`storage.error.invalid_task_attachment_key`（中英文与 Task 2 后端文案一致；`storage.error.unavailable` 同样补入 `storage.error` 节点）。

- [ ] **Step 1: 编写失败测试**

`apps/web/test/features/tasks/task-attachment.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import {
  TASK_ATTACHMENT_ACCEPT,
  formatAttachmentSize,
  validateTaskAttachmentFile,
} from '@/features/tasks/task-attachment'

function fileOf(name: string, size: number, type = '') {
  const file = new File([new Uint8Array(1)], name, { type })
  Object.defineProperty(file, 'size', { value: size })
  return file
}

describe('validateTaskAttachmentFile', () => {
  it('按扩展名校验白名单，不依赖浏览器 file.type', () => {
    expect(
      validateTaskAttachmentFile(fileOf('report.PDF', 1024, 'application/octet-stream')),
    ).toBeNull()
    expect(validateTaskAttachmentFile(fileOf('data.zip', 20 * 1024 * 1024))).toBeNull()
    expect(validateTaskAttachmentFile(fileOf('index.html', 1024, 'text/html'))).toBe(
      'tasks.attachments.invalidType',
    )
    expect(validateTaskAttachmentFile(fileOf('report.pdf', 20 * 1024 * 1024 + 1))).toBe(
      'tasks.attachments.tooLarge',
    )
  })

  it('accept 仅包含 8 个白名单后缀', () => {
    expect(TASK_ATTACHMENT_ACCEPT).toBe('.pdf,.txt,.md,.csv,.docx,.xlsx,.pptx,.zip')
  })
})

describe('formatAttachmentSize', () => {
  it('按 B/KB/MB 输出并去掉多余的 .0', () => {
    expect(formatAttachmentSize(512)).toBe('512 B')
    expect(formatAttachmentSize(2048)).toBe('2 KB')
    expect(formatAttachmentSize(1024 * 1024)).toBe('1 MB')
    expect(formatAttachmentSize(1024 * 1024 * 1.5)).toBe('1.5 MB')
  })
})
```

`apps/web/test/features/tasks/task-attachment-api.test.ts`：

```ts
import { afterEach, describe, expect, it, vi } from 'vitest'
import { uploadTaskAttachment } from '@/features/tasks/task-attachment-api'

const envelope = (data: unknown) =>
  new Response(
    JSON.stringify({ code: 'SUCCESS', messageKey: 'common.ok', message: 'ok', data, timestamp: 1 }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  )

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('uploadTaskAttachment', () => {
  it('按扩展名规范 MIME 申请上传、直传并确认，不信任 file.type', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        envelope({
          uploadUrl: 'https://upload.test/put',
          objectKey: 'task-attachments/t1/u1/a.pdf',
          expiresIn: 300,
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(
        envelope({
          id: 'a1',
          taskId: 't1',
          uploaderId: 'u1',
          originalName: 'a.pdf',
          contentType: 'application/pdf',
          sizeBytes: 1024,
          createdAt: '2027-01-01T00:00:00.000Z',
          canDelete: true,
        }),
      )
    vi.stubGlobal('fetch', fetchMock)
    const file = new File([new Uint8Array(1024)], 'a.pdf', { type: 'application/octet-stream' })

    await expect(uploadTaskAttachment('t1', file)).resolves.toMatchObject({ id: 'a1' })

    const uploadCall = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(uploadCall[0]).toBe('https://upload.test/put')
    expect(uploadCall[1]).toMatchObject({ method: 'PUT' })
    expect(new Headers(uploadCall[1].headers).get('Content-Type')).toBe('application/pdf')

    const confirmCall = fetchMock.mock.calls[2] as [RequestInfo, RequestInit | undefined]
    const confirmRequest =
      confirmCall[0] instanceof Request
        ? confirmCall[0]
        : new Request(String(confirmCall[0]), confirmCall[1])
    expect(confirmRequest.url).toContain('/api/tasks/t1/attachments')
    await expect(confirmRequest.clone().json()).resolves.toEqual({
      objectKey: 'task-attachments/t1/u1/a.pdf',
      originalName: 'a.pdf',
    })
  })

  it('直传失败抛 ApiError 并使用 uploadFailed 文案', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        envelope({
          uploadUrl: 'https://upload.test/put',
          objectKey: 'task-attachments/t1/u1/a.pdf',
          expiresIn: 300,
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
    vi.stubGlobal('fetch', fetchMock)
    const file = new File([new Uint8Array(1024)], 'a.pdf')
    await expect(uploadTaskAttachment('t1', file)).rejects.toMatchObject({
      code: 'TASK_ATTACHMENT_UPLOAD_FAILED',
      messageKey: 'tasks.attachments.uploadFailed',
      status: 403,
    })
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/web exec vitest run test/features/tasks/task-attachment.test.ts test/features/tasks/task-attachment-api.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现前端工具、API、Hooks 与语言包**

1. `task-attachment.ts`：
   - `TASK_ATTACHMENT_ACCEPT = TASK_ATTACHMENT_EXTENSIONS.map((ext) => `.${ext}`).join(',')`。
   - `validateTaskAttachmentFile`：`resolveTaskAttachmentContentType(file.name) === null` → `'tasks.attachments.invalidType'`；`file.size > TASK_ATTACHMENT_MAX_BYTES` → `'tasks.attachments.tooLarge'`；否则 `null`。
   - `formatAttachmentSize`：<1024 输出 `${bytes} B`；<1024*1024 输出 KB（保留 1 位小数并去掉 `.0`）；否则 MB（同规则）。
2. `task-attachment-api.ts`：按 Interfaces 封装六个函数；`request` 路径使用 `tasks/${encodeURIComponent(taskId)}/attachments` 前缀；`uploadTaskAttachmentObject` 直接 `fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': contentType }, body: file })`。
3. `task-attachment-hooks.ts`：React Query hooks，query key 与失效按 Interfaces。
4. `zh-CN.json` / `en-US.json`：
   - `tasks.attachments`：
     - `title`: `附件` / `Attachments`
     - `upload`: `上传附件` / `Upload attachment`
     - `uploading`: `上传中...` / `Uploading...`
     - `empty`: `暂无附件` / `No attachments`
     - `download`: `下载` / `Download`
     - `delete`: `删除` / `Delete`
     - `limitReached`: `最多上传 10 个附件` / `You can upload at most 10 attachments`
     - `invalidType`: `仅支持 PDF、TXT、MD、CSV、DOCX、XLSX、PPTX、ZIP 文件` / `Only PDF, TXT, MD, CSV, DOCX, XLSX, PPTX, and ZIP files are supported`
     - `tooLarge`: `单个附件不能超过 20MB` / `Each attachment must be 20MB or smaller`
     - `totalTooLarge`: `任务附件总大小不能超过 100MB` / `Total attachment size cannot exceed 100MB`
     - `loadError`: `加载附件失败` / `Failed to load attachments`
     - `downloadFailed`: `获取下载链接失败，请重试` / `Failed to get the download link, please try again`
     - `uploadFailed`: `附件上传失败，请重试` / `Attachment upload failed, please try again`
     - `deleteFailed`: `删除附件失败，请重试` / `Failed to delete the attachment, please try again`
   - 顶层 `task.error` 追加 `too_many_attachments`、`attachment_total_too_large`、`attachment_already_bound`、`attachment_delete_forbidden`（与后端中文/英文一致）；顶层新增 `storage.error` 节点（`unavailable`、`invalid_task_attachment_type`、`task_attachment_too_large`、`task_attachment_not_found`、`invalid_task_attachment_key`），文案与 Task 2 后端一致。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter @repo/web exec vitest run test/features/tasks/task-attachment.test.ts test/features/tasks/task-attachment-api.test.ts && pnpm --filter @repo/web typecheck`
Expected: PASS。

- [ ] **Step 5: 展示改动，确认后 Commit**

```bash
git add apps/web/src/features/tasks/task-attachment.ts apps/web/src/features/tasks/task-attachment-api.ts apps/web/src/features/tasks/task-attachment-hooks.ts apps/web/src/i18n/locales/zh-CN.json apps/web/src/i18n/locales/en-US.json apps/web/test/features/tasks/task-attachment.test.ts apps/web/test/features/tasks/task-attachment-api.test.ts
git commit -m "feat(web): 新增任务附件校验工具、API、Hooks 与双语文案"
```

---

### Task 7: 任务详情页附件区块

**Files:**

- Create: `apps/web/src/features/tasks/components/task-attachments.tsx`
- Modify: `apps/web/src/routes/_auth/tasks/$taskId.tsx`
- Test: `apps/web/test/features/tasks/task-attachments.test.tsx`

**Interfaces:**

- Consumes: Task 6 的 `useTaskAttachments / useUploadTaskAttachment / useDeleteTaskAttachment`、`getTaskAttachmentDownloadUrl`、`validateTaskAttachmentFile`、`formatAttachmentSize`、`TASK_ATTACHMENT_ACCEPT`、`TASK_ATTACHMENT_MAX_COUNT`、`TASK_ATTACHMENT_MAX_TOTAL_BYTES`、`toastError`、`ApiError`、i18n 文案。
- Produces: `export function TaskAttachmentsSection({ taskId }: { taskId: string })` — 渲染在任务详情页描述卡片与评论区之间的 `Card` 区块。

- [ ] **Step 1: 编写失败测试**

`apps/web/test/features/tasks/task-attachments.test.tsx`（沿用 `task-description-field.test.tsx` 的 `createRoot` + `act` 模式）：

```tsx
import type { TaskAttachmentDto } from '@repo/shared'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TaskAttachmentsSection } from '@/features/tasks/components/task-attachments'
import { changeLanguage } from '@/i18n'

const listMock = vi.hoisted(() => vi.fn())
const uploadMutateAsyncMock = vi.hoisted(() => vi.fn())
const deleteMutateAsyncMock = vi.hoisted(() => vi.fn())
const downloadUrlMock = vi.hoisted(() => vi.fn())
const toastErrorMock = vi.hoisted(() => vi.fn())

vi.mock('@/features/tasks/task-attachment-hooks', () => ({
  useTaskAttachments: listMock,
  useUploadTaskAttachment: () => ({
    isPending: false,
    mutateAsync: uploadMutateAsyncMock,
  }),
  useDeleteTaskAttachment: () => ({
    isPending: false,
    mutateAsync: deleteMutateAsyncMock,
  }),
}))
vi.mock('@/features/tasks/task-attachment-api', () => ({
  getTaskAttachmentDownloadUrl: downloadUrlMock,
}))
vi.mock('@/lib/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/utils')>()
  return { ...actual, toastError: toastErrorMock }
})

let container: HTMLDivElement
let root: Root

const attachment: TaskAttachmentDto = {
  id: 'a1',
  taskId: 't1',
  uploaderId: 'u1',
  originalName: '需求文档.pdf',
  contentType: 'application/pdf',
  sizeBytes: 2048,
  createdAt: '2027-01-01T00:00:00.000Z',
  canDelete: true,
}

function mockList(data: TaskAttachmentDto[] = [attachment]) {
  listMock.mockReturnValue({
    data,
    isPending: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  })
}

async function render(taskId = 't1') {
  await act(async () => {
    root.render(<TaskAttachmentsSection taskId={taskId} />)
  })
}

async function chooseFile(name: string, size = 1024, type = '') {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')
  if (!input) throw new Error('file input not found')
  const file = new File([new Uint8Array(1)], name, { type })
  Object.defineProperty(file, 'size', { value: size })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

beforeEach(async () => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  await changeLanguage('zh-CN')
  listMock.mockReset()
  uploadMutateAsyncMock.mockReset().mockResolvedValue(attachment)
  deleteMutateAsyncMock.mockReset().mockResolvedValue(undefined)
  downloadUrlMock.mockReset()
  toastErrorMock.mockReset()
  mockList()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => {
    root.unmount()
  })
  container.remove()
  vi.restoreAllMocks()
})

describe('TaskAttachmentsSection', () => {
  it('展示附件名称、大小、下载按钮并按 canDelete 控制删除按钮', async () => {
    await render()
    expect(container.textContent).toContain('需求文档.pdf')
    expect(container.textContent).toContain('2 KB')
    const download = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('下载'),
    )
    expect(download).toBeDefined()
    const destroy = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('删除'),
    )
    expect(destroy).toBeDefined()

    mockList([{ ...attachment, canDelete: false }])
    await render()
    expect(
      [...container.querySelectorAll('button')].some((b) => b.textContent?.includes('删除')),
    ).toBe(false)
  })

  it('拒绝白名单外文件且不调用上传；合法文件调用上传', async () => {
    await render()
    await chooseFile('index.html', 1024, 'text/html')
    expect(uploadMutateAsyncMock).not.toHaveBeenCalled()
    expect(toastErrorMock).toHaveBeenCalledWith('tasks.attachments.invalidType')

    await chooseFile('notes.txt', 1024)
    expect(uploadMutateAsyncMock).toHaveBeenCalledTimes(1)
    expect(uploadMutateAsyncMock.mock.calls[0]?.[0]).toMatchObject({ name: 'notes.txt' })
  })

  it('达到 10 个附件时上传按钮禁用', async () => {
    mockList(Array.from({ length: 10 }, (_, index) => ({ ...attachment, id: `a${index}` })))
    await render()
    const upload = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('上传附件'),
    )
    expect(upload?.disabled).toBe(true)
  })

  it('点击下载获取短时链接并打开', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    downloadUrlMock.mockResolvedValue({ url: 'https://download.test/a1', expiresIn: 300 })
    await render()
    const download = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('下载'),
    )
    await act(async () => {
      download?.click()
    })
    await act(async () => {})
    expect(downloadUrlMock).toHaveBeenCalledWith('t1', 'a1')
    expect(openSpy).toHaveBeenCalledWith(
      'https://download.test/a1',
      '_blank',
      'noopener,noreferrer',
    )
  })

  it('上传失败后恢复可上传状态并 toast 错误', async () => {
    uploadMutateAsyncMock.mockRejectedValue(new Error('network'))
    await render()
    await chooseFile('notes.txt', 1024)
    expect(toastErrorMock).toHaveBeenCalledTimes(1)
    expect(
      [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('上传附件'))
        ?.disabled,
    ).toBe(false)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/web exec vitest run test/features/tasks/task-attachments.test.tsx`
Expected: FAIL，组件模块不存在。

- [ ] **Step 3: 实现附件区块并接入详情页**

1. `task-attachments.tsx`：
   - `Card` + `CardHeader`（`CardTitle` 使用 `tasks.attachments.title`，右侧/头部放上传按钮与计数 `${attachments.length}/${TASK_ATTACHMENT_MAX_COUNT}`）+ `CardContent`。
   - 上传按钮：`disabled={isUploading || attachments.length >= TASK_ATTACHMENT_MAX_COUNT}`，`title` 达到上限时为 `t('tasks.attachments.limitReached')`；按钮内展示 `Loader2`（上传中）或 `Paperclip`；隐藏 `<input type="file" multiple accept={TASK_ATTACHMENT_ACCEPT} onChange={...} />`。
   - 文件选择处理：`input.value = ''` 清空；维护局部 `isUploading` 状态（`try/finally` 复位，组件卸载用 `mountedRef` 防止 setState）；依次处理选中的 `File[]`：`validateTaskAttachmentFile(file)` 非空 → `toastError(key)` 并 `continue`；当前列表数（`attachments.length + 本次已成功数量`）≥ 10 → `toastError('tasks.attachments.limitReached')` 并 `break`；`totalBytes + file.size > TASK_ATTACHMENT_MAX_TOTAL_BYTES`（totalBytes 为列表 `sizeBytes` 之和加本次已上传大小）→ `toastError('tasks.attachments.totalTooLarge')` 并 `break`；否则 `await uploadMutation.mutateAsync(file)`，失败 `toastError(error)` 后继续下一个。
   - 列表状态：`isPending` 渲染 2 个 `Skeleton`；`isError` 展示 `loadError` + 重试按钮（`refetch`）；空数组展示 `tasks.attachments.empty`；有数据渲染 `<ul>`，每行 `FileText` 图标、`originalName`（`wrap-break-word`）、`formatAttachmentSize(sizeBytes)`、下载按钮（始终显示）、删除按钮（`canDelete` 为 true 时显示）。点击删除先用 `ConfirmDialog` 弹出确认（标题 `tasks.attachments.deleteTitle`、描述带文件名插值 `deleteDescription`、确认按钮 `deleteConfirm` 危险样式），确认后才 `try { await deleteMutation.mutateAsync(id); setDeleteTarget(null); toastSuccess('tasks.attachments.deleteSuccess') } catch (error) { toastError(error instanceof ApiError && error.messageKey ? error : 'tasks.attachments.deleteFailed') }`。
   - 下载操作：`try { const { url } = await getTaskAttachmentDownloadUrl(taskId, id); triggerBrowserDownload(url) } catch (error) { toastError(error instanceof ApiError && error.messageKey ? error : 'tasks.attachments.downloadFailed') }`，其中 `triggerBrowserDownload` 创建隐藏 `<a href={url} download rel="noopener noreferrer">` 挂到 body 点击后移除（响应带 attachment 头不会跳转，避免 `window.open` 新标签页闪烁与被拦截）。
   - 语言 key 全部通过 `t(...)` 使用，不硬编码中文。
2. `routes/_auth/tasks/$taskId.tsx`：导入 `TaskAttachmentsSection`，在描述 `Card` 结束后、`<TaskComments taskId={task.id} />` 之前渲染 `<TaskAttachmentsSection taskId={task.id} />`。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter @repo/web exec vitest run test/features/tasks/task-attachments.test.tsx test/features/tasks/task-attachment.test.ts test/features/tasks/task-attachment-api.test.ts && pnpm --filter @repo/web typecheck && pnpm --filter @repo/web build`
Expected: PASS；`routeTree.gen.ts` 无变更。

- [ ] **Step 5: 展示改动，确认后 Commit**

```bash
git add apps/web/src/features/tasks/components/task-attachments.tsx apps/web/src/routes/_auth/tasks/\$taskId.tsx apps/web/test/features/tasks/task-attachments.test.tsx
git commit -m "feat(web): 任务详情页支持私有附件上传、下载与删除"
```

---

## Self-Review 备注

- 需求覆盖：私有桶（Task 2）、仅详情页上传（Task 6/7 无创建表单入口）、删除权限（Task 3 `assertCanDelete` + 集成测试）、类型/大小/数量限制（Task 1 常量与 Schema、Task 2 元数据校验、Task 3 事务内限额、Task 6 前端校验）、下载鉴权与短时 URL（Task 2/3/4）、任务删除清理（Task 4）、孤儿清理（Task 5）、部署配置（Task 2）、双语文案（Task 2/6）均有对应任务。
- 每条 Review Focus 的测试归属：1 → Task 2 未配置用例 + Task 5 跳过用例；2 → Task 2 伪造 key 用例 + Task 3 跨用户/权限矩阵用例；3 → Task 1 Schema 用例 + Task 2 元数据用例 + Task 3 限额/重复绑定/并发用例；4 → Task 3 账号级联用例 + Task 4 任务删除清理用例 + Task 5 清理用例；5 → Task 1 文件名净化用例 + Task 2 Content-Type/Disposition 用例 + Task 6 扩展名校验用例；6 → Task 7 组件用例。
- 未纳入本期（明确不做）：在线预览、解压/文本解析、活动记录与通知、附件总数进入任务列表 DTO、用户级存储配额、病毒扫描。
