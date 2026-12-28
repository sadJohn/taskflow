# AI 助手 03：后端知识库 RAG 与管理员知识库接口 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现知识库文档解析（txt/md/pdf/docx）、LangChain 分片、BullMQ 异步 Embedding 索引（无 Redis 时请求内同步兜底）、pgvector 余弦检索与多轮追问查询改写，以及管理员文档上传/列表/重新索引/删除接口。

**Architecture:** 在 `apps/server/src/modules/ai/knowledge/` 下按职责拆分文件解析、分片、入库、检索与队列；`KnowledgeRepository` 用 Drizzle 参数化 SQL 在数据库内执行 `embedding <=> $vector` Top-K 查询（仅 `status = 'ready'` 文档，距离 ≤ 0.75）；`KnowledgeService` 作为检索与文档管理门面，聊天在拼装系统提示词前调用 `retrieveContext` 注入知识库上下文；队列沿用 `NotificationQueueModule` 的条件注册、独立快速失败生产者连接与 Worker 重试/优雅关闭模式。

**Tech Stack:** NestJS、`@nestjs/bullmq`/`bullmq`、Drizzle ORM（pgvector `vector` 列）、`@langchain/textsplitters` + `@langchain/core`、`unpdf`、`mammoth`、Vercel AI SDK `embedMany`/`generateText`、Vitest。

**Spec:** `/Users/wangty/Workspace/taskflow/AI_ASSISTANT_SPEC.md`（第 3、5、6 章）

## Global Constraints

- 依赖按需引入，仅在需要它们的任务中安装：Task 1 安装 `unpdf`、`mammoth`；Task 2 安装 `@langchain/textsplitters`、`@langchain/core`。
- 文件限制固定值：允许扩展名 `.md`/`.markdown`/`.txt`/`.pdf`/`.docx`；单文件上限 5MB（超出返回 413 的 `AI_DOCUMENT_TOO_LARGE`）；提取文本上限 20 万字符（`AI_DOCUMENT_TEXT_TOO_LONG`）；空文本返回 `AI_DOCUMENT_EMPTY_TEXT`。
- 分片统一使用 LangChain 分片器（禁止手写分片算法）：Markdown 用 `MarkdownTextSplitter`，其余用 `RecursiveCharacterTextSplitter`，分隔符固定 `["\n\n", "\n", "。", "！", "？", "；", ". ", " ", ""]`，`chunkSize = 800`、`chunkOverlap = 120`。
- 向量维度固定 `AI_EMBEDDING_DIMENSIONS = 1536`；检索 SQL 全部参数化，禁止拼接用户输入。
- 未配置 Embedding 模型时：上传/重新索引抛 `BusinessException(ErrorCode.AiEmbeddingUnavailable)`（503）；聊天检索返回 `hasKnowledgeBase: false` 并跳过，不影响对话。
- 外部网络与嵌入调用不放进数据库事务；数据库多步写入（替换分块 + 更新 ready 状态）放在同一事务中。
- Repository 方法统一支持可选 `DbExecutor`，未命中返回 `null`；分块写入使用事务连接。
- 每个任务完成时：运行对应测试 + `pnpm exec biome check --write .` + `pnpm typecheck`，展示改动等待用户确认后再提交（一个任务一个 commit）。

## Review Focus

- **非支持格式/空文本/超限文件**：上传超过 5MB 字节流必须在读取阶段立刻拒绝并返回 413，不把大文件读入内存；不支持的扩展名、提取为空、提取超 20 万字符分别返回专属错误码与中英文文案——Task 1 单测覆盖（含超过上限的流式字节块）。
- **超长无分隔符段落与中文分片**：没有分隔符的长字符串仍能被逐级回退切分并保留重叠窗口，空白分片被过滤且序号连续——Task 2 单测覆盖。
- **索引失败状态与重新索引**：Embedding 抛错时文档必须落到 `failed` 并写入 `error_message`，不留下半截分块；重新索引必须清空旧分块、重置 `pending` 后再执行——Task 3/Task 6 单测覆盖。
- **多轮追问改写超时/失败回退**：没有历史消息时不调用模型；有历史时最近 6 条与最新提问送入改写，改写抛错、超时或返回空内容时回退原始提问，且最终回答仍使用真实历史——Task 4 单测覆盖。
- **pgvector 检索范围与阈值**：检索只命中 `status = 'ready'` 的文档、按余弦距离升序取 Top 5、距离大于 0.75 的结果被排除，`score = 1 - distance`——Task 4 的集成测试覆盖。
- **向量索引失败不阻断聊天**：Embedding 调用异常时 `retrieveContext` 记录告警并返回空上下文，聊天继续进行——Task 4 单测覆盖。

---

## 文件结构总览

**`apps/server`**

- 新增 `src/modules/ai/knowledge/knowledge-file.ts`：扩展名识别、MIME 映射、流式限长读取、文本提取与校验。
- 新增 `src/modules/ai/knowledge/knowledge-chunker.ts`：LangChain 分片封装。
- 新增 `src/modules/ai/knowledge/knowledge.repository.ts`：文档与分块数据访问、pgvector 检索。
- 新增 `src/modules/ai/knowledge/knowledge-ingestion.service.ts`：清理旧分块 → 分片 → Embedding → 写分块 → 状态迁移。
- 新增 `src/modules/ai/knowledge/knowledge-query-rewriter.ts`：多轮追问查询改写。
- 新增 `src/modules/ai/knowledge/knowledge.service.ts`：检索门面 + 文档管理门面。
- 新增 `src/modules/ai/knowledge/knowledge.module.ts`。
- 新增 `src/modules/ai/knowledge/knowledge-queue.constants.ts`、`knowledge-enqueuer.ts`、`knowledge-queue.service.ts`、`knowledge.processor.ts`、`knowledge-queue.module.ts`。
- 新增 `src/modules/ai/knowledge/knowledge.controller.ts`：`/api/ai/admin/documents`。
- 修改 `src/modules/ai/ai.service.ts`：聊天注入检索上下文。
- 修改 `src/common/lifecycle/shutdown.service.ts`：关闭知识库队列生产者。
- 修改 `src/app.module.ts`：注册 `KnowledgeQueueModule.register()`。
- 修改 `package.json`：新增 `unpdf`、`mammoth`、`@langchain/textsplitters`、`@langchain/core`。
- 测试：`test/modules/ai/knowledge-file.test.ts`、`knowledge-chunker.test.ts`、`knowledge-ingestion.service.test.ts`、`knowledge-query-rewriter.test.ts`、`knowledge.service.test.ts`、`knowledge.processor.test.ts`、`knowledge.controller.test.ts`；`test/integration/knowledge-retrieval.test.ts`；修改 `test/modules/ai/ai.service.test.ts`、`test/common/lifecycle/shutdown.service.test.ts`。

---

### Task 1: 文件识别、流式限长读取与文本提取

**Files:**

- Modify: `apps/server/package.json`
- Create: `apps/server/src/modules/ai/knowledge/knowledge-file.ts`
- Test: `apps/server/test/modules/ai/knowledge-file.test.ts`

**Interfaces:**

- Consumes：`AI_KNOWLEDGE_EXTENSIONS`、`AI_KNOWLEDGE_MAX_BYTES`、`AI_KNOWLEDGE_MAX_TEXT_CHARS`、`ErrorCode.AiUnsupportedFileType/AiDocumentTooLarge/AiDocumentEmptyText/AiDocumentTextTooLong`。
- Produces：

```ts
// apps/server/src/modules/ai/knowledge/knowledge-file.ts
export interface ExtractedKnowledgeFile {
  extension: AllowedKnowledgeExtension
  mimeType: string
  sizeBytes: number
  text: string
}
export function detectKnowledgeExtension(fileName: string): AllowedKnowledgeExtension
export function resolveKnowledgeMimeType(extension: AllowedKnowledgeExtension): string
export async function readKnowledgeUploadBody(
  stream: AsyncIterable<Uint8Array>,
  maxBytes?: number,
): Promise<Uint8Array>
export async function extractKnowledgeText(input: {
  fileName: string
  bytes: Uint8Array
}): Promise<ExtractedKnowledgeFile>
```

- 固定映射：`md|markdown → text/markdown`，`txt → text/plain`，`pdf → application/pdf`，`docx → application/vnd.openxmlformats-officedocument.wordprocessingml.document`。
- 错误固定：不支持的扩展名（含无扩展名）→ `ErrorCode.AiUnsupportedFileType`；字节数 > 5MB → `ErrorCode.AiDocumentTooLarge`（params `{ maxMb: 5 }`，HTTP 413）；字节为空或提取后文本为空 → `ErrorCode.AiDocumentEmptyText`；文本长度 > 200000 → `ErrorCode.AiDocumentTextTooLong`（params `{ maxChars: 200000 }`）。
- 解析实现：文本类 `new TextDecoder('utf-8').decode(bytes)`；PDF 用 `unpdf` 的 `extractText(bytes, { mergePages: true })` 取 `text`；DOCX 用 `mammoth.extractRawText({ buffer: Buffer.from(bytes) })` 取 `value`。文本统一把 `\r\n`/`\r` 归一为 `\n` 并 `trim`，再判断是否为空/超长。

