# 任务描述插入本地图片 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 任务描述支持插入本地图片：前端通过预签名上传到对象存储并插入 Markdown 图片语法（文件按钮可多选，支持多张图片直接粘贴到光标处），后端校验类型、大小、数量并定时清理未被引用的孤儿图片。

**Architecture:** 沿用现有头像上传链路（`StorageService` 预签名 `PutObject` 直传 + 公开读桶 `S3_PUBLIC_URL`），新增 `task-images/{userId}/{uuidv7}.{ext}` 对象；任务表单描述字段提供「插入图片」按钮（`multiple` 多选）并监听 `onPaste` 处理纯图片粘贴，图片按顺序逐张上传后从记录的光标/选区位置依次插入 `![alt](url)`，上传期间禁用编辑框避免位置漂移；剪贴板同时含非空 `text/plain` 时优先按文本粘贴；描述中的图片总数前后端双重限制为 10 张；新增 daily 定时任务扫描对象存储与 `task.description`，删除超过 7 天且未被任何任务描述引用的任务图片（粘贴上传的图片同样落在 `task-images/` 下，天然被清理覆盖）。不改数据库表与迁移。

**Tech Stack:** NestJS、Drizzle ORM、`@aws-sdk/client-s3`（`PutObjectCommand` / `HeadObjectCommand` / `ListObjectsV2Command` / `DeleteObjectCommand`）、BullMQ（现有 `taskflow-schedules` 队列）、React 19、react-hook-form、Markdown `react-markdown` 渲染（现有 `MarkdownContent`）、Vitest、Biome。

**Spec:** 本次用户需求决策：公开直读；不允许 GIF；描述长度上限保持 5000 不变；每条描述最多 10 张图片；需要定时任务清理孤儿图片；支持多图粘贴到光标处（纯图片才拦截，含文本时按文本粘贴，上传中禁用编辑框）；文件按钮可按建议支持多选以与粘贴共用同一插入流程。实现依据 `AGENTS.md` 技术栈白名单与 API/i18n 规范。

## Global Constraints

- 图片格式仅允许 `image/png`、`image/jpeg`、`image/webp`（`TASK_IMAGE_CONTENT_TYPES = ['image/png', 'image/jpeg', 'image/webp']`）；**禁止 GIF 与 SVG**。
- 单张图片大小上限 `TASK_IMAGE_MAX_BYTES = 5 * 1024 * 1024`（5MB）。
- 每条任务描述中 Markdown 图片语法 `![alt](url)` 最多 `TASK_IMAGE_MAX_COUNT = 10` 张，前后端双重校验；超出返回 `ErrorCode.TooManyTaskImages` / `MessageKey.TooManyTaskImages`。
- 公开直读：不改 `taskflow-media` 桶匿名读策略，描述中保存 `S3_PUBLIC_URL` 拼接出的公开 URL；不做鉴权代理读取。
- 描述长度上限保持 `TASK_DESCRIPTION_MAX_LENGTH = 5000`，不调整；不修改数据库 Schema、不新增迁移、不改后端任务接口契约。
- 对象 key 格式 `task-images/{userId}/{uuidv7}.{png|jpg|webp}`；预签名上传 URL 有效期 `TASK_IMAGE_UPLOAD_URL_TTL_SECONDS = 300`。
- 孤儿清理：每日 UTC `04:00` 执行，保留宽限 `TASK_IMAGE_ORPHAN_RETENTION_MS = 7 * 24 * 3600 * 1000`；仅删除 `lastModified` 早于宽限期且未被任何 `task.description` 引用的对象；存储未配置时直接跳过。
- 不新增任何依赖（复用现有 `@aws-sdk/client-s3`、`lucide-react` 等）；TypeScript `strict: true`，禁止 `any`。
- 后端业务错误必须使用 `BusinessException(ErrorCode, MessageKey)`，禁止硬编码提示文案；新增错误码同步登记 `error-defaults.ts` 与 `apps/server/src/common/i18n/messages.ts` 的中英文案。
- 前端 i18n 新增 Key 必须同时更新 `zh-CN.json` 与 `en-US.json`。
- 不手改 `apps/web/src/routeTree.gen.ts`。
- 每个任务完成后运行对应测试与 typecheck / lint / 改动文件格式检查；**先展示改动，待用户审核确认后再执行 Commit**。

## Review Focus

- 上传/确认接口收到伪造 key（他人用户目录、非 `task-images/` 前缀、`.gif` 后缀）：必须拒绝且不发起 S3 `HeadObject`。
- 前端选中 GIF / SVG / 超过 5MB 文件：不得发起上传；后端元数据校验也必须拒绝 GIF 与超大对象。
- 绕过 UI 直接调用 `create` / `update` 提交 11 张 Markdown 图片：必须返回 `TOO_MANY_TASK_IMAGES`；10 张必须允许。
- 图片被某条任务描述引用时即使对象超过 7 天也不能删除；未被引用且未满 7 天不删；存储未配置时清理任务不报错。
- 描述已有 10 张图片时「插入图片」按钮禁用并提示上限；光标处插入与选区替换正确；上传失败不得改动描述内容。
- 粘贴纯图片（含截图）时拦截默认粘贴并在光标处逐张插入；一次性粘贴多张按顺序插入且超过 10 张时截断并提示；剪贴板含非空文本时不拦截、不上传；粘贴 GIF 不发起上传；上传期间编辑框禁用。

---

## 文件结构总览

**`packages/shared`**

- 新增 `src/schemas/task-image.ts`：任务图片上传常量、Zod Schema 与 DTO 类型。
- 新增 `src/utils/markdown-images.ts`：Markdown 图片计数、任务图片对象 key 提取纯函数。
- 修改 `src/index.ts`：导出以上两个模块。
- 修改 `src/errors/error-codes.ts`、`src/errors/message-keys.ts`：任务图片相关错误码与 messageKey。
- 测试：新增 `test/schemas/task-image.test.ts`、`test/utils/markdown-images.test.ts`。

**`apps/server`**

- 新增 `src/modules/storage/task-image-storage.ts`：任务图片 key 生成/归属校验/元数据校验纯函数。
- 修改 `src/modules/storage/storage.service.ts`：预签名上传、确认上传、列举、删除任务图片对象。
- 修改 `src/common/exceptions/error-defaults.ts`、`src/common/i18n/messages.ts`：错误码 HTTP 状态、默认 messageKey 与双语文案。
- 新增 `src/modules/tasks/task-image.service.ts`、`src/modules/tasks/task-image.controller.ts`：上传接口 `POST /tasks/images/upload-url`、`POST /tasks/images/confirm`。
- 修改 `src/modules/tasks/task.module.ts`：注册新控制器与 `TaskImageService`。
- 修改 `src/modules/tasks/task.service.ts`：创建/更新任务时校验描述图片数量上限。
- 新增 `src/modules/schedules/task-image-cleanup.repository.ts`、`src/modules/schedules/task-image-cleanup.service.ts`：孤儿图片清理。
- 修改 `src/modules/schedules/schedule.constants.ts`、`job-scheduler.service.ts`、`schedule-queue.module.ts`、`schedule.processor.ts`：注册并执行每日清理 Job。
- 测试：新增 `test/modules/storage/task-image-storage.test.ts`、`test/modules/tasks/task-image.controller.test.ts`、`test/modules/schedules/task-image-cleanup.service.test.ts`；修改 `test/modules/storage/storage.service.test.ts`、`test/integration/tasks.test.ts`、`test/integration/scheduled-jobs.test.ts`。

**`apps/web`**

- 新增 `src/features/tasks/task-image.ts`：文件校验、alt 清理、Markdown 图片插入、剪贴板图片文件解析纯函数。
- 新增 `src/features/tasks/task-image-api.ts`：上传 API 封装与 `uploadTaskImage(file)`。
- 修改 `src/i18n/locales/zh-CN.json`、`en-US.json`：插入按钮、校验错误与上传失败文案。
- 修改 `src/features/tasks/components/task-description-field.tsx`：插入图片按钮（多选）、粘贴图片上传、上传中禁用编辑框、数量上限禁用、光标插入与插入后光标恢复。
- 修改 `src/features/tasks/task-form.ts`：表单校验描述最多 10 张图片。
- 测试：新增 `test/features/tasks/task-image.test.ts`；修改 `test/features/tasks/task-description-field.test.tsx`、`test/features/tasks/task-form.test.ts`。

---

### Task 1: 共享契约与 Markdown 图片工具

**Files:**

- Create: `packages/shared/src/schemas/task-image.ts`
- Create: `packages/shared/src/utils/markdown-images.ts`
- Modify: `packages/shared/src/index.ts`
- Test: `packages/shared/test/schemas/task-image.test.ts`、`packages/shared/test/utils/markdown-images.test.ts`

**Interfaces:**

