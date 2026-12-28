# AI 助手 01：共享契约、数据层与管理员基础设施 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 落地 AI 助手所需的共享契约与错误码、pgvector 数据表与迁移、AI/管理员环境变量配置、管理员身份识别与 Guard，以及任务列表 `dueFrom`/`dueTo` 过滤。

**Architecture:** 契约优先在 `packages/shared` 定义 DTO、请求 Schema、常量与错误码；`packages/db` 新增四张 AI 表并切到 `pgvector/pgvector` 镜像；`apps/server` 扩展 `env.ts` 校验与 `AdminGuard`，在 `SessionUser` 与 `UserProfileDto` 上暴露 `isAdmin`；任务查询在 Repository 增加时间范围过滤并同步缓存键。

**Tech Stack:** TypeScript、Zod、Drizzle ORM、PostgreSQL 19 + pgvector、NestJS（NodeAdapter）、Vitest、pnpm。

**Spec:** `/Users/wangty/Workspace/taskflow/AI_ASSISTANT_SPEC.md`

## Global Constraints

- 包管理与命令一律使用 `pnpm`，禁止 `npm`/`yarn`；依赖必须按需引入，本文件不新增第三方依赖。
- TypeScript `strict: true`，禁止 `any`；仅在测试中用 `as unknown as` 构造桩对象。
- 前后端共享契约（Schema、DTO、错误码、翻译 Key、常量）必须放在 `packages/shared`，服务端内部类型（Repository Row 等）不得放进共享包。
- 后端业务错误禁止硬编码文案，必须使用 `BusinessException(ErrorCode.*, MessageKey.*)`；翻译 Key 同步补齐 `apps/server/src/common/i18n/messages.ts` 的 `zh-CN` 与 `en-US`。
- 不手改 `apps/web/src/routeTree.gen.ts`。
- 数据库迁移入口保持 `packages/db/src/migrate.ts`；新迁移用 `drizzle-kit generate` 生成，只允许在生成 SQL 顶部补充扩展语句。
- 修改 `packages/shared` 后，运行服务端/前端测试前先执行 `pnpm --filter @repo/shared build`（或通过 `pnpm test` 由 turbo 自动构建依赖）。
- 每个任务完成时：运行对应测试 + `pnpm exec biome check --write .` + `pnpm typecheck`，**先展示改动等待用户审核确认后再执行该任务的 git commit**（一个任务一个 commit，不自行提交）。
- 规范错误码/翻译 Key 命名：会话不存在用 `ErrorCode.NotFound` + `MessageKey.AiConversationNotFound`，文档不存在用 `ErrorCode.NotFound` + `MessageKey.AiDocumentNotFound`。

## Review Focus

- **空/非法环境变量配置**：`ADMIN_EMAILS` 留空、含空格或含非法邮箱时的解析结果必须确定（空串→无管理员不阻断启动，非法邮箱→启动即失败）——Task 3 的 `adminEmailsSchema` 单测覆盖。
- **pgvector 扩展与 HNSW 索引缺失**：迁移未建 `vector` 扩展或索引未使用 `vector_cosine_ops` 时，后续检索在不报错的情况下退化为顺序扫描或直接失败——Task 2 的集成测试断言扩展、`vector(1536)` 列类型与 HNSW 索引定义。
- **删除用户与知识文档归属**：管理员注销后站点知识文档仍应保留（`created_by` 置空而非级联删除）——Task 2 的迁移/表约束测试断言 `onDelete: set null` 行为。
- **任务缓存键遗漏新过滤条件**：`dueFrom`/`dueTo` 未纳入 `taskListCacheKey` 会导致不同时间范围命中同一缓存返回错误任务——Task 4 的单测断言不同 `dueFrom`/`dueTo` 产生不同缓存键。
- **非管理员访问管理能力**：缺少 `isAdmin` 计算或 `AdminGuard` 未校验时普通用户可进入知识库管理接口——Task 3 的 `AdminGuard`/`AuthService`/`MeService` 单测断言非管理员被拒且 `isAdmin` 正确映射。

---

## 文件结构总览

**`packages/shared`**

- 新增 `src/schemas/ai.ts`：AI 常量、角色/状态枚举、请求与 DTO Schema。
- 修改 `src/schemas/user.ts`：`UserProfileDto` 增加 `isAdmin`。
- 修改 `src/schemas/task.ts`：`taskListQuerySchema` 增加 `dueFrom`/`dueTo`。
- 修改 `src/errors/error-codes.ts`、`src/errors/message-keys.ts`：新增 AI 错误码与翻译 Key。
- 修改 `src/index.ts`：导出 AI 契约。
- 新增 `test/schemas/ai.test.ts`。

**`packages/db`**

- 新增 `src/schema/ai.ts`：`ai_conversation` / `ai_message` / `ai_knowledge_document` / `ai_knowledge_chunk`。
- 修改 `src/schema/index.ts`：导出 AI Schema。
- 新增 `drizzle/<timestamp>_ai_assistant/` 迁移（含 `CREATE EXTENSION IF NOT EXISTS vector;` 与 HNSW 索引）。

**基础设施与文档**