- [ ] **Step 1: 安装依赖**

```bash
pnpm --filter @repo/server add unpdf mammoth
```

用途：`unpdf` 提取 PDF 文本，`mammoth` 提取 DOCX 原始文本（规格指定的 AI 文档解析库）。

- [ ] **Step 2: 编写失败的文件解析单测**

创建 `apps/server/test/modules/ai/knowledge-file.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest'
import { AI_KNOWLEDGE_MAX_BYTES } from '@repo/shared'

const { extractTextMock, extractRawTextMock } = vi.hoisted(() => ({
  extractTextMock: vi.fn(),
  extractRawTextMock: vi.fn(),
}))
vi.mock('unpdf', () => ({ extractText: extractTextMock }))
vi.mock('mammoth', () => ({
  default: { extractRawText: extractRawTextMock },
  extractRawText: extractRawTextMock,
}))

import {
  detectKnowledgeExtension,
  extractKnowledgeText,
  readKnowledgeUploadBody,
  resolveKnowledgeMimeType,
} from '../../../src/modules/ai/knowledge/knowledge-file.js'

function streamOf(chunks: string[]): AsyncIterable<Uint8Array> {
  return (async function* () {
    for (const chunk of chunks) yield new TextEncoder().encode(chunk)
  })()
}

describe('knowledge-file', () => {
  it('识别扩展名并映射 MIME，不支持或无扩展名时抛业务错误', () => {
    expect(detectKnowledgeExtension('Guide.MD')).toBe('md')
    expect(detectKnowledgeExtension('faq.markdown')).toBe('markdown')
    expect(resolveKnowledgeMimeType('pdf')).toBe('application/pdf')
    expect(resolveKnowledgeMimeType('docx')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
    expect(() => detectKnowledgeExtension('archive.zip')).toThrowError(
      expect.objectContaining({ code: 'AI_UNSUPPORTED_FILE_TYPE' }),
    )
    expect(() => detectKnowledgeExtension('README')).toThrowError(
      expect.objectContaining({ code: 'AI_UNSUPPORTED_FILE_TYPE' }),
    )
  })

  it('读取文本类文件并归一化换行与首尾空白', async () => {
    const raw = '  第一行\r\n第二行\r\n  '
    const result = await extractKnowledgeText({
      fileName: 'faq.txt',
      bytes: new TextEncoder().encode(raw),
    })
    expect(result).toMatchObject({
      extension: 'txt',
      mimeType: 'text/plain',
      text: '第一行\n第二行',
      sizeBytes: new TextEncoder().encode(raw).length,
    })
  })

  it('提取 PDF 与 DOCX 文本', async () => {
    extractTextMock.mockResolvedValue({ text: ' PDF 内容 ', totalPages: 1 })
    await expect(
      extractKnowledgeText({ fileName: 'a.pdf', bytes: new Uint8Array([1, 2, 3]) }),
    ).resolves.toMatchObject({ extension: 'pdf', text: 'PDF 内容' })
    expect(extractTextMock).toHaveBeenCalledWith(new Uint8Array([1, 2, 3]), { mergePages: true })

    extractRawTextMock.mockResolvedValue({ value: ' DOCX 内容 ' })
    await expect(
      extractKnowledgeText({ fileName: 'a.docx', bytes: new Uint8Array([4, 5]) }),
    ).resolves.toMatchObject({ extension: 'docx', text: 'DOCX 内容' })
    expect(extractRawTextMock).toHaveBeenCalledWith({ buffer: Buffer.from([4, 5]) })
  })

  it('空文件、空白文本、超长文本分别返回明确错误码', async () => {
    await expect(
      extractKnowledgeText({ fileName: 'empty.txt', bytes: new Uint8Array() }),
    ).rejects.toMatchObject({ code: 'AI_DOCUMENT_EMPTY_TEXT' })
    await expect(
      extractKnowledgeText({ fileName: 'blank.md', bytes: new TextEncoder().encode('  \n ') }),
    ).rejects.toMatchObject({ code: 'AI_DOCUMENT_EMPTY_TEXT' })
    await expect(
      extractKnowledgeText({
        fileName: 'long.txt',
        bytes: new TextEncoder().encode('a'.repeat(200_001)),
      }),
    ).rejects.toMatchObject({ code: 'AI_DOCUMENT_TEXT_TOO_LONG' })
  })

  it('流式读取超过 5MB 立即拒绝并返回 413 业务错误', async () => {
    const big = new Uint8Array(AI_KNOWLEDGE_MAX_BYTES + 1)
    await expect(
      readKnowledgeUploadBody(
        (async function* () {
          yield big.subarray(0, 1024)
          yield big.subarray(1024)
        })(),
      ),
    ).rejects.toMatchObject({
      code: 'AI_DOCUMENT_TOO_LARGE',
      messageKey: 'ai.error.document_too_large',
    })
  })

  it('流式读取合并多个字节块', async () => {
    const bytes = await readKnowledgeUploadBody(streamOf(['hello', ' ', 'world']))
    expect(new TextDecoder().decode(bytes)).toBe('hello world')
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/ai/knowledge-file.test.ts`  
Expected: FAIL，模块不存在。

- [ ] **Step 4: 实现 knowledge-file.ts**

按 Interfaces 实现。`readKnowledgeUploadBody` 逐块累加长度，超过 `maxBytes` 立即抛错并停止迭代；`extractKnowledgeText` 先校验扩展名与字节数（> 5MB 同样抛 `AiDocumentTooLarge`），再按扩展名提取，归一化文本后校验空与长度上限。

- [ ] **Step 5: 运行测试验证通过**

Run: `pnpm --filter @repo/server exec vitest run test/modules/ai/knowledge-file.test.ts`  
Expected: PASS。

- [ ] **Step 6: 格式化、类型检查并等待确认后提交**

Run: `pnpm exec biome check --write . && pnpm typecheck`  
Expected: 无错误。等待确认后提交：

```bash
git add apps/server/package.json pnpm-lock.yaml apps/server/src/modules/ai/knowledge/knowledge-file.ts apps/server/test/modules/ai/knowledge-file.test.ts
git commit -m "feat(ai): 支持知识文档格式识别与文本提取"
```

---

### Task 2: LangChain 分片封装

**Files:**

- Modify: `apps/server/package.json`
- Create: `apps/server/src/modules/ai/knowledge/knowledge-chunker.ts`
- Test: `apps/server/test/modules/ai/knowledge-chunker.test.ts`

**Interfaces:**

- Consumes：`detectKnowledgeExtension`（Task 1）。
- Produces：

```ts
// apps/server/src/modules/ai/knowledge/knowledge-chunker.ts
export const KNOWLEDGE_CHUNK_SIZE = 800
export const KNOWLEDGE_CHUNK_OVERLAP = 120
export const KNOWLEDGE_TEXT_SEPARATORS = [
  '\n\n',
  '\n',
  '。',
  '！',
  '？',
  '；',
  '. ',
  ' ',
  '',
] as const
export interface KnowledgeChunk {
  index: number
  content: string
}
export async function splitKnowledgeText(fileName: string, text: string): Promise<KnowledgeChunk[]>
```

- Markdown 类文件（扩展名 `md`/`markdown`）使用 `MarkdownTextSplitter({ chunkSize, chunkOverlap })`；其他使用 `RecursiveCharacterTextSplitter({ chunkSize, chunkOverlap, separators: [...KNOWLEDGE_TEXT_SEPARATORS] })`；均调用 `splitText(text)`。
- 清洗规则：每片把 `\r\n` 归一 `\n`、连续 3 个及以上换行折叠为 `\n\n`、`trim()`；过滤空串；按过滤后的顺序重新编号 `index = 0, 1, ...`。空/纯空白文本直接返回 `[]`（不调用分片器）。

- [ ] **Step 1: 安装依赖**

```bash
pnpm --filter @repo/server add @langchain/textsplitters @langchain/core
```

用途：规格指定的 LangChain 分片器（`MarkdownTextSplitter` / `RecursiveCharacterTextSplitter`），不自行实现分片算法。

- [ ] **Step 2: 编写失败的分片单测**