- Produces:
  - `TASK_IMAGE_CONTENT_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const`
  - `taskImageContentTypeSchema`、`TaskImageContentType`
  - `TASK_IMAGE_MAX_BYTES = 5 * 1024 * 1024`
  - `TASK_IMAGE_UPLOAD_URL_TTL_SECONDS = 300`
  - `TASK_IMAGE_OBJECT_KEY_PREFIX = 'task-images'`
  - `TASK_IMAGE_MAX_COUNT = 10`
  - `taskImageUploadRequestSchema`、`TaskImageUploadRequest = { contentType: TaskImageContentType }`
  - `taskImageUploadUrlSchema`、`TaskImageUploadUrlDto = { uploadUrl: string; objectKey: string; expiresIn: number }`
  - `confirmTaskImageUploadSchema`、`ConfirmTaskImageUploadInput = { objectKey: string }`
  - `confirmedTaskImageSchema`、`ConfirmedTaskImageDto = { url: string }`
  - `countMarkdownImages(markdown: string): number`
  - `extractTaskImageObjectKeys(markdown: string): string[]`（返回去重后的对象 key，如 `task-images/u1/id.png`）
- Consumes: 无

- [ ] **Step 1: 编写失败测试**

`packages/shared/test/schemas/task-image.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import {
  TASK_IMAGE_MAX_BYTES,
  confirmTaskImageUploadSchema,
  taskImageUploadRequestSchema,
} from '../../src/schemas/task-image.js'

describe('task-image schema', () => {
  it('仅接受 png/jpeg/webp，拒绝 gif 与 svg', () => {
    expect(taskImageUploadRequestSchema.safeParse({ contentType: 'image/png' }).success).toBe(true)
    expect(taskImageUploadRequestSchema.safeParse({ contentType: 'image/jpeg' }).success).toBe(true)
    expect(taskImageUploadRequestSchema.safeParse({ contentType: 'image/gif' }).success).toBe(false)
    expect(taskImageUploadRequestSchema.safeParse({ contentType: 'image/svg+xml' }).success).toBe(
      false,
    )
  })

  it('确认上传裁剪 objectKey 并拒绝空白', () => {
    expect(confirmTaskImageUploadSchema.parse({ objectKey: '  task-images/u1/a.png  ' })).toEqual({
      objectKey: 'task-images/u1/a.png',
    })
    expect(confirmTaskImageUploadSchema.safeParse({ objectKey: '   ' }).success).toBe(false)
  })

  it('单张大小上限为 5MB', () => {
    expect(TASK_IMAGE_MAX_BYTES).toBe(5 * 1024 * 1024)
  })
})
```

`packages/shared/test/utils/markdown-images.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { countMarkdownImages, extractTaskImageObjectKeys } from '../../src/utils/markdown-images.js'

describe('countMarkdownImages', () => {
  it('只统计 Markdown 图片语法，忽略普通链接', () => {
    expect(countMarkdownImages('纯文本')).toBe(0)
    expect(countMarkdownImages('[链接](https://a.test)')).toBe(0)
    expect(countMarkdownImages('![a](https://a.test/1.png) 和 ![b](https://a.test/2.png)')).toBe(2)
  })
})

describe('extractTaskImageObjectKeys', () => {
  it('从公开 URL 提取去重后的任务图片对象 key，忽略非任务图片与 gif', () => {
    const markdown = [
      '![a](http://localhost:9000/taskflow-media/task-images/u1/keep.png)',
      '![b](http://localhost:9000/taskflow-media/task-images/u1/keep.png)',
      '![c](https://cdn.test/avatars/u1/a.webp)',
      '![d](http://localhost:9000/taskflow-media/task-images/u1/anim.gif)',
    ].join('\n')

    expect(extractTaskImageObjectKeys(markdown)).toEqual(['task-images/u1/keep.png'])
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/shared exec vitest run test/schemas/task-image.test.ts test/utils/markdown-images.test.ts`

Expected: FAIL，提示模块 `src/schemas/task-image.ts` / `src/utils/markdown-images.ts` 不存在。

- [ ] **Step 3: 实现共享契约与工具**

`packages/shared/src/schemas/task-image.ts` 定义以下常量与 Schema（`z.url()` 与 `z.enum` 写法与 `user.ts` 一致）：

- 常量：`TASK_IMAGE_CONTENT_TYPES`、`TASK_IMAGE_MAX_BYTES`、`TASK_IMAGE_UPLOAD_URL_TTL_SECONDS`、`TASK_IMAGE_OBJECT_KEY_PREFIX`、`TASK_IMAGE_MAX_COUNT`。
- `taskImageContentTypeSchema = z.enum(TASK_IMAGE_CONTENT_TYPES)`，导出 `TaskImageContentType`。
- `taskImageUploadRequestSchema = z.object({ contentType: taskImageContentTypeSchema })`。
- `taskImageUploadUrlSchema = z.object({ uploadUrl: z.url(), objectKey: z.string(), expiresIn: z.number().int().positive() })`。
- `confirmTaskImageUploadSchema = z.object({ objectKey: z.string().trim().min(1).max(200) })`。
- `confirmedTaskImageSchema = z.object({ url: z.url() })`。
- 导出四个 `z.infer` 类型：`TaskImageUploadRequest`、`TaskImageUploadUrlDto`、`ConfirmTaskImageUploadInput`、`ConfirmedTaskImageDto`。

`packages/shared/src/utils/markdown-images.ts`：

```ts
export function countMarkdownImages(markdown: string): number {
  return (markdown.match(/!\[[^\]]*\]\([^)\s]+\)/g) ?? []).length
}

export function extractTaskImageObjectKeys(markdown: string): string[] {
  const keys = markdown.match(/task-images\/[A-Za-z0-9-]+\/[A-Za-z0-9-]+\.(?:png|jpg|webp)/g) ?? []
  return [...new Set(keys)]
}
```

在 `packages/shared/src/index.ts` 追加导出：

```ts
export * from './schemas/task-image.js'
export * from './utils/markdown-images.js'
```

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter @repo/shared exec vitest run test/schemas/task-image.test.ts test/utils/markdown-images.test.ts && pnpm --filter @repo/shared typecheck`

Expected: PASS，类型检查无错误。

- [ ] **Step 5: Commit**

```bash
git add packages/shared/src/schemas/task-image.ts packages/shared/src/utils/markdown-images.ts packages/shared/src/index.ts packages/shared/test/schemas/task-image.test.ts packages/shared/test/utils/markdown-images.test.ts
git commit -m "feat(shared): 新增任务图片上传契约与 Markdown 图片工具"
```

---

### Task 2: 对象存储任务图片能力与错误码

**Files:**

- Create: `apps/server/src/modules/storage/task-image-storage.ts`
- Modify: `apps/server/src/modules/storage/storage.service.ts`
- Modify: `packages/shared/src/errors/error-codes.ts`
- Modify: `packages/shared/src/errors/message-keys.ts`
- Modify: `apps/server/src/common/exceptions/error-defaults.ts`
- Modify: `apps/server/src/common/i18n/messages.ts`
- Test: `apps/server/test/modules/storage/task-image-storage.test.ts`
- Test: `apps/server/test/modules/storage/storage.service.test.ts`

**Interfaces:**

- Consumes: Task 1 的 `TASK_IMAGE_CONTENT_TYPES`、`TASK_IMAGE_MAX_BYTES`、`TASK_IMAGE_UPLOAD_URL_TTL_SECONDS`、`TASK_IMAGE_OBJECT_KEY_PREFIX`、`TaskImageContentType`、`TaskImageUploadUrlDto`、`ConfirmedTaskImageDto`。
- Produces:
  - ErrorCode 新增：`InvalidTaskImageType`、`TaskImageTooLarge`、`TaskImageNotFound`、`InvalidTaskImageKey`、`TooManyTaskImages`。
  - MessageKey 新增：`InvalidTaskImageType = 'storage.error.invalid_task_image_type'`、`TaskImageTooLarge = 'storage.error.task_image_too_large'`、`TaskImageNotFound = 'storage.error.task_image_not_found'`、`InvalidTaskImageKey = 'storage.error.invalid_task_image_key'`、`TooManyTaskImages = 'task.error.too_many_images'`。
  - `buildTaskImageObjectKey(userId: string, id: string, contentType: TaskImageContentType): string`
  - `isOwnedTaskImageKey(userId: string, objectKey: string): boolean`
  - `validateTaskImageMetadata(metadata: { contentLength: number | undefined; contentType: string | undefined })` → `{ ok: true; contentType: TaskImageContentType } | { ok: false; code }`
  - `StorageService` 新增：
    - `createTaskImageUploadUrl(userId: string, contentType: TaskImageContentType): Promise<TaskImageUploadUrlDto>`
    - `confirmTaskImageUpload(userId: string, objectKey: string): Promise<ConfirmedTaskImageDto>`
    - `listTaskImages(): Promise<TaskImageObject[]>`，`export interface TaskImageObject { key: string; lastModified: Date }`
    - `deleteTaskImageObject(objectKey: string): Promise<boolean>`

- [ ] **Step 1: 编写失败测试**

`apps/server/test/modules/storage/task-image-storage.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import {
  buildTaskImageObjectKey,
  isOwnedTaskImageKey,
  validateTaskImageMetadata,
} from '../../../src/modules/storage/task-image-storage.js'