- 修改 `docker-compose.dev.yml`、`docker-compose.prod.yml`、`.github/workflows/ci.yml`：PostgreSQL 镜像切换为 `pgvector/pgvector:pg19`。
- 修改 `docs/deployment.md`、`docs/digitalocean-r2-deploy.md`：镜像升级说明与新增环境变量说明。
- 修改 `.env.example`、`.env.production.example`：新增 AI 与管理员变量。
- 修改 `docker-compose.prod.yml`：`server` 透传 AI 与管理员环境变量。

**`apps/server`**

- 修改 `src/config/env.ts`，新增 `src/config/admin-emails.ts`、`src/common/guards/admin.guard.ts`。
- 修改 `src/common/exceptions/error-defaults.ts`、`src/common/i18n/messages.ts`。
- 修改 `src/modules/auth/auth.service.ts`、`src/modules/me/me.service.ts`。
- 修改 `src/modules/tasks/task.repository.ts`、`src/modules/cache/task-cache.service.ts`。
- 新增 `test/config/admin-emails.test.ts`、`test/common/guards/admin.guard.test.ts`、`test/integration/ai-schema.test.ts`。
- 修改 `test/modules/auth/auth.service.test.ts`、`test/modules/me/me.service.test.ts`、`test/modules/cache/task-cache.service.test.ts`、`test/integration/tasks.test.ts`。

---

### Task 1: 共享 AI 契约、错误码与翻译

**Files:**

- Create: `packages/shared/src/schemas/ai.ts`
- Modify: `packages/shared/src/index.ts`
- Modify: `packages/shared/src/errors/error-codes.ts`
- Modify: `packages/shared/src/errors/message-keys.ts`
- Modify: `apps/server/src/common/exceptions/error-defaults.ts`
- Modify: `apps/server/src/common/i18n/messages.ts`
- Test: `packages/shared/test/schemas/ai.test.ts`

**Interfaces:**

- Produces:

```ts
// packages/shared/src/schemas/ai.ts
export const AI_EMBEDDING_DIMENSIONS = 1536
export const AI_DEFAULT_CHAT_MODEL = 'gemini-3.6-flash'
export const AI_DEFAULT_EMBEDDING_MODEL = 'gemini-embedding-2'
export const AI_CHAT_MESSAGE_MAX_LENGTH = 4000
export const AI_CONVERSATION_TITLE_MAX_LENGTH = 40
export const AI_CONVERSATION_HISTORY_LIMIT = 20
export const AI_MAX_TOOL_STEPS = 5
export const AI_CONVERSATION_ID_HEADER = 'X-Conversation-Id'
export const AI_SUPPORT_HISTORY_MAX_ITEMS = 10
export const AI_KNOWLEDGE_MAX_BYTES = 5 * 1024 * 1024
export const AI_KNOWLEDGE_MAX_TEXT_CHARS = 200_000
export const AI_KNOWLEDGE_EXTENSIONS = ['md', 'markdown', 'txt', 'pdf', 'docx'] as const
export const AI_RETRIEVAL_TOP_K = 5
export const AI_RETRIEVAL_MAX_DISTANCE = 0.75
export const AI_REWRITE_RECENT_MESSAGES = 6
export const AI_REWRITE_MESSAGE_MAX_CHARS = 500
export const AI_REWRITE_MAX_OUTPUT_TOKENS = 80
export const AI_REWRITE_TIMEOUT_MS = 5000
export const AI_MESSAGE_ROLES = ['user', 'assistant'] as const
export const AI_DOCUMENT_STATUSES = ['pending', 'processing', 'ready', 'failed'] as const

export const aiMessageRoleSchema = z.enum(AI_MESSAGE_ROLES)
export const aiDocumentStatusSchema = z.enum(AI_DOCUMENT_STATUSES)

export const aiChatRequestSchema = z.object({
  message: z.string().trim().min(1).max(AI_CHAT_MESSAGE_MAX_LENGTH),
  conversationId: z.string().trim().min(1).optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
})
export const aiSupportHistoryMessageSchema = z.object({
  role: aiMessageRoleSchema,
  content: z.string().trim().min(1).max(AI_CHAT_MESSAGE_MAX_LENGTH),
})
export const aiSupportChatRequestSchema = z.object({
  message: z.string().trim().min(1).max(AI_CHAT_MESSAGE_MAX_LENGTH),
  history: z.array(aiSupportHistoryMessageSchema).max(AI_SUPPORT_HISTORY_MAX_ITEMS).default([]),
  timezone: z.string().trim().min(1).max(64).optional(),
})

export const aiConversationSchema = z.object({
  id: z.string(),
  title: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export const aiMessageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  role: aiMessageRoleSchema,
  content: z.string(),
  createdAt: z.iso.datetime(),
})
export const aiMessageListSchema = z.object({ items: z.array(aiMessageSchema) })
export const aiKnowledgeDocumentSchema = z.object({
  id: z.string(),
  title: z.string(),
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int(),
  status: aiDocumentStatusSchema,
  errorMessage: z.string().nullable(),
  chunkCount: z.number().int(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export const aiKnowledgeDocumentListQuerySchema = paginationQuerySchema.extend({})
export const aiKnowledgeUploadQuerySchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  title: z.string().trim().min(1).max(200).optional(),
})

export type AiMessageRole = z.infer<typeof aiMessageRoleSchema>
export type AiDocumentStatus = z.infer<typeof aiDocumentStatusSchema>
export type AiChatRequest = z.infer<typeof aiChatRequestSchema>
export type AiSupportHistoryMessage = z.infer<typeof aiSupportHistoryMessageSchema>
export type AiSupportChatRequest = z.output<typeof aiSupportChatRequestSchema>
export type AiConversationDto = z.infer<typeof aiConversationSchema>
export type AiMessageDto = z.infer<typeof aiMessageSchema>
export type AiMessageListDto = z.infer<typeof aiMessageListSchema>
export type AiKnowledgeDocumentDto = z.infer<typeof aiKnowledgeDocumentSchema>
export type AiKnowledgeDocumentListQuery = z.infer<typeof aiKnowledgeDocumentListQuerySchema>
export type AiKnowledgeUploadQuery = z.infer<typeof aiKnowledgeUploadQuerySchema>
export type AllowedKnowledgeExtension = (typeof AI_KNOWLEDGE_EXTENSIONS)[number]
```