创建 `apps/server/test/modules/ai/knowledge-chunker.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import {
  KNOWLEDGE_CHUNK_OVERLAP,
  KNOWLEDGE_CHUNK_SIZE,
  splitKnowledgeText,
} from '../../../src/modules/ai/knowledge/knowledge-chunker.js'

describe('splitKnowledgeText', () => {
  it('空文本与纯空白文本返回空数组', async () => {
    await expect(splitKnowledgeText('a.txt', '')).resolves.toEqual([])
    await expect(splitKnowledgeText('a.md', '  \n\n  ')).resolves.toEqual([])
  })

  it('超长无分隔符文本逐级回退切分并保留重叠窗口', async () => {
    const text = 'A'.repeat(KNOWLEDGE_CHUNK_SIZE + 200)
    const chunks = await splitKnowledgeText('long.txt', text)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.map((chunk) => chunk.index)).toEqual(chunks.map((_, index) => index))
    expect(chunks.every((chunk) => chunk.content.length > 0)).toBe(true)
    const first = chunks[0]?.content ?? ''
    const second = chunks[1]?.content ?? ''
    expect(first.slice(-KNOWLEDGE_CHUNK_OVERLAP)).toBe(second.slice(0, KNOWLEDGE_CHUNK_OVERLAP))
  })

  it('中文长段落按中文分隔符切分且每段不超过分片大小', async () => {
    const sentence = '这是一个用于测试中文分片逻辑的句子。'
    const text = Array.from({ length: 120 }, () => sentence).join('')
    const chunks = await splitKnowledgeText('faq.txt', text)
    expect(chunks.length).toBeGreaterThan(1)
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(KNOWLEDGE_CHUNK_SIZE)
      expect(chunk.content).toBe(chunk.content.trim())
    }
  })

  it('Markdown 文档按标题结构切分并去除多余空行', async () => {
    const section = (title: string) =>
      `# ${title}\n\n${Array.from({ length: 60 }, () => '详细介绍该功能的用途与操作步骤。').join('')}`
    const markdown = `${section('创建项目')}\n\n\n\n${section('添加成员')}`
    const chunks = await splitKnowledgeText('manual.md', markdown)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.some((chunk) => chunk.content.includes('# 创建项目'))).toBe(true)
    expect(chunks.some((chunk) => chunk.content.includes('# 添加成员'))).toBe(true)
    expect(chunks.every((chunk) => !chunk.content.includes('\n\n\n'))).toBe(true)
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/ai/knowledge-chunker.test.ts`  
Expected: FAIL，模块不存在。

- [ ] **Step 4: 实现 knowledge-chunker.ts**

按 Interfaces 实现；`detectKnowledgeExtension` 对未知扩展名会抛错，分片器内部先根据 `fileName.toLowerCase().endsWith('.md') || endsWith('.markdown')` 选择分片器（避免对已解析文本的重复校验干扰）。若分片器异常则让错误上抛由上层落 failed 状态。

- [ ] **Step 5: 运行测试验证通过**

Run: `pnpm --filter @repo/server exec vitest run test/modules/ai/knowledge-chunker.test.ts`  
Expected: PASS。

- [ ] **Step 6: 格式化、类型检查并等待确认后提交**

Run: `pnpm exec biome check --write . && pnpm typecheck`  
Expected: 无错误。等待确认后提交：

```bash
git add apps/server/package.json pnpm-lock.yaml apps/server/src/modules/ai/knowledge/knowledge-chunker.ts apps/server/test/modules/ai/knowledge-chunker.test.ts
git commit -m "feat(ai): 使用 LangChain 封装知识文档分片"
```

---

### Task 3: 知识库 Repository 与索引入库服务

**Files:**

- Create: `apps/server/src/modules/ai/knowledge/knowledge.repository.ts`
- Create: `apps/server/src/modules/ai/knowledge/knowledge-ingestion.service.ts`
- Test: `apps/server/test/modules/ai/knowledge-ingestion.service.test.ts`

**Interfaces:**

- Consumes：`DATABASE`、`schema.aiKnowledgeDocument`/`schema.aiKnowledgeChunk`、`DatabaseTransactionService.run`、`AiModelService.embedDocuments`、`splitKnowledgeText`、`translate`。
- Produces：

```ts
// apps/server/src/modules/ai/knowledge/knowledge.repository.ts
export type AiKnowledgeDocumentRow = typeof schema.aiKnowledgeDocument.$inferSelect
export type AiKnowledgeChunkRow = typeof schema.aiKnowledgeChunk.$inferSelect
export interface CreateKnowledgeDocumentRecord {
  title: string
  fileName: string
  mimeType: string
  sizeBytes: number
  sourceText: string
  createdBy: string | null
}
export interface UpdateKnowledgeDocumentRecord {
  status?: AiDocumentStatus
  errorMessage?: string | null
  chunkCount?: number
}
export interface CreateKnowledgeChunkRecord {
  documentId: string
  chunkIndex: number
  content: string
  embedding: number[]
}
export interface KnowledgeSearchHit {
  title: string
  content: string
  score: number
}
@Injectable()
export class KnowledgeRepository {
  constructor(@Inject(DATABASE) db: Database)
  createDocument(
    input: CreateKnowledgeDocumentRecord,
    executor?: DbExecutor,
  ): Promise<AiKnowledgeDocumentRow>
  findDocumentById(id: string, executor?: DbExecutor): Promise<AiKnowledgeDocumentRow | null>
  listDocuments(
    query: PaginationQuery,
    executor?: DbExecutor,
  ): Promise<{ items: AiKnowledgeDocumentRow[]; total: number }>
  updateDocument(
    id: string,
    patch: UpdateKnowledgeDocumentRecord,
    executor?: DbExecutor,
  ): Promise<AiKnowledgeDocumentRow | null>
  deleteDocument(id: string): Promise<boolean>
  deleteChunks(documentId: string, executor?: DbExecutor): Promise<void>
  insertChunks(records: CreateKnowledgeChunkRecord[], executor?: DbExecutor): Promise<void>
  searchReadyChunks(
    queryVector: number[],
    options: { limit: number; maxDistance: number },
  ): Promise<KnowledgeSearchHit[]>
}

// apps/server/src/modules/ai/knowledge/knowledge-ingestion.service.ts
@Injectable()
export class KnowledgeIngestionService {
  constructor(
    repository: KnowledgeRepository,
    model: AiModelService,
    transactions: DatabaseTransactionService,
  )
  indexDocument(documentId: string): Promise<void>
}
```

- `listDocuments` 按 `updatedAt desc, id desc` 分页；`updateDocument` 自动刷新 `updatedAt: new Date()`；`insertChunks` 用 Drizzle 批量插入并确保 embedding 作为向量写入（`sql` 参数化或 Drizzle `vector` 列直接绑定 number[]；若 ORM 版本不支持直接绑定，使用参数化 `INSERT ... VALUES (..., ${JSON.stringify(values)}::vector)` 并保持参数化）。
- `indexDocument` 流程：查文档（不存在返回并记录 warn）→ 更新 `status: 'processing', errorMessage: null` → `splitKnowledgeText(fileName, sourceText)`（空分片抛 `BusinessException(ErrorCode.AiDocumentEmptyText)`）→ `model.embedDocuments(contents)` → 校验向量数量一致且每个向量长度为 `AI_EMBEDDING_DIMENSIONS`（否则抛普通 `Error('向量维度不一致')`）→ `transactions.run` 内 `deleteChunks`（替换旧分块，避免并发重试残留重复数据，因此插入前先清空）→ `insertChunks` → `updateDocument({ status: 'ready', errorMessage: null, chunkCount: chunks.length })` → 失败时 `updateDocument({ status: 'failed', errorMessage, chunkCount: 0 })` 并**重新抛出错误**（供 BullMQ 重试；同步调用方由 `KnowledgeService` 捕获）。
- 失败摘要 `errorMessage`：`BusinessException` 用 `translate(error.messageKey, { lang: 'zh-CN', params: error.params })`；其他错误固定 `'向量索引生成失败'`，不得写入堆栈。
- `searchReadyChunks` 使用参数化 SQL：关联 `ai_knowledge_document d`，条件 `d.status = 'ready'` 且 `c.embedding <=> ${vectorLiteral}::vector <= ${maxDistance}`，按距离升序 `limit ${options.limit}`，返回 `content`、`title`、`1 - (c.embedding <=> ... ) AS score`。

- [ ] **Step 1: 编写失败的索引服务单测**

创建 `apps/server/test/modules/ai/knowledge-ingestion.service.test.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DatabaseTransactionService } from '../../../src/modules/database/database-transaction.service.js'
import type { AiModelService } from '../../../src/modules/ai/ai-model.service.js'
import type { KnowledgeRepository } from '../../../src/modules/ai/knowledge/knowledge.repository.js'
import { KnowledgeIngestionService } from '../../../src/modules/ai/knowledge/knowledge-ingestion.service.js'

const repositoryMock = {
  findDocumentById: vi.fn(),
  updateDocument: vi.fn(),
  deleteChunks: vi.fn(),
  insertChunks: vi.fn(),
}
const modelMock = { embedDocuments: vi.fn() }
const transactionsMock = {
  run: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback({ tx: true })),
}
const vector = Array.from({ length: 1536 }, () => 0.1)

function createService(): KnowledgeIngestionService {
  return new KnowledgeIngestionService(
    repositoryMock as unknown as KnowledgeRepository,
    modelMock as unknown as AiModelService,
    transactionsMock as unknown as DatabaseTransactionService,
  )
}