describe('task-image-storage', () => {
  it('按用户目录生成对象 key', () => {
    expect(buildTaskImageObjectKey('u1', 'id-1', 'image/png')).toBe('task-images/u1/id-1.png')
    expect(buildTaskImageObjectKey('u1', 'id-1', 'image/jpeg')).toBe('task-images/u1/id-1.jpg')
    expect(buildTaskImageObjectKey('u1', 'id-1', 'image/webp')).toBe('task-images/u1/id-1.webp')
  })

  it('仅允许当前用户目录下的合法任务图片 key', () => {
    expect(isOwnedTaskImageKey('u1', 'task-images/u1/id-1.png')).toBe(true)
    expect(isOwnedTaskImageKey('u1', 'task-images/u2/id-1.png')).toBe(false)
    expect(isOwnedTaskImageKey('u1', 'task-images/u1/../u2/id-1.png')).toBe(false)
    expect(isOwnedTaskImageKey('u1', 'task-images/u1/a/b.png')).toBe(false)
    expect(isOwnedTaskImageKey('u1', 'task-images/u1/anim.gif')).toBe(false)
    expect(isOwnedTaskImageKey('u1', 'avatars/u1/id-1.png')).toBe(false)
  })

  it('校验元数据：仅 png/jpeg/webp 且大小在 (0, 5MB]', () => {
    expect(validateTaskImageMetadata({ contentLength: 1024, contentType: 'image/png' })).toEqual({
      ok: true,
      contentType: 'image/png',
    })
    expect(
      validateTaskImageMetadata({ contentLength: 1024, contentType: 'image/gif' }),
    ).toMatchObject({ ok: false, code: 'INVALID_TASK_IMAGE_TYPE' })
    expect(
      validateTaskImageMetadata({ contentLength: 5 * 1024 * 1024 + 1, contentType: 'image/jpeg' }),
    ).toMatchObject({ ok: false, code: 'TASK_IMAGE_TOO_LARGE' })
    expect(validateTaskImageMetadata({ contentLength: 0, contentType: 'image/png' })).toMatchObject(
      { ok: false, code: 'TASK_IMAGE_NOT_FOUND' },
    )
  })
})
```

在 `apps/server/test/modules/storage/storage.service.test.ts` 追加（补充导入 `DeleteObjectCommand`、`ListObjectsV2Command`）：

```ts
it('createTaskImageUploadUrl 生成预签名上传地址与 task-images key', async () => {
  const service = createService()
  getSignedUrlMock.mockResolvedValueOnce('https://upload.test/task-image')
  await expect(service.createTaskImageUploadUrl('u1', 'image/png')).resolves.toMatchObject({
    uploadUrl: 'https://upload.test/task-image',
    expiresIn: 300,
    objectKey: expect.stringMatching(/^task-images\/u1\/.+\.png$/),
  })
  const [, command, options] = getSignedUrlMock.mock.calls[0] as [
    S3Client,
    PutObjectCommand,
    { expiresIn: number },
  ]
  expect(command).toBeInstanceOf(PutObjectCommand)
  expect(command.input).toMatchObject({
    Bucket: 'taskflow-media',
    ContentType: 'image/png',
  })
  expect(options).toEqual({ expiresIn: 300 })
})

it('confirmTaskImageUpload 拒绝非本人 key，且不发起 HeadObject', async () => {
  const service = createService()
  await expect(service.confirmTaskImageUpload('u1', 'task-images/u2/a.png')).rejects.toMatchObject({
    code: 'INVALID_TASK_IMAGE_KEY',
  })
  expect(sendSpy).not.toHaveBeenCalled()
})

it('confirmTaskImageUpload 校验对象并返回公开 URL', async () => {
  const service = createService()
  sendSpy.mockResolvedValueOnce({ ContentType: 'image/png', ContentLength: 1024 } as never)
  await expect(service.confirmTaskImageUpload('u1', 'task-images/u1/a.png')).resolves.toEqual({
    url: 'http://localhost:9000/taskflow-media/task-images/u1/a.png',
  })
  expect(sendSpy.mock.calls[0]?.[0]).toBeInstanceOf(HeadObjectCommand)

  sendSpy.mockRejectedValueOnce(
    Object.assign(new Error('NotFound'), {
      name: 'NotFound',
      $metadata: { httpStatusCode: 404 },
    }),
  )
  await expect(service.confirmTaskImageUpload('u1', 'task-images/u1/a.png')).rejects.toMatchObject({
    code: 'TASK_IMAGE_NOT_FOUND',
  })

  sendSpy.mockResolvedValueOnce({ ContentType: 'image/gif', ContentLength: 1024 } as never)
  await expect(service.confirmTaskImageUpload('u1', 'task-images/u1/a.png')).rejects.toMatchObject({
    code: 'INVALID_TASK_IMAGE_TYPE',
  })
})

it('listTaskImages 分页列举 task-images 前缀对象', async () => {
  const service = createService()
  const old = new Date('2026-12-01T00:00:00.000Z')
  sendSpy
    .mockResolvedValueOnce({
      Contents: [{ Key: 'task-images/u1/a.png', LastModified: old }],
      IsTruncated: true,
      NextContinuationToken: 'next',
    } as never)
    .mockResolvedValueOnce({
      Contents: [{ Key: 'task-images/u2/b.jpg', LastModified: old }],
      IsTruncated: false,
    } as never)

  await expect(service.listTaskImages()).resolves.toEqual([
    { key: 'task-images/u1/a.png', lastModified: old },
    { key: 'task-images/u2/b.jpg', lastModified: old },
  ])
  expect(sendSpy.mock.calls[0]?.[0]).toBeInstanceOf(ListObjectsV2Command)
  expect((sendSpy.mock.calls[0]?.[0] as ListObjectsV2Command).input).toMatchObject({
    Bucket: 'taskflow-media',
    Prefix: 'task-images/',
  })
  expect((sendSpy.mock.calls[1]?.[0] as ListObjectsV2Command).input).toMatchObject({
    ContinuationToken: 'next',
  })
})