- `ErrorCode` 新增：`AiUnavailable: 'AI_UNAVAILABLE'`、`AiEmbeddingUnavailable: 'AI_EMBEDDING_UNAVAILABLE'`、`AiUnsupportedFileType: 'AI_UNSUPPORTED_FILE_TYPE'`、`AiDocumentTooLarge: 'AI_DOCUMENT_TOO_LARGE'`、`AiDocumentEmptyText: 'AI_DOCUMENT_EMPTY_TEXT'`、`AiDocumentTextTooLong: 'AI_DOCUMENT_TEXT_TOO_LONG'`。
- `MessageKey` 新增：`AiConversationNotFound: 'ai.error.conversation_not_found'`、`AiDocumentNotFound: 'ai.error.document_not_found'`、`AiUnavailable: 'ai.error.unavailable'`、`AiEmbeddingUnavailable: 'ai.error.embedding_unavailable'`、`AiUnsupportedFileType: 'ai.error.unsupported_file_type'`、`AiDocumentTooLarge: 'ai.error.document_too_large'`、`AiDocumentEmptyText: 'ai.error.empty_text'`、`AiDocumentTextTooLong: 'ai.error.text_too_long'`。
- `ERROR_CODE_HTTP_STATUS` 新增：`AiUnavailable → 503`、`AiEmbeddingUnavailable → 503`、`AiDocumentTooLarge → 413`；其余新错误码走默认 400。
- `ERROR_CODE_MESSAGE_KEY` 为除 `AiConversationNotFound`/`AiDocumentNotFound` 外的 6 个新错误码登记默认 Key。
- `apps/server/src/common/i18n/messages.ts` 补充 8 组中英文文案：`conversation_not_found`（会话不存在 / Conversation not found）、`document_not_found`（知识文档不存在 / Knowledge document not found）、`unavailable`（AI 服务未配置或暂不可用 / AI service is not configured or unavailable）、`embedding_unavailable`（向量嵌入模型未配置，无法处理知识文档 / Embedding model is not configured; knowledge documents cannot be processed）、`unsupported_file_type`（不支持的文件格式，仅支持 .md、.markdown、.txt、.pdf、.docx / Unsupported file type...）、`document_too_large`（文件大小超过 {maxMb}MB 限制 / File size exceeds the {maxMb}MB limit）、`empty_text`（文档中未提取到文本内容 / No text content could be extracted from the document）、`text_too_long`（文档文本超过 {maxChars} 字符上限 / Document text exceeds the {maxChars} character limit）。

- [ ] **Step 1: 编写失败的共享契约单测**

创建 `packages/shared/test/schemas/ai.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import {
  AI_CHAT_MESSAGE_MAX_LENGTH,
  AI_CONVERSATION_TITLE_MAX_LENGTH,
  AI_EMBEDDING_DIMENSIONS,
  AI_SUPPORT_HISTORY_MAX_ITEMS,
  aiChatRequestSchema,
  aiSupportChatRequestSchema,
} from '../../src/schemas/ai.js'

const message = { role: 'user' as const, content: '你好' }

describe('AI 共享契约', () => {
  it('嵌入维度与标题上限固定为规格值', () => {
    expect(AI_EMBEDDING_DIMENSIONS).toBe(1536)
    expect(AI_CONVERSATION_TITLE_MAX_LENGTH).toBe(40)
  })

  it('aiChatRequestSchema 裁剪空白并校验长度', () => {
    expect(aiChatRequestSchema.parse({ message: '  本周到期任务  ' })).toEqual({
      message: '本周到期任务',
    })
    expect(aiChatRequestSchema.safeParse({ message: '   ' }).success).toBe(false)
    expect(
      aiChatRequestSchema.safeParse({ message: 'a'.repeat(AI_CHAT_MESSAGE_MAX_LENGTH + 1) })
        .success,
    ).toBe(false)
    expect(
      aiChatRequestSchema.parse({ message: 'hi', conversationId: 'c1', timezone: 'Asia/Shanghai' }),
    ).toEqual({ message: 'hi', conversationId: 'c1', timezone: 'Asia/Shanghai' })
  })

  it('aiSupportChatRequestSchema 默认空历史并限制最近 10 条', () => {
    expect(aiSupportChatRequestSchema.parse({ message: '怎么创建项目？' })).toEqual({
      message: '怎么创建项目？',
      history: [],
    })
    const full = Array.from({ length: AI_SUPPORT_HISTORY_MAX_ITEMS }, () => message)
    expect(aiSupportChatRequestSchema.safeParse({ message: 'hi', history: full }).success).toBe(
      true,
    )
    expect(
      aiSupportChatRequestSchema.safeParse({ message: 'hi', history: [...full, message] }).success,
    ).toBe(false)
    expect(
      aiSupportChatRequestSchema.safeParse({
        message: 'hi',
        history: [{ role: 'system', content: 'x' }],
      }).success,
    ).toBe(false)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/shared exec vitest run test/schemas/ai.test.ts`  