const documentRow = {
  id: 'd1',
  title: '手册',
  fileName: 'manual.md',
  mimeType: 'text/markdown',
  sizeBytes: 10,
  sourceText: '内容一。内容二。',
  status: 'pending',
  errorMessage: null,
  chunkCount: 0,
  createdBy: 'u1',
  createdAt: new Date(),
  updatedAt: new Date(),
}

beforeEach(() => vi.clearAllMocks())

describe('KnowledgeIngestionService', () => {
  it('索引成功：processing → 写分块 → ready 并更新 chunk_count', async () => {
    repositoryMock.findDocumentById.mockResolvedValue(documentRow)
    modelMock.embedDocuments.mockResolvedValue([vector])
    const service = createService()
    await service.indexDocument('d1')
    expect(repositoryMock.updateDocument).toHaveBeenNthCalledWith(1, 'd1', {
      status: 'processing',
      errorMessage: null,
    })
    expect(modelMock.embedDocuments).toHaveBeenCalledWith(['内容一。内容二。'])
    expect(transactionsMock.run).toHaveBeenCalled()
    expect(repositoryMock.deleteChunks).toHaveBeenCalledWith('d1', { tx: true })
    expect(repositoryMock.insertChunks).toHaveBeenCalledWith(
      [{ documentId: 'd1', chunkIndex: 0, content: '内容一。内容二。', embedding: vector }],
      { tx: true },
    )
    expect(repositoryMock.updateDocument).toHaveBeenLastCalledWith(
      'd1',
      { status: 'ready', errorMessage: null, chunkCount: 1 },
      { tx: true },
    )
  })

  it('文档不存在时直接返回且不更新状态', async () => {
    repositoryMock.findDocumentById.mockResolvedValue(null)
    await createService().indexDocument('missing')
    expect(repositoryMock.updateDocument).not.toHaveBeenCalled()
    expect(modelMock.embedDocuments).not.toHaveBeenCalled()
  })

  it('Embedding 失败时写入 failed 与安全摘要并重新抛出错误', async () => {
    repositoryMock.findDocumentById.mockResolvedValue(documentRow)
    modelMock.embedDocuments.mockRejectedValue(new Error('gemini 500 stack trace'))
    await expect(createService().indexDocument('d1')).rejects.toThrow('gemini 500 stack trace')
    expect(repositoryMock.updateDocument).toHaveBeenLastCalledWith('d1', {
      status: 'failed',
      errorMessage: '向量索引生成失败',
      chunkCount: 0,
    })
    expect(repositoryMock.insertChunks).not.toHaveBeenCalled()
  })

  it('向量数量或维度不一致时失败', async () => {
    repositoryMock.findDocumentById.mockResolvedValue(documentRow)
    modelMock.embedDocuments.mockResolvedValue([vector, vector])
    await expect(createService().indexDocument('d1')).rejects.toThrow('向量数量不一致')
    modelMock.embedDocuments.mockResolvedValue([[0.1, 0.2]])
    await expect(createService().indexDocument('d1')).rejects.toThrow('向量维度不一致')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/ai/knowledge-ingestion.service.test.ts`  
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 KnowledgeRepository 与 KnowledgeIngestionService**

按 Interfaces 实现；`searchReadyChunks` 的向量字面量用 `JSON.stringify(queryVector)` 作为绑定参数，不拼接用户输入（该值仅由服务端 Embedding 产出，仍通过参数绑定避免 SQL 注入）。嵌入写入沿用参数化绑定，禁止 `sql.raw`。

- [ ] **Step 4: 运行测试验证通过**

Run: `pnpm --filter @repo/server exec vitest run test/modules/ai/knowledge-ingestion.service.test.ts`  
Expected: PASS。

- [ ] **Step 5: 格式化、类型检查并等待确认后提交**

Run: `pnpm exec biome check --write . && pnpm typecheck`  
Expected: 无错误。等待确认后提交：

```bash
git add apps/server/src/modules/ai/knowledge/knowledge.repository.ts apps/server/src/modules/ai/knowledge/knowledge-ingestion.service.ts apps/server/test/modules/ai/knowledge-ingestion.service.test.ts
git commit -m "feat(ai): 实现知识文档分块入库与向量索引服务"
```

---

### Task 4: 检索、多轮追问改写与聊天上下文注入

**Files:**

- Create: `apps/server/src/modules/ai/knowledge/knowledge-query-rewriter.ts`
- Create: `apps/server/src/modules/ai/knowledge/knowledge.service.ts`
- Create: `apps/server/src/modules/ai/knowledge/knowledge.module.ts`
- Modify: `apps/server/src/modules/ai/ai.service.ts`
- Modify: `apps/server/src/modules/ai/ai.module.ts`（`imports` 增加 `KnowledgeModule`，使 `AiService` 可注入 `KnowledgeService`）
- Test: `apps/server/test/modules/ai/knowledge-query-rewriter.test.ts`
- Test: `apps/server/test/modules/ai/knowledge.service.test.ts`
- Test: `apps/server/test/integration/knowledge-retrieval.test.ts`
- Modify: `apps/server/test/modules/ai/ai.service.test.ts`

**Interfaces:**

- Consumes：`generateText`（`ai`）、`AiModelService.requireChatModel/embedQuery/isEmbeddingAvailable`、`KnowledgeRepository.searchReadyChunks`、`buildQueryRewriteSystemPrompt/buildQueryRewritePrompt`、`KnowledgeContextChunk`/`KnowledgeRewriteMessage`（来自 `ai-prompt.ts`）。
- Produces：

```ts
// apps/server/src/modules/ai/knowledge/knowledge-query-rewriter.ts
@Injectable()
export class KnowledgeQueryRewriter {
  constructor(model: AiModelService)
  rewrite(input: { message: string; history: readonly KnowledgeRewriteMessage[] }): Promise<string>
}

// apps/server/src/modules/ai/knowledge/knowledge.service.ts
export interface KnowledgeRetrievalInput {
  message: string
  history: readonly KnowledgeRewriteMessage[]
}
export interface KnowledgeRetrievalResult {
  chunks: KnowledgeContextChunk[]
  hasKnowledgeBase: boolean
}
@Injectable()
export class KnowledgeService {
  constructor(
    repository: KnowledgeRepository,
    model: AiModelService,
    rewriter: KnowledgeQueryRewriter,
  )
  retrieveContext(input: KnowledgeRetrievalInput): Promise<KnowledgeRetrievalResult>
  // Task 6 将扩展构造函数并追加 uploadDocument / listDocuments / reindexDocument / deleteDocument
}

// apps/server/src/modules/ai/knowledge/knowledge.module.ts
@Module({
  imports: [DatabaseModule],
  providers: [
    KnowledgeRepository,
    KnowledgeIngestionService,
    KnowledgeQueryRewriter,
    KnowledgeService,
  ],
  exports: [
    KnowledgeRepository,
    KnowledgeIngestionService,
    KnowledgeQueryRewriter,
    KnowledgeService,
  ],
})
export class KnowledgeModule {}
```

- `KnowledgeQueryRewriter.rewrite` 固定规则：
  - `history.length === 0` 直接返回 `input.message`，不调用模型。
  - 取最近 `AI_REWRITE_RECENT_MESSAGES(6)` 条，每条 `content.slice(0, AI_REWRITE_MESSAGE_MAX_CHARS(500))`。
  - `generateText({ model: model.requireChatModel(), system: buildQueryRewriteSystemPrompt(), prompt: buildQueryRewritePrompt({ history, message }), maxOutputTokens: AI_REWRITE_MAX_OUTPUT_TOKENS(80), abortSignal: AbortSignal.timeout(AI_REWRITE_TIMEOUT_MS(5000)) })`。
  - 返回 `result.text.trim() || input.message`；任何异常（超时、网络、模型不可用）捕获并返回 `input.message`，记录 warn 日志。
- `KnowledgeService.retrieveContext` 固定规则：
  - `!model.isEmbeddingAvailable()` → `{ chunks: [], hasKnowledgeBase: false }`（不调用改写/嵌入/检索）。
  - 改写查询：`const query = await rewriter.rewrite({ message: input.message, history: input.history })`。
  - `const vector = await model.embedQuery(query)`。
  - `const hits = await repository.searchReadyChunks(vector, { limit: AI_RETRIEVAL_TOP_K(5), maxDistance: AI_RETRIEVAL_MAX_DISTANCE(0.75) })`。
  - 返回 `{ chunks: hits, hasKnowledgeBase: true }`；任一步骤异常捕获、记录 warn，返回 `{ chunks: [], hasKnowledgeBase: true }`（聊天继续，不阻断）。
- `AiService.startChat`（计划 02 实现）修改：
  - 构造函数第 5 个参数注入 `KnowledgeService`。
  - 在 `buildAssistantSystemPrompt` 前：`const retrieval = await this.knowledge.retrieveContext({ message: input.message, history: historyMessages.slice(0, -1).map(({ role, content }) => ({ role, content })) })`，将 `knowledge: retrieval.chunks`、`hasKnowledgeBase: retrieval.hasKnowledgeBase` 传入提示词。

- [ ] **Step 1: 编写失败的改写与检索单测**

创建 `apps/server/test/modules/ai/knowledge-query-rewriter.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest'

const { generateTextMock } = vi.hoisted(() => ({ generateTextMock: vi.fn() }))
vi.mock('ai', () => ({ generateText: generateTextMock }))

import { KnowledgeQueryRewriter } from '../../../src/modules/ai/knowledge/knowledge-query-rewriter.js'
import type { AiModelService } from '../../../src/modules/ai/ai-model.service.js'

const model = { requireChatModel: vi.fn(() => ({ modelId: 'chat' })) } as unknown as AiModelService

describe('KnowledgeQueryRewriter', () => {
  it('无历史消息时不调用模型直接返回原提问', async () => {
    const rewriter = new KnowledgeQueryRewriter(model)
    await expect(rewriter.rewrite({ message: '如何创建项目？', history: [] })).resolves.toBe(
      '如何创建项目？',
    )
    expect(generateTextMock).not.toHaveBeenCalled()
  })

  it('有历史时只看最近 6 条且每条截断 500 字符，并限制输出 80 tokens', async () => {
    generateTextMock.mockReset()
    generateTextMock.mockResolvedValue({ text: ' 如何给项目添加成员？ ' })
    const rewriter = new KnowledgeQueryRewriter(model)
    const history = Array.from({ length: 8 }, (_, index) => ({
      role: (index % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `${index}-` + 'x'.repeat(600),
    }))
    await expect(rewriter.rewrite({ message: '那怎么给它加成员呢？', history })).resolves.toBe(
      '如何给项目添加成员？',
    )
    const options = generateTextMock.mock.calls[0]?.[0]
    expect(options.maxOutputTokens).toBe(80)
    expect(options.prompt).not.toContain('0-')
    expect(options.prompt).not.toContain('1-')
    expect(options.prompt).toContain('2-')
    expect(options.prompt).toContain('那怎么给它加成员呢？')
    expect(options.abortSignal).toBeInstanceOf(AbortSignal)
  })

  it('模型抛错、超时或返回空白时回退原始提问', async () => {
    const rewriter = new KnowledgeQueryRewriter(model)
    const history = [{ role: 'user' as const, content: '怎么创建项目？' }]
    generateTextMock.mockRejectedValueOnce(new Error('timeout'))
    await expect(rewriter.rewrite({ message: '那怎么加成员？', history })).resolves.toBe(
      '那怎么加成员？',
    )
    generateTextMock.mockResolvedValueOnce({ text: '   ' })
    await expect(rewriter.rewrite({ message: '那怎么加成员？', history })).resolves.toBe(
      '那怎么加成员？',
    )
  })
})
```

创建 `apps/server/test/modules/ai/knowledge.service.test.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiModelService } from '../../../src/modules/ai/ai-model.service.js'
import type { KnowledgeQueryRewriter } from '../../../src/modules/ai/knowledge/knowledge-query-rewriter.js'
import type { KnowledgeRepository } from '../../../src/modules/ai/knowledge/knowledge.repository.js'
import { KnowledgeService } from '../../../src/modules/ai/knowledge/knowledge.service.js'

const repositoryMock = { searchReadyChunks: vi.fn() }
const modelMock = { isEmbeddingAvailable: vi.fn(), embedQuery: vi.fn() }
const rewriterMock = { rewrite: vi.fn() }

function createService(): KnowledgeService {
  return new KnowledgeService(
    repositoryMock as unknown as KnowledgeRepository,
    modelMock as unknown as AiModelService,
    rewriterMock as unknown as KnowledgeQueryRewriter,
  )
}

beforeEach(() => vi.clearAllMocks())

describe('KnowledgeService.retrieveContext', () => {
  it('未配置 Embedding 模型时跳过检索并返回 hasKnowledgeBase:false', async () => {
    modelMock.isEmbeddingAvailable.mockReturnValue(false)
    await expect(createService().retrieveContext({ message: 'hi', history: [] })).resolves.toEqual({
      chunks: [],
      hasKnowledgeBase: false,
    })
    expect(rewriterMock.rewrite).not.toHaveBeenCalled()
    expect(modelMock.embedQuery).not.toHaveBeenCalled()
  })

  it('使用改写后的查询生成向量并按 Top5 / 距离 0.75 检索', async () => {
    modelMock.isEmbeddingAvailable.mockReturnValue(true)
    rewriterMock.rewrite.mockResolvedValue('如何给项目添加成员？')
    modelMock.embedQuery.mockResolvedValue([0.1])
    repositoryMock.searchReadyChunks.mockResolvedValue([
      { title: '手册', content: '添加成员步骤', score: 0.9 },
    ])
    const history = [{ role: 'user' as const, content: '怎么创建项目？' }]
    await expect(
      createService().retrieveContext({ message: '那怎么给它加成员呢？', history }),
    ).resolves.toEqual({
      chunks: [{ title: '手册', content: '添加成员步骤', score: 0.9 }],
      hasKnowledgeBase: true,
    })
    expect(rewriterMock.rewrite).toHaveBeenCalledWith({
      message: '那怎么给它加成员呢？',
      history,
    })
    expect(modelMock.embedQuery).toHaveBeenCalledWith('如何给项目添加成员？')
    expect(repositoryMock.searchReadyChunks).toHaveBeenCalledWith([0.1], {
      limit: 5,
      maxDistance: 0.75,
    })
  })

  it('检索过程抛错时降级为空上下文且不抛出', async () => {
    modelMock.isEmbeddingAvailable.mockReturnValue(true)
    rewriterMock.rewrite.mockResolvedValue('查询')
    modelMock.embedQuery.mockRejectedValue(new Error('embedding down'))
    await expect(createService().retrieveContext({ message: 'hi', history: [] })).resolves.toEqual({
      chunks: [],
      hasKnowledgeBase: true,
    })
  })
})
```

创建 `apps/server/test/integration/knowledge-retrieval.test.ts`：

```ts
import { fileURLToPath } from 'node:url'
import { createDatabase, schema, type Database } from '@repo/db'
import { sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { KnowledgeRepository } from '../../../src/modules/ai/knowledge/knowledge.repository.js'
import { dropScopedTestDatabase, loadScopedTestDatabaseUrl } from './helpers.js'

const databaseUrl = loadScopedTestDatabaseUrl('ai_knowledge')
let db: Database
let pool: ReturnType<typeof createDatabase>['pool']

function unitVector(index: number): number[] {
  const vector = Array.from({ length: 1536 }, () => 0)
  vector[index] = 1
  return vector
}

async function insertDocument(
  db: Database,
  id: string,
  status: 'pending' | 'ready' | 'failed',
  title: string,
) {
  await db.insert(schema.aiKnowledgeDocument).values({
    id,
    title,
    fileName: `${id}.md`,
    mimeType: 'text/markdown',
    sizeBytes: 10,
    sourceText: '内容',
    status,
  })
}

beforeAll(async () => {
  await dropScopedTestDatabase(databaseUrl)
  const adminUrl = new URL(databaseUrl)
  adminUrl.pathname = '/postgres'
  const admin = createDatabase(adminUrl.toString())
  await admin.db.execute(sql.raw(`CREATE DATABASE "${new URL(databaseUrl).pathname.slice(1)}"`))
  await admin.pool.end()
  ;({ db, pool } = createDatabase(databaseUrl))
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

beforeEach(async () => {
  await db.execute(sql`TRUNCATE TABLE "ai_knowledge_chunk", "ai_knowledge_document" CASCADE`)
})

afterAll(async () => {
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('KnowledgeRepository.searchReadyChunks', () => {
  it('只检索 ready 文档，按余弦距离升序并过滤超过阈值的分块', async () => {
    await insertDocument(db, 'd-ready', 'ready', '就绪手册')
    await insertDocument(db, 'd-failed', 'failed', '失败文档')
    await db.insert(schema.aiKnowledgeChunk).values([
      { documentId: 'd-ready', chunkIndex: 0, content: '最相关', embedding: unitVector(0) },
      { documentId: 'd-ready', chunkIndex: 1, content: '较相关', embedding: unitVector(1) },
      { documentId: 'd-failed', chunkIndex: 0, content: '失败文档分块', embedding: unitVector(0) },
    ])
    const repository = new KnowledgeRepository(db)
    const hits = await repository.searchReadyChunks(unitVector(0), { limit: 5, maxDistance: 0.75 })
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ title: '就绪手册', content: '最相关' })
    expect(hits[0]?.score).toBeCloseTo(1, 5)

    // 仅保留前 3 维参与相似度测试，避免 1536 维构造多向量成本
    const hitsNear = await repository.searchReadyChunks(unitVector(0), { limit: 5, maxDistance: 1 })
    expect(hitsNear.map((hit) => hit.content)).toEqual(['最相关', '较相关'])
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/ai/knowledge-query-rewriter.test.ts test/modules/ai/knowledge.service.test.ts test/integration/knowledge-retrieval.test.ts`  
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现改写器、KnowledgeService 检索、模块与聊天注入**

1. 按 Interfaces 实现 `knowledge-query-rewriter.ts`（捕获所有异常返回原提问，`PinoLogger` 或 Nest `Logger` 记录 warn，字段含 `message` 与 `err`）。
2. 按 Interfaces 实现 `knowledge.service.ts` 的 `retrieveContext` 与 `knowledge.module.ts`。
3. 修改 `AiService` 构造函数与 `startChat`：注入 `KnowledgeService`，按 Interfaces 传入检索结果；`apps/server/test/modules/ai/ai.service.test.ts` 的 `createService` 增加 `KnowledgeService` 桩（`retrieveContext: vi.fn().mockResolvedValue({ chunks: [], hasKnowledgeBase: true })`），并断言提示词包含从 `retrieveContext` 返回的知识库标题与聊天历史不含当前消息的改写入参。

- [ ] **Step 4: 运行测试验证通过**

Run: `pnpm --filter @repo/server exec vitest run test/modules/ai/knowledge-query-rewriter.test.ts test/modules/ai/knowledge.service.test.ts test/modules/ai/ai.service.test.ts test/integration/knowledge-retrieval.test.ts`  
Expected: PASS（集成测试需本地 pgvector Postgres 可连接）。

- [ ] **Step 5: 格式化、类型检查并等待确认后提交**

Run: `pnpm exec biome check --write . && pnpm typecheck`  
Expected: 无错误。等待确认后提交：

```bash
git add apps/server/src/modules/ai/knowledge apps/server/src/modules/ai/ai.service.ts apps/server/test/modules/ai/knowledge-query-rewriter.test.ts apps/server/test/modules/ai/knowledge.service.test.ts apps/server/test/modules/ai/ai.service.test.ts apps/server/test/integration/knowledge-retrieval.test.ts
git commit -m "feat(ai): 实现多轮查询改写与 pgvector 知识检索"
```

---

### Task 5: BullMQ 知识库索引队列与优雅关闭

**Files:**

- Create: `apps/server/src/modules/ai/knowledge/knowledge-queue.constants.ts`
- Create: `apps/server/src/modules/ai/knowledge/knowledge-enqueuer.ts`
- Create: `apps/server/src/modules/ai/knowledge/knowledge-queue.service.ts`
- Create: `apps/server/src/modules/ai/knowledge/knowledge.processor.ts`
- Create: `apps/server/src/modules/ai/knowledge/knowledge-queue.module.ts`
- Modify: `apps/server/src/common/lifecycle/shutdown.service.ts`
- Modify: `apps/server/src/app.module.ts`
- Test: `apps/server/test/modules/ai/knowledge.processor.test.ts`
- Test: `apps/server/test/modules/ai/knowledge-queue.service.test.ts`
- Modify: `apps/server/test/common/lifecycle/shutdown.service.test.ts`

**Interfaces:**

- Consumes：`parseBullProducerConnection`、`DEFAULT_JOB_OPTIONS`、`withJobTimeout`、`resolveJobRequestId`/`runWithLogContext`、`KnowledgeIngestionService.indexDocument`。
- Produces：

```ts
// knowledge-queue.constants.ts
export const KNOWLEDGE_QUEUE = 'taskflow-knowledge'
export const KNOWLEDGE_PRODUCER_QUEUE = Symbol('KNOWLEDGE_PRODUCER_QUEUE')
export const KNOWLEDGE_JOB_NAMES = { IndexDocument: 'index-knowledge-document' } as const
export const KNOWLEDGE_INDEX_JOB_TIMEOUT_MS = 120_000
export const KNOWLEDGE_WORKER_OPTIONS = {
  concurrency: 2,
  lockDuration: 120_000,
  stalledInterval: 30_000,
  maxStalledCount: 1,
} satisfies NestWorkerOptions
export const knowledgeIndexJobPayloadSchema = z.object({ documentId: z.string().min(1) })

// knowledge-enqueuer.ts
export const KNOWLEDGE_ENQUEUER = Symbol('KNOWLEDGE_ENQUEUER')
export interface KnowledgeEnqueuer {
  enqueueIndex(documentId: string): Promise<boolean>
}
export const disabledKnowledgeEnqueuer: KnowledgeEnqueuer = { enqueueIndex: async () => false }

// knowledge-queue.service.ts
@Injectable()
export class KnowledgeQueueService implements KnowledgeEnqueuer {
  constructor(@Inject(KNOWLEDGE_PRODUCER_QUEUE) queue: Queue)
  enqueueIndex(documentId: string): Promise<boolean> // queue.add(IndexDocument, { documentId }, DEFAULT_JOB_OPTIONS)；失败记录 warn 并返回 false
}

// knowledge.processor.ts
@Processor(KNOWLEDGE_QUEUE, KNOWLEDGE_WORKER_OPTIONS)
export class KnowledgeProcessor extends WorkerHost {
  constructor(ingestion: KnowledgeIngestionService, pinoLogger: PinoLogger)
  process(job: Job): Promise<void>
}

// knowledge-queue.module.ts
export class KnowledgeQueueModule {
  static register(): DynamicModule
}
```

- `KnowledgeQueueModule.register()` 与 `NotificationQueueModule` 同构：
  - 无 `REDIS_URL`：`{ global: true, module: KnowledgeQueueModule, imports: [KnowledgeModule], providers: [{ provide: KNOWLEDGE_ENQUEUER, useValue: disabledKnowledgeEnqueuer }], exports: [KNOWLEDGE_ENQUEUER] }`。
  - 有 `REDIS_URL`：`imports: [BullModule.registerQueue({ name: KNOWLEDGE_QUEUE }), KnowledgeModule]`；`KNOWLEDGE_PRODUCER_QUEUE` 用 `new Queue(KNOWLEDGE_QUEUE, { connection: parseBullProducerConnection(redisUrl) })`；注册 `KnowledgeQueueService`、`KnowledgeProcessor`、`{ provide: KNOWLEDGE_ENQUEUER, useExisting: KnowledgeQueueService }`；导出 `KNOWLEDGE_ENQUEUER`。
- `KnowledgeProcessor.process`：`runWithLogContext(pinoLogger, resolveJobRequestId(job), ...)`；校验 job name 与 payload（非法抛 `UnrecoverableError`）；用 `withJobTimeout(ingestion.indexDocument(documentId), KNOWLEDGE_INDEX_JOB_TIMEOUT_MS, 'knowledge-index')` 执行（Embedding 可能较慢，独立超时 120s 而非默认 30s）；`@OnWorkerEvent('failed')` 记录 jobId/attempts/err 的 warn 日志。
- `ShutdownService` 增加可选注入 `KNOWLEDGE_PRODUCER_QUEUE`，在关闭通知队列与定时队列生产者后 `await this.knowledgeQueue?.close()`，再关闭 Redis 与数据库。

- [ ] **Step 1: 编写失败的队列单测**

创建 `apps/server/test/modules/ai/knowledge-queue.service.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest'
import type { Queue } from 'bullmq'
import { KnowledgeQueueService } from '../../../src/modules/ai/knowledge/knowledge-queue.service.js'
import { KNOWLEDGE_JOB_NAMES } from '../../../src/modules/ai/knowledge/knowledge-queue.constants.js'

describe('KnowledgeQueueService', () => {
  it('入队知识索引任务并返回 true', async () => {
    const add = vi.fn().mockResolvedValue({})
    const service = new KnowledgeQueueService({ add } as unknown as Queue)
    await expect(service.enqueueIndex('d1')).resolves.toBe(true)
    expect(add).toHaveBeenCalledWith(
      KNOWLEDGE_JOB_NAMES.IndexDocument,
      { documentId: 'd1' },
      expect.objectContaining({ attempts: 3 }),
    )
  })

  it('Redis 不可用时返回 false 不抛出', async () => {
    const add = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))
    const service = new KnowledgeQueueService({ add } as unknown as Queue)
    await expect(service.enqueueIndex('d1')).resolves.toBe(false)
  })
})
```

创建 `apps/server/test/modules/ai/knowledge.processor.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest'
import type { Job } from 'bullmq'
import { UnrecoverableError } from 'bullmq'
import type { PinoLogger } from 'nestjs-pino'
import type { KnowledgeIngestionService } from '../../../src/modules/ai/knowledge/knowledge-ingestion.service.js'
import { KnowledgeProcessor } from '../../../src/modules/ai/knowledge/knowledge.processor.js'
import { KNOWLEDGE_JOB_NAMES } from '../../../src/modules/ai/knowledge/knowledge-queue.constants.js'

const ingestion = { indexDocument: vi.fn() }
const pinoLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), setContext: vi.fn() }

function createProcessor(): KnowledgeProcessor {
  return new KnowledgeProcessor(
    ingestion as unknown as KnowledgeIngestionService,
    pinoLogger as unknown as PinoLogger,
  )
}

describe('KnowledgeProcessor', () => {
  it('校验通过后调用索引服务', async () => {
    ingestion.indexDocument.mockResolvedValue(undefined)
    const job = {
      name: KNOWLEDGE_JOB_NAMES.IndexDocument,
      data: { documentId: 'd1' },
    } as unknown as Job
    await createProcessor().process(job)
    expect(ingestion.indexDocument).toHaveBeenCalledWith('d1')
  })

  it('未知作业名或非法负载抛出 UnrecoverableError', async () => {
    const unknown = { name: 'other', data: {} } as unknown as Job
    await expect(createProcessor().process(unknown)).rejects.toBeInstanceOf(UnrecoverableError)
    const bad = { name: KNOWLEDGE_JOB_NAMES.IndexDocument, data: {} } as unknown as Job
    await expect(createProcessor().process(bad)).rejects.toBeInstanceOf(UnrecoverableError)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/ai/knowledge-queue.service.test.ts test/modules/ai/knowledge.processor.test.ts`  
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现队列模块并接入 AppModule 与 ShutdownService**

按 Interfaces 实现 5 个队列文件；在 `AppModule` 的 `imports` 注册 `KnowledgeQueueModule.register()`（放在 `NotificationQueueModule`/`ScheduleQueueModule` 同类位置）；更新 `ShutdownService` 并同步更新 `apps/server/test/common/lifecycle/shutdown.service.test.ts` 的构造参数与关闭顺序断言（新增 `knowledgeQueue.close` 在 `redisService.close` 之前调用）。

- [ ] **Step 4: 运行测试验证通过**

Run: `pnpm --filter @repo/server exec vitest run test/modules/ai/knowledge-queue.service.test.ts test/modules/ai/knowledge.processor.test.ts test/common/lifecycle/shutdown.service.test.ts`  
Expected: PASS。

- [ ] **Step 5: 格式化、类型检查并等待确认后提交**

Run: `pnpm exec biome check --write . && pnpm typecheck`  
Expected: 无错误。等待确认后提交：

```bash
git add apps/server/src/modules/ai/knowledge/knowledge-queue.constants.ts apps/server/src/modules/ai/knowledge/knowledge-enqueuer.ts apps/server/src/modules/ai/knowledge/knowledge-queue.service.ts apps/server/src/modules/ai/knowledge/knowledge.processor.ts apps/server/src/modules/ai/knowledge/knowledge-queue.module.ts apps/server/src/common/lifecycle/shutdown.service.ts apps/server/src/app.module.ts apps/server/test/modules/ai/knowledge-queue.service.test.ts apps/server/test/modules/ai/knowledge.processor.test.ts apps/server/test/common/lifecycle/shutdown.service.test.ts
git commit -m "feat(ai): 新增知识库索引队列与后台处理器"
```

---

### Task 6: 管理员知识库上传/列表/重新索引/删除接口

**Files:**

- Modify: `apps/server/src/modules/ai/knowledge/knowledge.service.ts`
- Create: `apps/server/src/modules/ai/knowledge/knowledge.controller.ts`
- Modify: `apps/server/src/modules/ai/knowledge/knowledge.module.ts`
- Test: `apps/server/test/modules/ai/knowledge.service.test.ts`（追加文档管理用例）
- Test: `apps/server/test/modules/ai/knowledge.controller.test.ts`

**Interfaces:**

- Consumes：`KnowledgeIngestionService`、`KNOWLEDGE_ENQUEUER`、`readKnowledgeUploadBody`、`extractKnowledgeText`、`DatabaseTransactionService`、`AuthGuard`、`AdminGuard`、`RateLimitGuard`、`RateLimit`、`CurrentUser`、`ZodQuery`、`aiKnowledgeDocumentListQuerySchema`、`aiKnowledgeUploadQuerySchema`。
- Produces：

```ts
// knowledge.service.ts（构造函数扩展为 6 个依赖）
@Injectable()
export class KnowledgeService {
  constructor(
    repository: KnowledgeRepository,
    ingestion: KnowledgeIngestionService,
    model: AiModelService,
    rewriter: KnowledgeQueryRewriter,
    transactions: DatabaseTransactionService,
    @Inject(KNOWLEDGE_ENQUEUER) enqueuer: KnowledgeEnqueuer,
  )
  retrieveContext(input: KnowledgeRetrievalInput): Promise<KnowledgeRetrievalResult>
  uploadDocument(input: KnowledgeUploadInput): Promise<AiKnowledgeDocumentDto>
  listDocuments(query: PaginationQuery): Promise<Paginated<AiKnowledgeDocumentDto>>
  reindexDocument(id: string): Promise<AiKnowledgeDocumentDto>
  deleteDocument(id: string): Promise<null>
}
export interface KnowledgeUploadInput {
  createdBy: string
  fileName: string
  title?: string
  bytes: Uint8Array
}

// knowledge.controller.ts
@Controller('ai/admin/documents')
@UseGuards(AuthGuard, AdminGuard)
export class KnowledgeAdminController {
  constructor(knowledge: KnowledgeService)
  @Get() list(@ZodQuery(aiKnowledgeDocumentListQuerySchema) query): Promise<Paginated<AiKnowledgeDocumentDto>>
  @Post() upload(@CurrentUser() user: SessionUser, @Req() request: NodeRequest, @ZodQuery(aiKnowledgeUploadQuerySchema) query: AiKnowledgeUploadQuery): Promise<AiKnowledgeDocumentDto>
  @Post(':id/reindex') reindex(@Param('id') id: string): Promise<AiKnowledgeDocumentDto>
  @Delete(':id') remove(@Param('id') id: string): Promise<null>
}
```

- 上传/重新索引方法级限流固定：`@UseGuards(RateLimitGuard)` + `@RateLimit({ name: 'ai-knowledge-upload', limit: 10, windowMs: 60_000 })` / `{ name: 'ai-knowledge-reindex', limit: 10, windowMs: 60_000 }`。
- `uploadDocument` 固定流程：
  1. `model.isEmbeddingAvailable()` 为 false → `BusinessException(ErrorCode.AiEmbeddingUnavailable)`（不解析文件、不落库）。
  2. `extractKnowledgeText({ fileName, bytes })`；`title = input.title?.trim() || fileName.trim()`。
  3. `repository.createDocument({ title, fileName, mimeType, sizeBytes, sourceText: text, createdBy })`（默认状态 `pending`）。
  4. `triggerIndex(documentId)`：`const queued = await enqueuer.enqueueIndex(id)`；`queued === false` 时同步执行 `try { await ingestion.indexDocument(id) } catch { /* ingestion 已落 failed 状态，忽略 */ }`；返回后 `findDocumentById` 重新读取最新状态并映射 DTO。
- `reindexDocument(id)` 固定流程：`model.isEmbeddingAvailable()` 检查 → `findDocumentById` 为空抛 `NotFound + MessageKey.AiDocumentNotFound` → `transactions.run` 内 `deleteChunks(id, tx)` + `updateDocument(id, { status: 'pending', errorMessage: null, chunkCount: 0 }, tx)` → `triggerIndex(id)` 返回最新 DTO。
- `deleteDocument(id)`：`repository.deleteDocument(id)` 返回 false 抛 `NotFound + MessageKey.AiDocumentNotFound`，成功返回 `null`（分块级联删除）。
- 列表/上传响应 DTO 不包含 `sourceText`。
- `KnowledgeModule` 在 `providers` 增加 `KnowledgeAdminController`（放 `controllers`）、`AdminGuard`、`RateLimitGuard`，并确保 `DatabaseModule` 已导入（已有）。

- [ ] **Step 1: 编写失败的文档管理单测**

在 `apps/server/test/modules/ai/knowledge.service.test.ts` 追加（需在 `createService` 补充 ingestion、transactions、enqueuer 桩；`mockService` 重新构造）：

```ts
const ingestionMock = { indexDocument: vi.fn() }
const transactionsMock = {
  run: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb({ tx: true })),
}
const enqueuerMock = { enqueueIndex: vi.fn() }
const docRow = {
  id: 'd1',
  title: '手册',
  fileName: 'manual.md',
  mimeType: 'text/markdown',
  sizeBytes: 12,
  sourceText: '# 标题',
  status: 'pending' as const,
  errorMessage: null,
  chunkCount: 0,
  createdBy: 'admin-1',
  createdAt: new Date('2026-12-28T00:00:00.000Z'),
  updatedAt: new Date('2026-12-28T00:00:00.000Z'),
}

it('未配置 Embedding 模型时上传抛出 AI_EMBEDDING_UNAVAILABLE 且不落库', async () => {
  modelMock.isEmbeddingAvailable.mockReturnValue(false)
  const service = createService()
  await expect(
    service.uploadDocument({
      createdBy: 'admin-1',
      fileName: 'a.md',
      bytes: new TextEncoder().encode('# hi'),
    }),
  ).rejects.toMatchObject({ code: 'AI_EMBEDDING_UNAVAILABLE' })
  expect(repositoryMock.createDocument).not.toHaveBeenCalled()
})

it('上传写 pending 文档并入队；入队成功不阻塞请求', async () => {
  modelMock.isEmbeddingAvailable.mockReturnValue(true)
  repositoryMock.createDocument.mockResolvedValue(docRow)
  repositoryMock.findDocumentById.mockResolvedValue(docRow)
  enqueuerMock.enqueueIndex.mockResolvedValue(true)
  const service = createService()
  const dto = await service.uploadDocument({
    createdBy: 'admin-1',
    fileName: 'manual.md',
    title: '手册',
    bytes: new TextEncoder().encode('# 标题'),
  })
  expect(repositoryMock.createDocument).toHaveBeenCalledWith({
    title: '手册',
    fileName: 'manual.md',
    mimeType: 'text/markdown',
    sizeBytes: 8,
    sourceText: '# 标题',
    createdBy: 'admin-1',
  })
  expect(enqueuerMock.enqueueIndex).toHaveBeenCalledWith('d1')
  expect(ingestionMock.indexDocument).not.toHaveBeenCalled()
  expect(dto).not.toHaveProperty('sourceText')
  expect(dto.status).toBe('pending')
})

it('未配置 Redis（入队返回 false）时请求内同步索引并返回最新状态', async () => {
  modelMock.isEmbeddingAvailable.mockReturnValue(true)
  repositoryMock.createDocument.mockResolvedValue(docRow)
  enqueuerMock.enqueueIndex.mockResolvedValue(false)
  ingestionMock.indexDocument.mockResolvedValue(undefined)
  repositoryMock.findDocumentById.mockResolvedValue({ ...docRow, status: 'ready', chunkCount: 1 })
  const dto = await createService().uploadDocument({
    createdBy: 'admin-1',
    fileName: 'manual.md',
    bytes: new TextEncoder().encode('# 标题'),
  })
  expect(ingestionMock.indexDocument).toHaveBeenCalledWith('d1')
  expect(dto.status).toBe('ready')
})

it('同步索引失败不向上抛错，返回 failed 状态', async () => {
  modelMock.isEmbeddingAvailable.mockReturnValue(true)
  repositoryMock.createDocument.mockResolvedValue(docRow)
  enqueuerMock.enqueueIndex.mockResolvedValue(false)
  ingestionMock.indexDocument.mockRejectedValue(new Error('Vector 生成失败'))
  repositoryMock.findDocumentById.mockResolvedValue({
    ...docRow,
    status: 'failed',
    errorMessage: '向量索引生成失败',
  })
  const dto = await createService().uploadDocument({
    createdBy: 'admin-1',
    fileName: 'manual.md',
    bytes: new TextEncoder().encode('# 标题'),
  })
  expect(dto.status).toBe('failed')
  expect(dto.errorMessage).toBe('向量索引生成失败')
})

it('重新索引清空旧分块、重置 pending 并重新入队', async () => {
  modelMock.isEmbeddingAvailable.mockReturnValue(true)
  repositoryMock.findDocumentById.mockResolvedValue(docRow)
  enqueuerMock.enqueueIndex.mockResolvedValue(true)
  const service = createService()
  await service.reindexDocument('d1')
  expect(transactionsMock.run).toHaveBeenCalled()
  expect(repositoryMock.deleteChunks).toHaveBeenCalledWith('d1', { tx: true })
  expect(repositoryMock.updateDocument).toHaveBeenCalledWith(
    'd1',
    { status: 'pending', errorMessage: null, chunkCount: 0 },
    { tx: true },
  )
  expect(enqueuerMock.enqueueIndex).toHaveBeenCalledWith('d1')
})

it('删除不存在的文档返回 404', async () => {
  repositoryMock.deleteDocument.mockResolvedValue(false)
  await expect(createService().deleteDocument('missing')).rejects.toMatchObject({
    code: 'NOT_FOUND',
    messageKey: 'ai.error.document_not_found',
  })
})
```

创建 `apps/server/test/modules/ai/knowledge.controller.test.ts`：

```ts
import { GUARDS_METADATA } from '@nestjs/common/constants'
import { describe, expect, it, vi } from 'vitest'
import { RATE_LIMIT_METADATA_KEY } from '../../../src/common/decorators/rate-limit.decorator.js'
import { AdminGuard } from '../../../src/common/guards/admin.guard.js'
import { AuthGuard } from '../../../src/common/guards/auth.guard.js'
import { RateLimitGuard } from '../../../src/common/guards/rate-limit.guard.js'
import { KnowledgeAdminController } from '../../../src/modules/ai/knowledge/knowledge.controller.js'
import type { KnowledgeService } from '../../../src/modules/ai/knowledge/knowledge.service.js'

const user = { id: 'admin-1', email: 'admin@example.com', isAdmin: true }

describe('KnowledgeAdminController', () => {
  it('类级使用 AuthGuard 与 AdminGuard 且顺序固定', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, KnowledgeAdminController)
    expect(guards).toEqual([AuthGuard, AdminGuard])
  })

  it('上传与重新索引用 RateLimitGuard 限流 10 次/分钟', () => {
    const upload = Reflect.getMetadata(
      RATE_LIMIT_METADATA_KEY,
      KnowledgeAdminController.prototype.upload,
    )
    const reindex = Reflect.getMetadata(
      RATE_LIMIT_METADATA_KEY,
      KnowledgeAdminController.prototype.reindex,
    )
    expect(upload).toEqual({ name: 'ai-knowledge-upload', limit: 10, windowMs: 60_000 })
    expect(reindex).toEqual({ name: 'ai-knowledge-reindex', limit: 10, windowMs: 60_000 })
    const guards = Reflect.getMetadata(GUARDS_METADATA, KnowledgeAdminController.prototype.upload)
    expect(guards).toEqual([RateLimitGuard])
  })

  it('upload 读取请求流字节并透传 fileName/title 与当前用户', async () => {
    const service = { uploadDocument: vi.fn().mockResolvedValue({ id: 'd1' }) }
    const controller = new KnowledgeAdminController(service as unknown as KnowledgeService)
    const stream = (async function* () {
      yield new TextEncoder().encode('# hello')
    })()
    const request = stream as unknown as object
    await controller.upload(user, request as never, { fileName: 'a.md', title: '标题' })
    expect(service.uploadDocument).toHaveBeenCalledWith({
      createdBy: 'admin-1',
      fileName: 'a.md',
      title: '标题',
      bytes: expect.any(Uint8Array),
    })
  })

  it('list / reindex / remove 委托给服务', async () => {
    const service = {
      listDocuments: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 }),
      reindexDocument: vi.fn().mockResolvedValue({ id: 'd1' }),
      deleteDocument: vi.fn().mockResolvedValue(null),
    }
    const controller = new KnowledgeAdminController(service as unknown as KnowledgeService)
    await controller.list({ page: 1, pageSize: 20 })
    expect(service.listDocuments).toHaveBeenCalledWith({ page: 1, pageSize: 20 })
    await controller.reindex('d1')
    expect(service.reindexDocument).toHaveBeenCalledWith('d1')
    await controller.remove('d1')
    expect(service.deleteDocument).toHaveBeenCalledWith('d1')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/ai/knowledge.service.test.ts test/modules/ai/knowledge.controller.test.ts`  
Expected: FAIL，缺少 `uploadDocument` 等方法与控制器模块。

- [ ] **Step 3: 实现文档管理服务与控制器**

1. 扩展 `KnowledgeService` 构造函数与 4 个管理方法；注意 `triggerIndex` 捕获同步索引异常，失败状态由 `KnowledgeIngestionService` 落库；`toDocumentDto` 映射字段与时间 ISO 字符串，不返回 `sourceText`。
2. 创建 `knowledge.controller.ts`：`upload` 使用 `await readKnowledgeUploadBody(request)`（`request` 视为 `AsyncIterable<Uint8Array>`）读取原始字节流，再调用 `knowledge.uploadDocument({ createdBy: user.id, fileName: query.fileName, title: query.title, bytes })`；上传接口为上传文件原始字节流，不添加 JSON Body 解析器。
3. 更新 `knowledge.module.ts`：`controllers: [KnowledgeAdminController]`，`providers` 增加 `AdminGuard`、`RateLimitGuard`；确认 `KNOWLEDGE_ENQUEUER` 由全局 `KnowledgeQueueModule` 提供（Task 5 已在 `AppModule` 注册）。
4. 更新 `test/modules/ai/knowledge.service.test.ts` 的 `createService` 以匹配新构造参数。

- [ ] **Step 4: 运行测试验证通过**

Run: `pnpm --filter @repo/server exec vitest run test/modules/ai/knowledge.service.test.ts test/modules/ai/knowledge.controller.test.ts`  
Expected: PASS。

- [ ] **Step 5: 全量校验后等待确认提交**

Run: `pnpm exec biome check --write . && pnpm typecheck && pnpm --filter @repo/server test`  
Expected: 全部通过。等待确认后提交：

```bash
git add apps/server/src/modules/ai/knowledge apps/server/test/modules/ai/knowledge.service.test.ts apps/server/test/modules/ai/knowledge.controller.test.ts
git commit -m "feat(ai): 新增管理员知识库文档管理接口"
```