it('deleteTaskImageObject 成功返回 true，S3 报错时 warn 并返回 false', async () => {
  const service = createService()
  await expect(service.deleteTaskImageObject('task-images/u1/a.png')).resolves.toBe(true)
  expect(sendSpy.mock.calls[0]?.[0]).toBeInstanceOf(DeleteObjectCommand)

  sendSpy.mockRejectedValueOnce(new Error('s3 down'))
  await expect(service.deleteTaskImageObject('task-images/u1/a.png')).resolves.toBe(false)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/storage/task-image-storage.test.ts test/modules/storage/storage.service.test.ts`

Expected: FAIL，模块 `task-image-storage.ts` 缺失，`StorageService` 新方法不存在。

- [ ] **Step 3: 扩展错误码与后端文案**

- `packages/shared/src/errors/error-codes.ts` 追加 5 个 ErrorCode 常量。
- `packages/shared/src/errors/message-keys.ts` 追加 5 个 MessageKey。
- `apps/server/src/common/exceptions/error-defaults.ts`：
  - `ERROR_CODE_HTTP_STATUS` 增加 `[ErrorCode.TaskImageNotFound]: HttpStatus.NOT_FOUND`、`[ErrorCode.TaskImageTooLarge]: HttpStatus.PAYLOAD_TOO_LARGE`。
  - `ERROR_CODE_MESSAGE_KEY` 增加 5 个新错误码映射（`TooManyTaskImages` → `MessageKey.TooManyTaskImages` 等）。
- `apps/server/src/common/i18n/messages.ts` 中英文案：
  - `storage.error.invalid_task_image_type`: `图片文件类型不支持，仅支持 PNG、JPEG、WebP` / `Unsupported image type. Only PNG, JPEG, and WebP are allowed`
  - `storage.error.task_image_too_large`: `图片大小超过 5MB 限制` / `Image size exceeds the 5MB limit`
  - `storage.error.task_image_not_found`: `图片不存在` / `Image not found`
  - `storage.error.invalid_task_image_key`: `图片对象 key 无效` / `Invalid image object key`
  - `task.error.too_many_images`: `任务描述最多只能包含 10 张图片` / `A task description can contain at most 10 images`

- [ ] **Step 4: 实现 `task-image-storage.ts` 与 `StorageService` 方法**

`task-image-storage.ts` 与 `avatar-storage.ts` 同构：

- `TASK_IMAGE_EXTENSIONS: Record<TaskImageContentType, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }`。
- `buildTaskImageObjectKey` 返回 `${TASK_IMAGE_OBJECT_KEY_PREFIX}/${userId}/${id}.${taskImageExtension(contentType)}`。
- `isOwnedTaskImageKey(userId, objectKey)`：按 `/` 切分必须恰好 3 段，前缀为 `task-images`，第二段等于 `userId`，文件名匹配 `/^[A-Za-z0-9-]+\.(png|jpg|webp)$/`。
- `validateTaskImageMetadata`：用 `taskImageContentTypeSchema.safeParse(contentType)`；不合法返回 `INVALID_TASK_IMAGE_TYPE`；`contentLength === undefined || <= 0` 返回 `TASK_IMAGE_NOT_FOUND`；`> TASK_IMAGE_MAX_BYTES` 返回 `TASK_IMAGE_TOO_LARGE`；否则返回 `{ ok: true, contentType }`。

`StorageService` 新增：

- `createTaskImageUploadUrl`：`requireClient()`，key 用 `buildTaskImageObjectKey(userId, uuidv7(), contentType)`，发送 `PutObjectCommand({ Bucket, Key, ContentType })` 预签名，`expiresIn: TASK_IMAGE_UPLOAD_URL_TTL_SECONDS`，返回 `{ uploadUrl, objectKey, expiresIn }`。
- `confirmTaskImageUpload`：先 `if (!isOwnedTaskImageKey(userId, objectKey)) throw new BusinessException(ErrorCode.InvalidTaskImageKey)`；`requireClient()`；`HeadObjectCommand`，404 按 `isNotFoundError` 映射 `TaskImageNotFound`；用 `validateTaskImageMetadata` 校验并通过 `TASK_IMAGE_ERROR_MESSAGE_KEYS` 抛业务异常；`this.toPublicUrl(objectKey)` 为空时抛 `StorageUnavailable`；返回 `{ url }`。
- `listTaskImages`：循环 `ListObjectsV2Command({ Bucket, Prefix: 'task-images/', ContinuationToken })`，按 `IsTruncated`/`NextContinuationToken` 翻页，映射 `{ key: item.Key, lastModified: item.LastModified ?? new Date(0) }` 并跳过无 `Key` 项。
- `deleteTaskImageObject`：未配置客户端返回 `false`；发送 `DeleteObjectCommand` 成功返回 `true`，异常 warn 并返回 `false`（不抛错）。

- [ ] **Step 5: 运行测试确认通过**

Run: `pnpm --filter @repo/server exec vitest run test/modules/storage/task-image-storage.test.ts test/modules/storage/storage.service.test.ts && pnpm --filter @repo/shared typecheck && pnpm --filter @repo/server typecheck`

Expected: PASS。

- [ ] **Step 6: Commit**

```bash
git add packages/shared/src/errors/error-codes.ts packages/shared/src/errors/message-keys.ts apps/server/src/common/exceptions/error-defaults.ts apps/server/src/common/i18n/messages.ts apps/server/src/modules/storage/task-image-storage.ts apps/server/src/modules/storage/storage.service.ts apps/server/test/modules/storage/task-image-storage.test.ts apps/server/test/modules/storage/storage.service.test.ts
git commit -m "feat(server): 对象存储支持任务图片上传、校验与清理查询"
```

---

### Task 3: 任务图片上传接口与描述图片数量上限

**Files:**

- Create: `apps/server/src/modules/tasks/task-image.service.ts`
- Create: `apps/server/src/modules/tasks/task-image.controller.ts`
- Modify: `apps/server/src/modules/tasks/task.module.ts`
- Modify: `apps/server/src/modules/tasks/task.service.ts`
- Test: `apps/server/test/modules/tasks/task-image.controller.test.ts`
- Test: `apps/server/test/integration/tasks.test.ts`

**Interfaces:**

- Consumes: Task 1 的 `taskImageUploadRequestSchema`、`confirmTaskImageUploadSchema`、`TASK_IMAGE_MAX_COUNT`、`countMarkdownImages` 及 DTO；Task 2 的 `StorageService.createTaskImageUploadUrl` / `confirmTaskImageUpload` 与错误码。
- Produces:
  - `POST /tasks/images/upload-url`：入参 `TaskImageUploadRequest`，返回 `TaskImageUploadUrlDto`；限流 `{ name: 'task-image-upload-url', limit: 30, windowMs: 60_000 }`。
  - `POST /tasks/images/confirm`：入参 `ConfirmTaskImageUploadInput`，返回 `ConfirmedTaskImageDto`；限流 `{ name: 'task-image-confirm', limit: 60, windowMs: 60_000 }`。
  - `TaskImageService`：`createUploadUrl(userId: string, input: TaskImageUploadRequest): Promise<TaskImageUploadUrlDto>`、`confirmUpload(userId: string, input: ConfirmTaskImageUploadInput): Promise<ConfirmedTaskImageDto>`。

- [ ] **Step 1: 编写失败测试**

`apps/server/test/modules/tasks/task-image.controller.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest'
import type { SessionUser } from '../../../src/modules/auth/auth.service.js'
import { TaskImageController } from '../../../src/modules/tasks/task-image.controller.js'
import type { TaskImageService } from '../../../src/modules/tasks/task-image.service.js'

const user: SessionUser = { id: 'u1', email: 'u1@example.com', isAdmin: false }

describe('TaskImageController', () => {
  it('把当前用户与请求体透传给服务', async () => {
    const service = { createUploadUrl: vi.fn(), confirmUpload: vi.fn() }
    const controller = new TaskImageController(service as unknown as TaskImageService)
    const upload = {
      uploadUrl: 'https://upload.test',
      objectKey: 'task-images/u1/a.png',
      expiresIn: 300,
    }
    service.createUploadUrl.mockResolvedValue(upload)
    service.confirmUpload.mockResolvedValue({ url: 'https://media.test/task-images/u1/a.png' })

    await expect(controller.createUploadUrl(user, { contentType: 'image/png' })).resolves.toEqual(
      upload,
    )
    expect(service.createUploadUrl).toHaveBeenCalledWith('u1', { contentType: 'image/png' })

    await expect(
      controller.confirmUpload(user, { objectKey: 'task-images/u1/a.png' }),
    ).resolves.toEqual({ url: 'https://media.test/task-images/u1/a.png' })
    expect(service.confirmUpload).toHaveBeenCalledWith('u1', { objectKey: 'task-images/u1/a.png' })
  })
})
```

在 `apps/server/test/integration/tasks.test.ts` 追加用例（放在任务创建/更新相关 describe 中，沿用该文件已有 `service` 与用户种子数据）：

```ts
it('描述超过 10 张图片时创建与更新都被拒绝，10 张允许', async () => {
  const ten = Array.from(
    { length: 10 },
    (_, index) => `![i${index}](http://media.test/task-images/u1/${index}.png)`,
  ).join('\n')
  const eleven = `${ten}\n![extra](http://media.test/task-images/u1/extra.png)`

  await expect(
    service.create('u1', {
      title: '图片超限',
      description: eleven,
      status: 'todo',
      priority: 'medium',
    }),
  ).rejects.toMatchObject({
    code: 'TOO_MANY_TASK_IMAGES',
    messageKey: 'task.error.too_many_images',
  })

  const created = await service.create('u1', {
    title: '图片上限',
    description: ten,
    status: 'todo',
    priority: 'medium',
  })
  await expect(service.update('u1', created.id, { description: eleven })).rejects.toMatchObject({
    code: 'TOO_MANY_TASK_IMAGES',
    messageKey: 'task.error.too_many_images',
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/tasks/task-image.controller.test.ts`

Expected: FAIL，模块 `task-image.controller.ts` 不存在。

- [ ] **Step 3: 实现服务、控制器与模块注册**

`task-image.service.ts`：注入 `StorageService`，两个方法分别委托 `storage.createTaskImageUploadUrl(userId, input.contentType)` 与 `storage.confirmTaskImageUpload(userId, input.objectKey)`。

`task-image.controller.ts`：

```ts
@Controller('tasks/images')
@UseGuards(AuthGuard)
export class TaskImageController {
  constructor(private readonly taskImageService: TaskImageService) {}

  @Post('upload-url')
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'task-image-upload-url', limit: 30, windowMs: 60_000 })
  createUploadUrl(
    @CurrentUser() user: SessionUser,
    @ZodBody(taskImageUploadRequestSchema) body: TaskImageUploadRequest,
  ): Promise<TaskImageUploadUrlDto> {
    return this.taskImageService.createUploadUrl(user.id, body)
  }

  @Post('confirm')
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'task-image-confirm', limit: 60, windowMs: 60_000 })
  confirmUpload(
    @CurrentUser() user: SessionUser,
    @ZodBody(confirmTaskImageUploadSchema) body: ConfirmTaskImageUploadInput,
  ): Promise<ConfirmedTaskImageDto> {
    return this.taskImageService.confirmUpload(user.id, body)
  }
}
```

`task.module.ts`：`controllers: [TaskController, TaskImageController]`，`providers` 增加 `TaskImageService`。

- [ ] **Step 4: 在 `TaskService` 校验描述图片数量上限**

- 导入 `countMarkdownImages`、`TASK_IMAGE_MAX_COUNT`、`ErrorCode.TooManyTaskImages`、`MessageKey.TooManyTaskImages`。
- 新增私有方法：

```ts
private assertTaskImageLimit(description: string | null | undefined): void {
  if (description && countMarkdownImages(description) > TASK_IMAGE_MAX_COUNT) {
    throw new BusinessException(ErrorCode.TooManyTaskImages, MessageKey.TooManyTaskImages)
  }
}
```

- `create` 在进入事务/幂等执行前调用 `this.assertTaskImageLimit(input.description)`；`update` 在开启事务前调用 `this.assertTaskImageLimit(input.description)`。

- [ ] **Step 5: 运行测试确认通过**

Run: `pnpm --filter @repo/server exec vitest run test/modules/tasks/task-image.controller.test.ts test/integration/tasks.test.ts && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint`

Expected: PASS。`tasks.test.ts` 需要本地 Postgres/Redis 测试配置（与既有集成测试一致）。

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/modules/tasks/task-image.service.ts apps/server/src/modules/tasks/task-image.controller.ts apps/server/src/modules/tasks/task.module.ts apps/server/src/modules/tasks/task.service.ts apps/server/test/modules/tasks/task-image.controller.test.ts apps/server/test/integration/tasks.test.ts
git commit -m "feat(server): 新增任务图片上传接口并限制描述图片数量"
```

---

### Task 4: 孤儿任务图片定时清理 Job

**Files:**

- Create: `apps/server/src/modules/schedules/task-image-cleanup.repository.ts`
- Create: `apps/server/src/modules/schedules/task-image-cleanup.service.ts`
- Modify: `apps/server/src/modules/schedules/schedule.constants.ts`
- Modify: `apps/server/src/modules/schedules/job-scheduler.service.ts`
- Modify: `apps/server/src/modules/schedules/schedule-queue.module.ts`
- Modify: `apps/server/src/modules/schedules/schedule.processor.ts`
- Test: `apps/server/test/modules/schedules/task-image-cleanup.service.test.ts`
- Test: `apps/server/test/integration/scheduled-jobs.test.ts`

**Interfaces:**

- Consumes: Task 1 的 `extractTaskImageObjectKeys`；Task 2 的 `StorageService.isEnabled()`、`listTaskImages()`、`deleteTaskImageObject(key)` 与 `TaskImageObject`。
- Produces:
  - `TaskImageCleanupRepository.listDescriptions(): Promise<string[]>`（仅返回 `task.description LIKE '%task-images/%'` 的非空描述）。
  - `TaskImageCleanupService.run(now: Date): Promise<{ scanned: number; deleted: number }>`。
  - `SCHEDULE_JOB_NAMES.TaskImageCleanup = 'task-image-cleanup'`、`SCHEDULER_IDS.TaskImageCleanup = 'task-image-cleanup-scheduler'`、`TASK_IMAGE_CLEANUP_PATTERN = '0 4 * * *'`、`TASK_IMAGE_CLEANUP_TIMEOUT_MS = 60_000`、`TASK_IMAGE_ORPHAN_RETENTION_MS = 7 * 86_400_000`。

- [ ] **Step 1: 编写失败测试**

`apps/server/test/modules/schedules/task-image-cleanup.service.test.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StorageService } from '../../../src/modules/storage/storage.service.js'
import type { TaskImageCleanupRepository } from '../../../src/modules/schedules/task-image-cleanup.repository.js'
import { TaskImageCleanupService } from '../../../src/modules/schedules/task-image-cleanup.service.js'

const listDescriptions = vi.fn()
const isEnabled = vi.fn()
const listTaskImages = vi.fn()
const deleteTaskImageObject = vi.fn()

const repository = { listDescriptions } as unknown as TaskImageCleanupRepository
const storage = {
  isEnabled,
  listTaskImages,
  deleteTaskImageObject,
} as unknown as StorageService
const service = new TaskImageCleanupService(repository, storage)

const now = new Date('2026-12-19T12:00:00.000Z')
const oldDate = new Date(now.getTime() - 8 * 86_400_000)
const freshDate = new Date(now.getTime() - 6 * 86_400_000)

beforeEach(() => {
  listDescriptions.mockReset().mockResolvedValue([])
  isEnabled.mockReset().mockReturnValue(true)
  listTaskImages.mockReset().mockResolvedValue([])
  deleteTaskImageObject.mockReset().mockResolvedValue(true)
})

describe('TaskImageCleanupService', () => {
  it('只删除超过 7 天且未被任何任务描述引用的对象', async () => {
    listDescriptions.mockResolvedValue([
      '![a](http://localhost:9000/taskflow-media/task-images/u1/keep.png)',
    ])
    listTaskImages.mockResolvedValue([
      { key: 'task-images/u1/keep.png', lastModified: oldDate },
      { key: 'task-images/u1/orphan-old.jpg', lastModified: oldDate },
      { key: 'task-images/u1/orphan-fresh.png', lastModified: freshDate },
    ])

    await expect(service.run(now)).resolves.toEqual({ scanned: 3, deleted: 1 })
    expect(deleteTaskImageObject).toHaveBeenCalledTimes(1)
    expect(deleteTaskImageObject).toHaveBeenCalledWith('task-images/u1/orphan-old.jpg')
  })

  it('存储未配置时直接跳过，不列举对象', async () => {
    isEnabled.mockReturnValue(false)
    await expect(service.run(now)).resolves.toEqual({ scanned: 0, deleted: 0 })
    expect(listTaskImages).not.toHaveBeenCalled()
    expect(deleteTaskImageObject).not.toHaveBeenCalled()
  })
})
```

在 `apps/server/test/integration/scheduled-jobs.test.ts`：

- `InsertTaskInput` 增加 `description?: string | null`，`insertTask` 写入 `description: input.description ?? null`。
- 新增用例：

```ts
it('清理超过 7 天且未被任务描述引用的任务图片', async () => {
  const now = new Date('2026-12-19T12:00:00.000Z')
  const oldDate = new Date(now.getTime() - 8 * 86_400_000)
  const freshDate = new Date(now.getTime() - 6 * 86_400_000)
  await insertTask({
    id: 't-ref',
    userId: 'u1',
    description: '![a](http://localhost:9000/taskflow-media/task-images/u1/keep.png)',
  })

  const deleted: string[] = []
  const storage = {
    isEnabled: () => true,
    listTaskImages: async () => [
      { key: 'task-images/u1/keep.png', lastModified: oldDate },
      { key: 'task-images/u1/orphan-old.jpg', lastModified: oldDate },
      { key: 'task-images/u1/orphan-fresh.png', lastModified: freshDate },
    ],
    deleteTaskImageObject: async (key: string) => {
      deleted.push(key)
      return true
    },
  } as unknown as StorageService
  const cleanup = new TaskImageCleanupService(new TaskImageCleanupRepository(db), storage)

  await expect(cleanup.run(now)).resolves.toEqual({ scanned: 3, deleted: 1 })
  expect(deleted).toEqual(['task-images/u1/orphan-old.jpg'])
})
```

并更新既有调度器注册用例：`toHaveLength(5)`，期望 id 列表加入 `SCHEDULER_IDS.TaskImageCleanup`。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/schedules/task-image-cleanup.service.test.ts`

Expected: FAIL，`task-image-cleanup.service.ts` / 常量缺失。

- [ ] **Step 3: 实现清理仓库与服务**

`task-image-cleanup.repository.ts`：注入 `DATABASE`，查询：

```ts
const rows = await this.db
  .select({ description: schema.task.description })
  .from(schema.task)
  .where(like(schema.task.description, '%task-images/%'))
return rows
  .map((row) => row.description)
  .filter((description): description is string => description !== null)
```

`task-image-cleanup.service.ts`：

```ts
async run(now: Date): Promise<{ scanned: number; deleted: number }> {
  if (!this.storage.isEnabled()) return { scanned: 0, deleted: 0 }
  const descriptions = await this.repository.listDescriptions()
  const referenced = new Set(descriptions.flatMap(extractTaskImageObjectKeys))
  const cutoff = now.getTime() - TASK_IMAGE_ORPHAN_RETENTION_MS
  const objects = await this.storage.listTaskImages()
  let deleted = 0
  for (const object of objects) {
    if (object.lastModified.getTime() >= cutoff) continue
    if (referenced.has(object.key)) continue
    if (await this.storage.deleteTaskImageObject(object.key)) deleted += 1
  }
  return { scanned: objects.length, deleted }
}
```

- [ ] **Step 4: 注册每日调度任务**

- `schedule.constants.ts`：增加 Task 4 Interfaces 列出的常量。
- `job-scheduler.service.ts`：`onApplicationBootstrap` 增加 `upsertJobScheduler(SCHEDULER_IDS.TaskImageCleanup, { pattern: TASK_IMAGE_CLEANUP_PATTERN, tz: DAILY_SUMMARY_TZ }, { name: SCHEDULE_JOB_NAMES.TaskImageCleanup, opts: DEFAULT_JOB_OPTIONS })`。
- `schedule-queue.module.ts`：`imports` 增加 `DatabaseModule`（`TaskImageCleanupRepository` 依赖 `DATABASE`）；`providers` 增加 `TaskImageCleanupRepository`、`TaskImageCleanupService`。
- `schedule.processor.ts`：构造函数注入 `TaskImageCleanupService`；`switch` 增加 `TaskImageCleanup` 分支，调用 `withJobTimeout(this.taskImageCleanup.run(new Date()), TASK_IMAGE_CLEANUP_TIMEOUT_MS, label)`。

- [ ] **Step 5: 运行测试确认通过**

Run: `pnpm --filter @repo/server exec vitest run test/modules/schedules/task-image-cleanup.service.test.ts test/integration/scheduled-jobs.test.ts && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint`

Expected: PASS。

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/modules/schedules/task-image-cleanup.repository.ts apps/server/src/modules/schedules/task-image-cleanup.service.ts apps/server/src/modules/schedules/schedule.constants.ts apps/server/src/modules/schedules/job-scheduler.service.ts apps/server/src/modules/schedules/schedule-queue.module.ts apps/server/src/modules/schedules/schedule.processor.ts apps/server/test/modules/schedules/task-image-cleanup.service.test.ts apps/server/test/integration/scheduled-jobs.test.ts
git commit -m "feat(server): 新增孤儿任务图片定时清理任务"
```

---

### Task 5: 前端图片校验、插入工具、上传 API 与文案

**Files:**

- Create: `apps/web/src/features/tasks/task-image.ts`
- Create: `apps/web/src/features/tasks/task-image-api.ts`
- Modify: `apps/web/src/i18n/locales/zh-CN.json`
- Modify: `apps/web/src/i18n/locales/en-US.json`
- Test: `apps/web/test/features/tasks/task-image.test.ts`

**Interfaces:**

- Consumes: Task 1 的 `TASK_IMAGE_CONTENT_TYPES`、`TASK_IMAGE_MAX_BYTES` 与上传 DTO；Task 3 的接口路径 `tasks/images/upload-url`、`tasks/images/confirm`。
- Produces:
  - `validateTaskImageFile(file: File): 'tasks.image.invalidType' | 'tasks.image.tooLarge' | null`
  - `taskImageAlt(fileName: string): string`
  - `insertMarkdownImage(value: string, start: number, end: number, url: string, alt: string): { value: string; caret: number }`
  - `ClipboardLike = { files: ArrayLike<File>; getData(type: string): string }`
  - `getPastedImageFiles(clipboard: ClipboardLike): File[]`（`text/plain` 非空返回空数组；否则返回 `files` 中 `type` 以 `image/` 开头的文件）
  - `uploadTaskImage(file: File): Promise<string>`（返回图片公开 URL）

- [ ] **Step 1: 编写失败测试**

`apps/web/test/features/tasks/task-image.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import {
  getPastedImageFiles,
  insertMarkdownImage,
  taskImageAlt,
  validateTaskImageFile,
} from '@/features/tasks/task-image'

function fileOf(type: string, size: number): File {
  const file = new File([new Uint8Array(1)], 'image.png', { type })
  Object.defineProperty(file, 'size', { value: size })
  return file
}

describe('validateTaskImageFile', () => {
  it('仅接受 png/jpeg/webp，拒绝 gif 与超过 5MB 的文件', () => {
    expect(validateTaskImageFile(fileOf('image/png', 1024))).toBeNull()
    expect(validateTaskImageFile(fileOf('image/jpeg', 5 * 1024 * 1024))).toBeNull()
    expect(validateTaskImageFile(fileOf('image/gif', 1024))).toBe('tasks.image.invalidType')
    expect(validateTaskImageFile(fileOf('image/png', 5 * 1024 * 1024 + 1))).toBe(
      'tasks.image.tooLarge',
    )
  })
})

describe('taskImageAlt', () => {
  it('去掉扩展名并清理 Markdown 特殊字符，空名回退 image', () => {
    expect(taskImageAlt('截图 (1).png')).toBe('截图 1')
    expect(taskImageAlt('.png')).toBe('image')
  })
})

describe('insertMarkdownImage', () => {
  it('在光标处插入并在选区时替换原内容', () => {
    const atCursor = insertMarkdownImage('描述', 2, 2, 'https://media.test/a.png', '截图')
    expect(atCursor.value).toBe('描述![截图](https://media.test/a.png)')
    expect(atCursor.caret).toBe(2 + '![截图](https://media.test/a.png)'.length)

    const replacing = insertMarkdownImage('abXYcd', 2, 4, 'u', 'p')
    expect(replacing).toEqual({ value: 'ab![p](u)cd', caret: 2 + '![p](u)'.length })
  })
})

describe('getPastedImageFiles', () => {
  function clipboardOf(files: File[], text = '') {
    return { files, getData: (type: string) => (type === 'text/plain' ? text : '') }
  }

  it('纯图片粘贴返回图片文件，剪贴板含文本时返回空数组', () => {
    const png = new File([new Uint8Array(1)], 'image.png', { type: 'image/png' })
    const webp = new File([new Uint8Array(1)], 'b.webp', { type: 'image/webp' })
    const txt = new File([new Uint8Array(1)], 'a.txt', { type: 'text/plain' })

    expect(getPastedImageFiles(clipboardOf([png]))).toEqual([png])
    expect(getPastedImageFiles(clipboardOf([png, txt, webp]))).toEqual([png, webp])
    expect(getPastedImageFiles(clipboardOf([png], 'hello'))).toEqual([])
    expect(getPastedImageFiles(clipboardOf([txt]))).toEqual([])
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/web exec vitest run test/features/tasks/task-image.test.ts`

Expected: FAIL，模块 `@/features/tasks/task-image` 不存在。

- [ ] **Step 3: 添加双语文案**

`apps/web/src/i18n/locales/zh-CN.json` 的 `tasks.form` 增加：

```json
"insertImage": "插入图片",
"uploadingImage": "图片上传中",
"imageLimitReached": "描述最多插入 10 张图片"
```

`tasks` 下增加 `image` 对象与 `tasks.validation.tooManyImages`：

```json
"image": {
  "invalidType": "仅支持 PNG、JPEG、WebP 图片",
  "tooLarge": "图片大小不能超过 5MB",
  "uploadFailed": "图片上传失败，请重试"
}
```

```json
"tooManyImages": "描述最多只能包含 10 张图片"
```

`en-US.json` 同步相同结构：

```json
"insertImage": "Insert image",
"uploadingImage": "Uploading image",
"imageLimitReached": "You can insert up to 10 images"
```

```json
"image": {
  "invalidType": "Only PNG, JPEG, and WebP images are supported",
  "tooLarge": "Image must be 5MB or smaller",
  "uploadFailed": "Image upload failed, please try again"
}
```

```json
"tooManyImages": "A description can contain at most 10 images"
```

- [ ] **Step 4: 实现纯函数与 API 封装**

`task-image.ts`：

```ts
import { TASK_IMAGE_CONTENT_TYPES, TASK_IMAGE_MAX_BYTES } from '@repo/shared'

export type TaskImageValidationErrorKey = 'tasks.image.invalidType' | 'tasks.image.tooLarge'

export function validateTaskImageFile(file: File): TaskImageValidationErrorKey | null {
  if (!(TASK_IMAGE_CONTENT_TYPES as readonly string[]).includes(file.type)) {
    return 'tasks.image.invalidType'
  }
  if (file.size > TASK_IMAGE_MAX_BYTES) return 'tasks.image.tooLarge'
  return null
}

export function taskImageAlt(fileName: string): string {
  const base = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[[\]()\r\n]/g, ' ')
    .trim()
  return base || 'image'
}

export interface MarkdownImageInsertion {
  value: string
  caret: number
}

export function insertMarkdownImage(
  value: string,
  start: number,
  end: number,
  url: string,
  alt: string,
): MarkdownImageInsertion {
  const snippet = `![${alt}](${url})`
  return {
    value: `${value.slice(0, start)}${snippet}${value.slice(end)}`,
    caret: start + snippet.length,
  }
}

export interface ClipboardLike {
  files: ArrayLike<File>
  getData(type: string): string
}

export function getPastedImageFiles(clipboard: ClipboardLike): File[] {
  if (clipboard.getData('text/plain').trim() !== '') return []
  return Array.from(clipboard.files).filter((file) => file.type.startsWith('image/'))
}
```

`task-image-api.ts`：

```ts
import type {
  ConfirmTaskImageUploadInput,
  ConfirmedTaskImageDto,
  TaskImageContentType,
  TaskImageUploadRequest,
  TaskImageUploadUrlDto,
} from '@repo/shared'
import { translateKey } from '@/i18n'
import { request } from '@/lib/api-client'
import { ApiError } from '@/lib/api-error'

export function createTaskImageUploadUrl(
  input: TaskImageUploadRequest,
): Promise<TaskImageUploadUrlDto> {
  return request<TaskImageUploadUrlDto>('tasks/images/upload-url', { method: 'POST', json: input })
}

export async function uploadTaskImageObject(uploadUrl: string, file: Blob): Promise<void> {
  const response = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  })
  if (!response.ok) {
    throw new ApiError({
      code: 'TASK_IMAGE_UPLOAD_FAILED',
      messageKey: 'tasks.image.uploadFailed',
      message: translateKey('tasks.image.uploadFailed'),
      status: response.status,
    })
  }
}

export function confirmTaskImageUpload(
  input: ConfirmTaskImageUploadInput,
): Promise<ConfirmedTaskImageDto> {
  return request<ConfirmedTaskImageDto>('tasks/images/confirm', { method: 'POST', json: input })
}

export async function uploadTaskImage(file: File): Promise<string> {
  const { uploadUrl, objectKey } = await createTaskImageUploadUrl({
    contentType: file.type as TaskImageContentType,
  })
  await uploadTaskImageObject(uploadUrl, file)
  const { url } = await confirmTaskImageUpload({ objectKey })
  return url
}
```

- [ ] **Step 5: 运行测试确认通过**

Run: `pnpm --filter @repo/web exec vitest run test/features/tasks/task-image.test.ts test/i18n/locales.test.ts && pnpm --filter @repo/web typecheck && pnpm --filter @repo/web lint`

Expected: PASS，`locales.test.ts` 确认中英文 Key 一致。

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/features/tasks/task-image.ts apps/web/src/features/tasks/task-image-api.ts apps/web/src/i18n/locales/zh-CN.json apps/web/src/i18n/locales/en-US.json apps/web/test/features/tasks/task-image.test.ts
git commit -m "feat(web): 新增任务图片上传 API、校验与插入工具"
```

---

### Task 6: 描述字段插入图片交互与表单上限校验

**Files:**

- Modify: `apps/web/src/features/tasks/components/task-description-field.tsx`
- Modify: `apps/web/src/features/tasks/task-form.ts`
- Test: `apps/web/test/features/tasks/task-description-field.test.tsx`
- Test: `apps/web/test/features/tasks/task-form.test.ts`

**Interfaces:**

- Consumes: Task 5 的 `validateTaskImageFile`、`taskImageAlt`、`insertMarkdownImage`、`getPastedImageFiles`、`uploadTaskImage` 及 Task 1 的 `TASK_IMAGE_MAX_COUNT`、`countMarkdownImages`、`TASK_IMAGE_CONTENT_TYPES`。
- Produces: `TaskDescriptionField` 内部新增插入图片按钮（多选）与粘贴图片交互，对外 Props 保持不变。

- [ ] **Step 1: 编写失败测试**

在 `apps/web/test/features/tasks/task-form.test.ts` 追加：

```ts
it('描述最多包含 10 张 Markdown 图片', () => {
  const images = (count: number) =>
    Array.from({ length: count }, (_, i) => `![i${i}](https://media.test/${i}.png)`).join('\n')
  expect(
    taskFormSchema.safeParse({
      ...emptyTaskFormValues,
      title: 't',
      description: images(10),
    }).success,
  ).toBe(true)
  const tooMany = taskFormSchema.safeParse({
    ...emptyTaskFormValues,
    title: 't',
    description: images(11),
  })
  expect(tooMany.success).toBe(false)
  if (!tooMany.success) {
    expect(tooMany.error.issues[0]?.path).toEqual(['description'])
    expect(tooMany.error.issues[0]?.message).toBe('tasks.validation.tooManyImages')
  }
})
```

在 `apps/web/test/features/tasks/task-description-field.test.tsx` 顶部增加 mock 与辅助函数：

```ts
const uploadTaskImageMock = vi.hoisted(() => vi.fn())
vi.mock('@/features/tasks/task-image-api', () => ({ uploadTaskImage: uploadTaskImageMock }))

function fileOf(type: string, name: string) {
  return new File([new Uint8Array(1)], name, { type })
}

async function chooseFile(type: string, fileName: string) {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')
  if (!input) throw new Error('file input not found')
  const file = fileOf(type, fileName)
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

async function pasteFiles(files: File[], text = '') {
  const textarea = container.querySelector('textarea')
  if (!textarea) throw new Error('textarea not found')
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: { files, getData: (type: string) => (type === 'text/plain' ? text : '') },
  })
  await act(async () => {
    textarea.dispatchEvent(event)
  })
  return event
}
```

在 `beforeEach` 中增加 `uploadTaskImageMock.mockReset()`，并追加用例：

```ts
it('选择图片上传后在光标处插入 Markdown 图片', async () => {
  uploadTaskImageMock.mockResolvedValue('https://media.test/task-images/u1/a.png')
  const onChange = await renderField('描述')
  const textarea = container.querySelector('textarea')
  if (!textarea) throw new Error('textarea not found')
  textarea.setSelectionRange(2, 2)

  await chooseFile('image/png', '截图.png')

  expect(uploadTaskImageMock).toHaveBeenCalledTimes(1)
  expect(onChange).toHaveBeenCalledWith('描述![截图](https://media.test/task-images/u1/a.png)')
})