Expected: FAIL，提示找不到 `../../src/schemas/ai.js` 模块或导出。

- [ ] **Step 3: 新增共享 AI 契约、错误码与翻译**

1. 按 Interfaces 完整实现 `packages/shared/src/schemas/ai.ts`（从 `./pagination.js` 引入 `paginationQuerySchema`），并在 `packages/shared/src/index.ts` 增加 `export * from './schemas/ai.js'`。
2. 按 Interfaces 更新 `error-codes.ts`、`message-keys.ts`、`error-defaults.ts`、`messages.ts`。
3. 文案插值参数固定为：`document_too_large` 使用 `{ maxMb }`，`text_too_long` 使用 `{ maxChars }`。

- [ ] **Step 4: 运行共享包测试与构建**

Run: `pnpm --filter @repo/shared exec vitest run test/schemas/ai.test.ts && pnpm --filter @repo/shared build`  
Expected: PASS（3 个测试）且 shared 构建成功。

- [ ] **Step 5: 格式化、类型检查并等待确认后提交**

Run: `pnpm exec biome check --write . && pnpm typecheck`  
Expected: 无错误。展示改动，用户确认后提交：

```bash
git add packages/shared apps/server/src/common/exceptions/error-defaults.ts apps/server/src/common/i18n/messages.ts
git commit -m "feat(shared): 新增 AI 助手共享契约与错误码"
```

---

### Task 2: 数据库 AI 表结构与 pgvector 基础设施

**Files:**

- Create: `packages/db/src/schema/ai.ts`
- Modify: `packages/db/src/schema/index.ts`
- Create: `packages/db/drizzle/<timestamp>_ai_assistant/migration.sql`（由 `drizzle-kit generate --name ai_assistant` 生成）
- Modify: `docker-compose.dev.yml:5`、`docker-compose.prod.yml:5`、`.github/workflows/ci.yml:18`
- Modify: `docs/deployment.md`、`docs/digitalocean-r2-deploy.md`
- Test: `apps/server/test/integration/ai-schema.test.ts`

**Interfaces:**

- Consumes（Task 1）：`AI_EMBEDDING_DIMENSIONS`、`AI_MESSAGE_ROLES`、`AI_DOCUMENT_STATUSES`。
- Produces（供后续计划使用）：

```ts
// packages/db/src/schema/ai.ts
export const aiMessageRoleEnum = pgEnum('ai_message_role', AI_MESSAGE_ROLES)
export const aiDocumentStatusEnum = pgEnum('ai_document_status', AI_DOCUMENT_STATUSES)
export const aiConversation = pgTable('ai_conversation', {
  id,
  userId,
  title,
  createdAt,
  updatedAt,
})
export const aiMessage = pgTable('ai_message', { id, conversationId, role, content, createdAt })
export const aiKnowledgeDocument = pgTable('ai_knowledge_document', {
  id,
  title,
  fileName,
  mimeType,
  sizeBytes,
  sourceText,
  status,
  errorMessage,
  chunkCount,
  createdBy,
  createdAt,
  updatedAt,
})
export const aiKnowledgeChunk = pgTable('ai_knowledge_chunk', {
  id,
  documentId,
  chunkIndex,
  content,
  embedding,
  createdAt,
})
```

精确列与约束：