it('已有 10 张图片时禁用插入按钮并提示上限', async () => {
  const value = Array.from(
    { length: 10 },
    (_, i) => `![i${i}](https://media.test/task-images/u1/${i}.png)`,
  ).join('\n')
  await renderField(value)
  const button = [...container.querySelectorAll('button')].find((element) =>
    element.textContent?.includes('插入图片'),
  )
  expect(button?.disabled).toBe(true)
  expect(button?.getAttribute('title')).toBe('描述最多插入 10 张图片')
  expect(container.textContent).toContain('10/10')
})

it('上传失败时不修改描述内容', async () => {
  uploadTaskImageMock.mockRejectedValue(new Error('upload failed'))
  const onChange = await renderField('描述')
  await chooseFile('image/png', 'a.png')
  expect(onChange).not.toHaveBeenCalled()
})

it('粘贴图片文件在光标处插入 Markdown 图片', async () => {
  uploadTaskImageMock.mockResolvedValue('https://media.test/task-images/u1/paste.png')
  const onChange = await renderField('描述')
  const textarea = container.querySelector('textarea')
  if (!textarea) throw new Error('textarea not found')
  textarea.setSelectionRange(1, 1)

  const event = await pasteFiles([fileOf('image/png', 'image.png')])

  expect(event.defaultPrevented).toBe(true)
  expect(uploadTaskImageMock).toHaveBeenCalledTimes(1)
  expect(onChange).toHaveBeenLastCalledWith(
    '描![image](https://media.test/task-images/u1/paste.png)述',
  )
})