| 表                      | 列与约束                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ai_conversation`       | `id text PK default uuidv7()`；`user_id text not null FK user.id onDelete cascade`；`title text not null` + check `char_length(btrim(title)) > 0`；`created_at`/`updated_at timestamptz defaultNow not null`；索引 `(user_id, updated_at)`（名 `ai_conversation_user_id_updated_at_idx`）与 `(user_id, id)`（`ai_conversation_user_id_id_idx`）                                                                                                                                          |
| `ai_message`            | `id text PK default uuidv7()`；`conversation_id text not null FK ai_conversation.id onDelete cascade`；`role ai_message_role not null`；`content text not null`；`created_at timestamptz defaultNow not null`；索引 `(conversation_id, created_at, id)`（`ai_message_conversation_id_created_at_id_idx`）                                                                                                                                                                                |
| `ai_knowledge_document` | `id text PK default uuidv7()`；`title`/`file_name`/`mime_type`/`source_text text not null`；`size_bytes integer not null` + check `size_bytes > 0`；`status ai_document_status not null default 'pending'`；`error_message text`；`chunk_count integer not null default 0`；`created_by text FK user.id onDelete set null`；时间戳；索引 `status`（`ai_knowledge_document_status_idx`）、`updated_at`（`ai_knowledge_document_updated_at_idx`）；check `title`/`file_name` 去空白非空    |
| `ai_knowledge_chunk`    | `id text PK default uuidv7()`；`document_id text not null FK ai_knowledge_document.id onDelete cascade`；`chunk_index integer not null`；`content text not null`；`embedding vector('embedding', { dimensions: AI_EMBEDDING_DIMENSIONS }).notNull()`；`created_at`；唯一约束 `(document_id, chunk_index)`（`ai_knowledge_chunk_document_id_chunk_index_unique`）；HNSW 索引 `ai_knowledge_chunk_embedding_hnsw_idx`：`index(...).using('hnsw', table.embedding.op('vector_cosine_ops'))` |

- 迁移 SQL 首行必须是 `CREATE EXTENSION IF NOT EXISTS vector;`（由人工在生成的 SQL 顶部补充，其余结构不改）。
- Compose 与 CI 的 PostgreSQL 镜像统一改为 `pgvector/pgvector:pg19`，数据卷挂载保持 `/var/lib/postgresql` 不变。

- [ ] **Step 1: 编写失败的迁移验证集成测试**

创建 `apps/server/test/integration/ai-schema.test.ts`：

```ts
import { fileURLToPath } from 'node:url'
import { createDatabase, schema } from '@repo/db'
import { sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { dropScopedTestDatabase, loadScopedTestDatabaseUrl } from './helpers.js'

const databaseUrl = loadScopedTestDatabaseUrl('ai_schema')
const { db, pool } = createDatabase(databaseUrl)

beforeAll(async () => {
  await dropScopedTestDatabase(databaseUrl)
  const adminUrl = new URL(databaseUrl)
  adminUrl.pathname = '/postgres'
  const admin = createDatabase(adminUrl.toString())
  await admin.db.execute(sql.raw(`CREATE DATABASE "${new URL(databaseUrl).pathname.slice(1)}"`))
  await admin.pool.end()
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

afterAll(async () => {
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('AI 数据表迁移', () => {
  it('启用 vector 扩展并创建 vector(1536) 列与 HNSW 余弦索引', async () => {
    const ext = await db.execute(sql`SELECT extname FROM pg_extension WHERE extname = 'vector'`)
    expect(ext.rows).toHaveLength(1)
    const index = await db.execute(
      sql`SELECT indexdef FROM pg_indexes WHERE indexname = 'ai_knowledge_chunk_embedding_hnsw_idx'`,
    )
    expect(String(index.rows[0]?.indexdef)).toContain('USING hnsw')
    expect(String(index.rows[0]?.indexdef)).toContain('vector_cosine_ops')
    const column = await db.execute(sql`
      SELECT format_type(atttypid, atttypmod) AS type
      FROM pg_attribute
      WHERE attrelid = 'ai_knowledge_chunk'::regclass AND attname = 'embedding'
    `)
    expect(column.rows[0]?.type).toBe('vector(1536)')
  })

  it('管理员注销后知识文档保留且 created_by 置空', async () => {
    await db
      .insert(schema.user)
      .values({ id: 'admin-1', name: 'Admin', email: 'admin@example.com' })
    await db.insert(schema.aiKnowledgeDocument).values({
      title: '手册',
      fileName: 'manual.md',
      mimeType: 'text/markdown',
      sizeBytes: 12,
      sourceText: '# 标题',
      createdBy: 'admin-1',
    })
    await db.delete(schema.user).where(sql`id = 'admin-1'`)
    const rows = await db.select().from(schema.aiKnowledgeDocument)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.createdBy).toBeNull()
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/integration/ai-schema.test.ts`  
Expected: FAIL，`@repo/db` 没有 `aiKnowledgeDocument` 导出。

- [ ] **Step 3: 切换 pgvector 镜像并重启本地 Postgres**

1. 将 `docker-compose.dev.yml`、`docker-compose.prod.yml` 的 postgres 镜像改为 `pgvector/pgvector:pg19`；`.github/workflows/ci.yml` 的 postgres service 镜像同步改为 `pgvector/pgvector:pg19`。
2. 执行 `docker compose -f docker-compose.dev.yml up -d postgres` 让容器以新镜像重建（现有 `postgres-data` 数据卷可直接沿用）。
3. 在 `docs/deployment.md` 补充「升级到 pgvector 镜像」说明：停止服务后更改镜像重新 `up -d`，数据卷无需删除，启动时 `migrate` 自动执行 `CREATE EXTENSION IF NOT EXISTS vector;`；并在环境变量表补充 AI 与管理员变量（变量清单与 Task 3 一致）。

- [ ] **Step 4: 创建 `packages/db/src/schema/ai.ts` 并生成迁移**

按 Interfaces 的列、约束、索引定义实现四张表，并在 `packages/db/src/schema/index.ts` 增加 `export * from './ai.js'`。运行：

```bash
pnpm --filter @repo/db exec drizzle-kit generate --name ai_assistant
```

打开生成的 `packages/db/drizzle/<timestamp>_ai_assistant/migration.sql`，在最顶部插入 `CREATE EXTENSION IF NOT EXISTS vector;`。确认生成 SQL 包含 `vector(1536)` 列、HNSW 索引与唯一约束。

- [ ] **Step 5: 运行迁移集成测试**

Run: `pnpm --filter @repo/db build && pnpm --filter @repo/server exec vitest run test/integration/ai-schema.test.ts`  
Expected: PASS（2 个测试）。

- [ ] **Step 6: 格式化、类型检查并等待确认后提交**

Run: `pnpm exec biome check --write . && pnpm typecheck`  
Expected: 无错误。等待确认后提交：

```bash
git add packages/db docker-compose.dev.yml docker-compose.prod.yml .github/workflows/ci.yml docs/deployment.md docs/digitalocean-r2-deploy.md apps/server/test/integration/ai-schema.test.ts
git commit -m "feat(db): 新增 AI 数据表迁移并切换 pgvector 基础设施"
```

---

### Task 3: 环境变量与管理员身份识别

**Files:**

- Modify: `packages/shared/src/schemas/user.ts`
- Modify: `apps/server/src/config/env.ts`
- Create: `apps/server/src/config/admin-emails.ts`
- Create: `apps/server/src/common/guards/admin.guard.ts`
- Modify: `apps/server/src/modules/auth/auth.service.ts`
- Modify: `apps/server/src/modules/me/me.service.ts`
- Modify: `apps/server/test/modules/auth/auth.service.test.ts`
- Modify: `apps/server/test/modules/me/me.service.test.ts`
- Create: `apps/server/test/config/admin-emails.test.ts`
- Create: `apps/server/test/common/guards/admin.guard.test.ts`
- Modify: `.env.example`、`.env.production.example`、`docker-compose.prod.yml`、`docs/deployment.md`、`docs/digitalocean-r2-deploy.md`

**Interfaces:**

- Produces:

```ts
// packages/shared/src/schemas/user.ts
export const userProfileSchema = z.object({
  id: z.string(), email: z.string(), name: z.string(),
  imageUrl: z.string().nullable(), hasPassword: z.boolean(), isAdmin: z.boolean(),
})

// apps/server/src/config/admin-emails.ts
export const adminEmailsSchema: z.ZodType<string[]> // 逗号分隔、去空白、小写、去重、逐项 z.email() 校验，空值/undefined → []
export function isAdminEmail(email: string, adminEmails: readonly string[]): boolean

// apps/server/src/common/guards/admin.guard.ts
@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean // !request.user?.isAdmin → BusinessException(ErrorCode.Forbidden)
}

// apps/server/src/modules/auth/auth.service.ts
export interface SessionUser { id: string; email: string; isAdmin: boolean }
@Injectable()
export class AuthService {
  constructor(config: ConfigService)
  getSession(headers: IncomingHttpHeaders): Promise<SessionUser | null>
}

// apps/server/src/modules/me/me.service.ts
@Injectable()
export class MeService {
  constructor(repository: MeRepository, storage: StorageService, taskCache: TaskCacheService, config: ConfigService)
  // getProfile/updateProfile/updateAvatar 返回的 UserProfileDto 增加 isAdmin: isAdminEmail(row.email, config.get('ADMIN_EMAILS'))
}
```

- `env.ts` 新增字段：
  - `GOOGLE_GENERATIVE_AI_API_KEY: optionalString()`
  - `AI_MODEL: z.preprocess(emptyToUndefined, z.string().min(1).default(AI_DEFAULT_CHAT_MODEL))`
  - `AI_EMBEDDING_MODEL: z.preprocess(emptyToUndefined, z.string().min(1).default(AI_DEFAULT_EMBEDDING_MODEL))`
  - `ADMIN_EMAILS: adminEmailsSchema`

- [ ] **Step 1: 编写失败的管理员配置与权限单测**

创建 `apps/server/test/config/admin-emails.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { adminEmailsSchema, isAdminEmail } from '../../src/config/admin-emails.js'

describe('adminEmailsSchema', () => {
  it('按逗号拆分、去空白、转小写并去重', () => {
    expect(
      adminEmailsSchema.parse(' Admin@Example.com , , admin@example.com, second@example.com '),
    ).toEqual(['admin@example.com', 'second@example.com'])
  })

  it('未配置或空白字符串解析为空数组', () => {
    expect(adminEmailsSchema.parse(undefined)).toEqual([])
    expect(adminEmailsSchema.parse('')).toEqual([])
    expect(adminEmailsSchema.parse('   ')).toEqual([])
  })

  it('包含非法邮箱时校验失败', () => {
    expect(adminEmailsSchema.safeParse('admin@example.com, not-an-email').success).toBe(false)
  })

  it('isAdminEmail 忽略大小写与首尾空白', () => {
    expect(isAdminEmail(' Admin@Example.com ', ['admin@example.com'])).toBe(true)
    expect(isAdminEmail('user@example.com', ['admin@example.com'])).toBe(false)
  })
})
```

创建 `apps/server/test/common/guards/admin.guard.test.ts`：

```ts
import { type ExecutionContext, HttpStatus } from '@nestjs/common'
import { ErrorCode, MessageKey } from '@repo/shared'
import { describe, expect, it } from 'vitest'
import { BusinessException } from '../../../src/common/exceptions/business.exception.js'
import { AdminGuard } from '../../../src/common/guards/admin.guard.js'
import type { AuthenticatedRequest } from '../../../src/common/decorators/current-user.decorators.js'

function contextFor(user: unknown): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) as Partial<AuthenticatedRequest> }),
  } as unknown as ExecutionContext
}

describe('AdminGuard', () => {
  const guard = new AdminGuard()

  it('管理员放行', () => {
    expect(
      guard.canActivate(contextFor({ id: 'u1', email: 'admin@example.com', isAdmin: true })),
    ).toBe(true)
  })

  it('非管理员抛出 403 Forbidden', () => {
    expect(() =>
      guard.canActivate(contextFor({ id: 'u2', email: 'u@example.com', isAdmin: false })),
    ).toThrow(BusinessException)
    try {
      guard.canActivate(contextFor({ id: 'u2', email: 'u@example.com', isAdmin: false }))
    } catch (error) {
      expect((error as BusinessException).code).toBe(ErrorCode.Forbidden)
      expect((error as BusinessException).messageKey).toBe(MessageKey.Forbidden)
      expect((error as BusinessException).getStatus()).toBe(HttpStatus.FORBIDDEN)
    }
  })

  it('request 上没有用户时同样拒绝', () => {
    expect(() => guard.canActivate(contextFor(undefined))).toThrow(BusinessException)
  })
})
```

更新 `apps/server/test/modules/auth/auth.service.test.ts` 中的构造与断言：

```ts
import type { ConfigService } from '../../../src/config/config.service.js'
// const service = new AuthService({ get: () => ['admin@example.com'] } as unknown as ConfigService)
// 管理员邮箱 getSession 返回 { id, email, isAdmin: true }；普通邮箱 isAdmin: false
```

更新 `apps/server/test/modules/me/me.service.test.ts` 的 `createService()`：注入第 4 个参数 `{ get: () => ['admin@example.com'] } as unknown as ConfigService`，并断言 `getProfile` 返回对象含 `isAdmin: true/false`（按行 `email`）。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/shared build && pnpm --filter @repo/server exec vitest run test/config/admin-emails.test.ts test/common/guards/admin.guard.test.ts test/modules/auth/auth.service.test.ts test/modules/me/me.service.test.ts`  
Expected: FAIL，缺少 `admin-emails.ts`、`admin.guard.ts` 且 `UserProfileDto` 无 `isAdmin`。

- [ ] **Step 3: 实现环境变量、管理员识别与 Guard**

1. 在 `packages/shared/src/schemas/user.ts` 为 `userProfileSchema` 增加 `isAdmin: z.boolean()`。
2. 创建 `AdminGuard`（读取 `context.switchToHttp().getRequest<AuthenticatedRequest>().user`，`!user?.isAdmin` 抛 `BusinessException(ErrorCode.Forbidden)`；`request.user` 类型用可选访问，缺失用户同样拒绝）。
3. 在 `env.ts` 引入 `AI_DEFAULT_CHAT_MODEL`、`AI_DEFAULT_EMBEDDING_MODEL` 并新增四个字段；`ADMIN_EMAILS` 使用 `adminEmailsSchema`。
4. `AuthService` 构造函数注入 `ConfigService`，`getSession` 返回对象增加 `isAdmin: isAdminEmail(session.user.email, config.get('ADMIN_EMAILS'))`；注意 `auth.service.test.ts` 中 mock 的 `auth` 模块不变。
5. `MeService` 构造函数注入 `ConfigService`，`toProfileDto` 增加 `isAdmin`；确认 `MeModule` 无需改动（`ConfigModule` 为 `@Global`）。
6. 同步环境变量模板与文档：
   - `.env.example` 末尾追加：

     ```dotenv
     GOOGLE_GENERATIVE_AI_API_KEY=
     AI_MODEL=gemini-3.6-flash
     AI_EMBEDDING_MODEL=gemini-embedding-2
     ADMIN_EMAILS=
     ```
   - `.env.production.example` 追加相同的 4 个变量（Key 留空）。
   - `docker-compose.prod.yml` 的 `server.environment` 追加 `GOOGLE_GENERATIVE_AI_API_KEY: ${GOOGLE_GENERATIVE_AI_API_KEY:-}`、`AI_MODEL: ${AI_MODEL:-gemini-3.6-flash}`、`AI_EMBEDDING_MODEL: ${AI_EMBEDDING_MODEL:-gemini-embedding-2}`、`ADMIN_EMAILS: ${ADMIN_EMAILS:-}`。
   - `docs/deployment.md` 环境变量表补充 4 个变量（说明 Key 留空时 AI 功能不可用但应用可启动；`ADMIN_EMAILS` 为空时无管理员）；`docs/digitalocean-r2-deploy.md` 的 `.env.production` 模板同步补充。

- [ ] **Step 4: 运行测试验证通过**

Run: `pnpm --filter @repo/shared build && pnpm --filter @repo/server exec vitest run test/config/admin-emails.test.ts test/common/guards/admin.guard.test.ts test/modules/auth/auth.service.test.ts test/modules/me/me.service.test.ts test/common/guards/auth.guard.test.ts`  
Expected: PASS。

- [ ] **Step 5: 格式化、类型检查并等待确认后提交**

Run: `pnpm exec biome check --write . && pnpm typecheck`  
Expected: 无错误。等待确认后提交：

```bash
git add packages/shared/src/schemas/user.ts apps/server/src/config apps/server/src/common/guards/admin.guard.ts apps/server/src/modules/auth/auth.service.ts apps/server/src/modules/me/me.service.ts apps/server/test/config apps/server/test/common/guards/admin.guard.test.ts apps/server/test/modules/auth/auth.service.test.ts apps/server/test/modules/me/me.service.test.ts .env.example .env.production.example docker-compose.prod.yml docs/deployment.md docs/digitalocean-r2-deploy.md
git commit -m "feat(server): 新增 AI 环境变量配置与管理员身份识别"
```

---

### Task 4: 任务列表支持 dueFrom / dueTo 时间范围过滤

**Files:**

- Modify: `packages/shared/src/schemas/task.ts:50-57`
- Modify: `apps/server/src/modules/tasks/task.repository.ts:68-110`
- Modify: `apps/server/src/modules/cache/task-cache.service.ts:27-41`
- Modify: `apps/server/test/modules/cache/task-cache.service.test.ts`
- Modify: `apps/server/test/integration/tasks.test.ts`

**Interfaces:**

- Produces：`TaskListQuery` 增加 `dueFrom?: string`、`dueTo?: string`；Repository 条件为 `dueAt >= dueFrom`、`dueAt <= dueTo`（闭区间，`dueAt` 为空的任务自然被排除）；`taskListCacheKey` 将 `dueFrom ?? null`、`dueTo ?? null` 纳入哈希输入。
- 供后续 AI 工具 `list_tasks` 与现有前端查询共用。

- [ ] **Step 1: 编写失败的缓存键与集成测试**

1. 在 `apps/server/test/modules/cache/task-cache.service.test.ts` 的 `variants` 数组追加：

```ts
{ ...baseQuery, dueFrom: '2026-12-28T00:00:00.000Z' },
{ ...baseQuery, dueTo: '2027-01-04T00:00:00.000Z' },
```

2. 在 `apps/server/test/integration/tasks.test.ts` 末尾追加（复用该文件已有的 `service`、`schema`、`db`）：

```ts
it('按 dueFrom / dueTo 闭区间过滤任务并排除无截止时间任务', async () => {
  await db.insert(schema.task).values([
    {
      userId: 'u1',
      title: '范围内',
      status: 'todo',
      priority: 'medium',
      dueAt: new Date('2026-12-30T10:00:00.000Z'),
    },
    {
      userId: 'u1',
      title: '边界',
      status: 'todo',
      priority: 'medium',
      dueAt: new Date('2027-01-04T00:00:00.000Z'),
    },
    {
      userId: 'u1',
      title: '范围外',
      status: 'todo',
      priority: 'medium',
      dueAt: new Date('2027-01-05T00:00:00.000Z'),
    },
    { userId: 'u1', title: '无截止', status: 'todo', priority: 'medium', dueAt: null },
  ])
  const result = await service.list('u1', {
    page: 1,
    pageSize: 20,
    sortBy: 'dueAt',
    sortOrder: 'asc',
    dueFrom: '2026-12-28T00:00:00.000Z',
    dueTo: '2027-01-04T00:00:00.000Z',
  })
  expect(result.total).toBe(2)
  expect(result.items.map((item) => item.title)).toEqual(['范围内', '边界'])
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/cache/task-cache.service.test.ts test/integration/tasks.test.ts`  
Expected: FAIL，缓存键对 `dueFrom`/`dueTo` 变体未产生不同 key，且集成测试断言 `total` 为 4 而非 2。

- [ ] **Step 3: 实现时间范围过滤与缓存键**

1. `packages/shared/src/schemas/task.ts` 的 `taskListQuerySchema` 增加：

   ```ts
   dueFrom: z.iso.datetime({ offset: true }).optional(),
   dueTo: z.iso.datetime({ offset: true }).optional(),
   ```
2. `task.repository.ts` 引入 `gte`、`lte`，在 `listVisibleToUser` 的条件中：
   - `query.dueFrom` 存在时 push `gte(schema.task.dueAt, new Date(query.dueFrom))`
   - `query.dueTo` 存在时 push `lte(schema.task.dueAt, new Date(query.dueTo))`
3. `task-cache.service.ts` 的 `taskListCacheKey` 在 `normalized` 数组中加入 `query.dueFrom ?? null`、`query.dueTo ?? null`（放在 `q` 之后、`page` 之前）。

- [ ] **Step 4: 运行测试验证通过**

Run: `pnpm --filter @repo/shared build && pnpm --filter @repo/server exec vitest run test/modules/cache/task-cache.service.test.ts test/integration/tasks.test.ts`  
Expected: PASS。

- [ ] **Step 5: 格式化、类型检查并等待确认后提交**

Run: `pnpm exec biome check --write . && pnpm typecheck`  
Expected: 无错误。等待确认后提交：

```bash
git add packages/shared/src/schemas/task.ts apps/server/src/modules/tasks/task.repository.ts apps/server/src/modules/cache/task-cache.service.ts apps/server/test/modules/cache/task-cache.service.test.ts apps/server/test/integration/tasks.test.ts
git commit -m "feat(task): 任务列表支持按截止时间范围过滤"
```