it('一次粘贴多张图片按顺序逐张上传并插入', async () => {
  uploadTaskImageMock
    .mockResolvedValueOnce('https://media.test/task-images/u1/a.png')
    .mockResolvedValueOnce('https://media.test/task-images/u1/b.webp')
  const onChange = await renderField('')
  await pasteFiles([fileOf('image/png', 'a.png'), fileOf('image/webp', 'b.webp')])

  expect(uploadTaskImageMock).toHaveBeenCalledTimes(2)
  expect(onChange).toHaveBeenLastCalledWith(
    '![a](https://media.test/task-images/u1/a.png)![b](https://media.test/task-images/u1/b.webp)',
  )
})

it('剪贴板含文本时按文本粘贴，不上传图片', async () => {
  const onChange = await renderField('')
  const event = await pasteFiles([fileOf('image/png', 'a.png')], 'hello')

  expect(event.defaultPrevented).toBe(false)
  expect(uploadTaskImageMock).not.toHaveBeenCalled()
  expect(onChange).not.toHaveBeenCalled()
})

it('粘贴多张图片达到 10 张上限后停止上传并提示', async () => {
  uploadTaskImageMock.mockResolvedValue('https://media.test/task-images/u1/x.png')
  const existing = Array.from(
    { length: 9 },
    (_, i) => `![i${i}](https://media.test/task-images/u1/${i}.png)`,
  ).join('\n')
  const onChange = await renderField(existing)
  await pasteFiles([fileOf('image/png', 'a.png'), fileOf('image/png', 'b.png')])

  expect(uploadTaskImageMock).toHaveBeenCalledTimes(1)
  expect(onChange).toHaveBeenCalledTimes(1)
})

it('粘贴 GIF 不发起上传', async () => {
  const onChange = await renderField('')
  await pasteFiles([fileOf('image/gif', 'a.gif')])

  expect(uploadTaskImageMock).not.toHaveBeenCalled()
  expect(onChange).not.toHaveBeenCalled()
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/web exec vitest run test/features/tasks/task-description-field.test.tsx test/features/tasks/task-form.test.ts`

Expected: FAIL，表单未校验图片数量、组件无文件输入、插入按钮与粘贴处理。

- [ ] **Step 3: 实现表单校验与字段交互**

`task-form.ts`：在现有 `.refine(...assigneeRequiresProject...)` 之后追加：

```ts
.refine((value) => countMarkdownImages(value.description) <= TASK_IMAGE_MAX_COUNT, {
  path: ['description'],
  message: 'tasks.validation.tooManyImages',
})
```

（从 `@repo/shared` 导入 `countMarkdownImages`、`TASK_IMAGE_MAX_COUNT`。）

`task-description-field.tsx`：

- 导入 `ImagePlus`、`Loader2`（`lucide-react`）、`useCallback`/`useEffect`/`useRef`/`useState`、`TASK_IMAGE_CONTENT_TYPES`/`TASK_IMAGE_MAX_COUNT`/`countMarkdownImages`（`@repo/shared`）、`Button`、`toastError`、`cn`，以及 `../task-image`（含 `getPastedImageFiles`）、`../task-image-api`。
- 用内部 `textareaRef` 合并转发 `ref`：`useCallback((node) => { textareaRef.current = node; typeof ref === 'function' ? ref(node) : ref && (ref.current = node) }, [ref])`，传给 `<Textarea ref={assignTextareaRef} ... />`。
- 维护 `valueRef`（每次渲染 `valueRef.current = value`）、`isUploading` 状态、`pendingCaretRef = useRef<number | null>(null)` 与隐藏 `<input type="file" ref={fileInputRef} className="hidden" multiple accept={TASK_IMAGE_CONTENT_TYPES.join(',')} onChange={handleFileChange} />`。
- `imageCount = countMarkdownImages(value)`；`limitReached = imageCount >= TASK_IMAGE_MAX_COUNT`。
- `insertImageFiles(files: File[])`（文件按钮多选与粘贴共用同一入口）：
  1. `files.length === 0` 直接返回；
  2. 读取 `textareaRef.current` 的选区 `start/end`（缺省为 `valueRef.current.length`），初始化局部变量 `nextValue = valueRef.current`、`insertAt = { start, end }`；
  3. `setIsUploading(true)` 后按顺序遍历 `files`：
     - `validateTaskImageFile(file)` 返回错误 Key 时 `toastError(errorKey)` 并 `continue`（跳过该张，其余继续）；
     - `countMarkdownImages(nextValue) >= TASK_IMAGE_MAX_COUNT` 时 `toastError('tasks.form.imageLimitReached')` 并 `break`（后续文件不再上传）；
     - `try { const url = await uploadTaskImage(file); const insertion = insertMarkdownImage(nextValue, insertAt.start, insertAt.end, url, taskImageAlt(file.name)); nextValue = insertion.value; insertAt = { start: insertion.caret, end: insertion.caret }; onChange(nextValue) } catch (error) { toastError(error) }`（单张失败只提示，不影响后续文件；每插入一张即回调 `onChange`，UI 可逐张看到进度）；
  4. 循环结束后若 `nextValue !== valueRef.current`，将最后位置记入 `pendingCaretRef.current = insertAt.end`；
  5. `finally` 中 `setIsUploading(false)`。
- 新增 `useEffect` 监听 `isUploading`：变为 `false` 且 `pendingCaretRef.current !== null` 时取出 `caret` 并清空 ref；仅在 `mode === 'edit'` 时对 `textareaRef.current` 调用 `focus()` 与 `setSelectionRange(caret, caret)`（预览态不抢焦点）。
- `handleFileChange`：`const files = event.target.files ? Array.from(event.target.files) : []`，先令 `event.target.value = ''`，再 `void insertImageFiles(files)`。
- `handlePaste(event: ClipboardEvent<HTMLTextAreaElement>)`：

```tsx
function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>): void {
  const files = getPastedImageFiles(event.clipboardData)
  if (files.length === 0) return
  event.preventDefault()
  void insertImageFiles(files)
}
```

- 编辑面板 `#${id}-panel-edit` 改为 `className="grid gap-2"`，内部顶部工具栏：

```tsx
;<div className="flex items-center gap-2">
  <Button
    type="button"
    variant="outline"
    size="sm"
    disabled={isUploading || limitReached}
    title={limitReached ? t('tasks.form.imageLimitReached') : undefined}
    onClick={() => fileInputRef.current?.click()}
  >
    {isUploading ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
    {t(isUploading ? 'tasks.form.uploadingImage' : 'tasks.form.insertImage')}
  </Button>
  <span className="text-xs text-muted-foreground">
    {imageCount}/{TASK_IMAGE_MAX_COUNT}
  </span>
  <input
    ref={fileInputRef}
    type="file"
    className="hidden"
    multiple
    accept={TASK_IMAGE_CONTENT_TYPES.join(',')}
    onChange={handleFileChange}
  />
</div>
```

- 工具栏下方保留原 `<Textarea ... />`，增加 `disabled={isUploading}` 与 `onPaste={handlePaste}`：上传期间禁用编辑框，避免记录的光标位置随用户输入或切换内容漂移；保持受控 `value`/`onChange`/`onBlur` 与预览 Tab 行为不变。预览态复用现有 `MarkdownContent` 渲染图片，无需改动；`paste` 事件只在聚焦的 `Textarea` 上触发，预览 Tab 下 `Textarea` 为 `hidden`，无需给预览面板额外加监听。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm --filter @repo/web exec vitest run test/features/tasks/task-description-field.test.tsx test/features/tasks/task-form.test.ts test/i18n/locales.test.ts && pnpm --filter @repo/web test`

Expected: PASS，Web 全量测试通过。

- [ ] **Step 5: 全量验证与构建**

Run: `pnpm --filter @repo/shared test && pnpm --filter @repo/server typecheck && pnpm --filter @repo/server lint && pnpm --filter @repo/server test && pnpm --filter @repo/web typecheck && pnpm --filter @repo/web lint && pnpm --filter @repo/web test && pnpm --filter @repo/web build`

Expected: 全部 PASS；`vite build` 成功。若本地 Postgres/Redis 未启动导致服务端集成测试失败，记录失败原因并至少保证本任务相关单测/集成测试通过后手工说明。改动文件运行 `pnpm exec biome format <files>` 通过。

- [ ] **Step 6: 手工冒烟（启动 `pnpm --filter @repo/web dev` 与 `pnpm --filter @repo/server dev`）**

- 新建任务：点击「插入图片」选择单张或多张 PNG/JPEG/WebP，上传后光标处（多张按顺序）出现 `![...](http://localhost:9000/taskflow-media/task-images/...)`，预览与详情页渲染图片。
- 编辑框聚焦时将截图（或从访达复制的图片文件，含多选）直接 `Cmd/Ctrl+V` 粘贴到光标处：纯图片被拦截并逐张上传插入；复制普通文本再粘贴仍按文本插入；上传期间编辑框禁用、按钮显示上传中，完成后光标停在最后一张图片之后。
- 选择 GIF 或超过 5MB 图片（按钮或粘贴）：提示类型/大小错误，不插入语法。
- 在预览 Tab 查看图片、切回编辑继续插入；插入后保存任务，刷新详情页图片仍可访问。
- 连续插入到 10 张：按钮禁用并显示 `10/10` 与上限提示；继续粘贴图片或粘贴/键入第 11 张图片语法提交时出现数量上限错误（多图粘贴在第 11 张处停止并提示）。
- 清理任务：可在本地用 `TASK_IMAGE_ORPHAN_RETENTION_MS` 逻辑直接调用 `TaskImageCleanupService.run` 或等待调度；确认被引用对象保留、孤儿对象删除。

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/features/tasks/components/task-description-field.tsx apps/web/src/features/tasks/task-form.ts apps/web/test/features/tasks/task-description-field.test.tsx apps/web/test/features/tasks/task-form.test.ts
git commit -m "feat(web): 任务描述支持插入本地图片并限制数量"
```

---

## Self-Review 备注

- 需求覆盖：公开直读（保持桶公开、URL 直存描述，Task 2/5）；不允许 GIF（Task 1 Schema、Task 2 元数据、Task 5 前端校验）；描述长度不改（未触碰 `TASK_DESCRIPTION_MAX_LENGTH` 与迁移）；图片上限 10（Task 1 常量、Task 3 服务端、Task 6 前端表单与 UI）；定时清理（Task 4，粘贴上传的图片同样位于 `task-images/` 前缀下）；多图粘贴（Task 5 `getPastedImageFiles` + Task 6 `onPaste` 复用 `insertImageFiles`，逐张校验上传、按顺序插入、超上限截断提示，含文本时让位默认文本粘贴）。未改动后端任务创建/更新字段契约、数据库与 AI 聊天现有 `streamdown` 用法。
- 关键一致性：错误码/MessageKey 在 shared 定义后于 server `error-defaults.ts` 与 `messages.ts` 同步；DTO 名称跨 Task 2/3/5 保持一致；上传接口路径与前端 API 一致。
- 遗留说明：单张 5MB 上限与孤儿保留 7 天为本计划选定默认值；被引用的历史外链图片同样计入 10 张限制；已支持文件按钮多选与纯图片粘贴（含截图、多图），未支持拖拽上传与预览 Tab 内直接粘贴。
