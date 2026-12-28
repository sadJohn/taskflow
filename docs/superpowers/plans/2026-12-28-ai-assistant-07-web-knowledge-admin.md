# AI 助手 07：前端知识库管理 `/admin/knowledge` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现管理员知识库管理页面 `/admin/knowledge`：文档上传（拖拽 + 可选标题）、文档列表（状态徽标、失败原因、重新索引/删除、分页）、处理中轮询，以及用户菜单中的管理员入口与路由权限守卫。

**Architecture:** 在 `apps/web/src/features/ai/` 扩展 `ai-api.ts` / `ai-hooks.ts` 提供知识库文档 REST 与 TanStack Query hooks（存在 `pending`/`processing` 文档时每 2 秒轮询）；新增前端校验与格式化工具 `knowledge-file.ts`；组件 `knowledge-upload-card.tsx`（复用 `react-dropzone` 与头像上传交互）与 `knowledge-document-list.tsx` 组装页面；`routes/_auth/admin/knowledge.tsx` 在 `beforeLoad` 校验 `isAdmin`，非管理员重定向首页；用户菜单对管理员显示「知识库管理」。

**Tech Stack:** React 19、TanStack Router、TanStack Query、`react-dropzone`、Tailwind CSS、shadcn 风格组件（`Card`/`Input`/`Button`/`Badge`/`Skeleton`/`ConfirmDialog`/`Pagination`）、lucide-react、i18next、Vitest。

**Spec:** `/Users/wangty/Workspace/taskflow/AI_ASSISTANT_SPEC.md`（4.2 管理员接口、6 管理员与权限、7.1 入口、7.4 知识库管理页、7.5 前端模块）

## Global Constraints

- 管理页路由必须放在 `routes/_auth` 下，`beforeLoad` 校验 `session.isAdmin`，非管理员重定向首页；用户菜单仅对 `user.isAdmin` 显示入口。
- 上传请求体为文件原始字节流，文件名与可选标题通过查询参数 `fileName`/`title` 传递；前端校验扩展名白名单（`.md`/`.markdown`/`.txt`/`.pdf`/`.docx`）与 ≤ 5MB；错误提示优先展示后端翻译后的 `message`。
- 轮询固定：列表中存在 `pending` 或 `processing` 文档时每 2000ms 刷新，全部进入 `ready`/`failed` 后停止；每页 20 条，复用现有 `Pagination` 组件。
- 状态徽标与操作固定：`pending` 灰色「待处理」、`processing` 蓝色带旋转图标「处理中」、`ready` 绿色「就绪」、`failed` 红色「失败」并在行下方展示失败原因；`pending`/`processing` 文档禁用重新索引；失败文档操作文案为「重试」。
- 所有文案接入 `i18next`（`zh-CN`/`en-US` 同步）；图标仅来自 `lucide-react`；视觉沿用现有 `AppShell` + shadcn 风格组件与深浅色主题。
- 不手改 `apps/web/src/routeTree.gen.ts`。
- 每个任务完成时：运行对应测试 + `pnpm exec biome check --write .` + `pnpm typecheck`，展示改动等待用户确认后再提交（一个任务一个 commit）。

## Review Focus

- **上传前文件类型/大小校验**：`.zip` 或无扩展名返回类型错误、超过 5MB 返回大小错误（不发起上传）；`react-dropzone` 的 reject 映射到一致文案——Task 1 的 `validateKnowledgeFile` 单测覆盖。
- **轮询停止条件**：列表为空、全部终态或列表加载失败时停止轮询，避免无限请求；只要存在一条 `pending`/`processing` 就持续轮询——Task 1 `shouldPollKnowledgeDocuments` 单测覆盖。
- **处理中文档操作禁用与失败原因展示**：`pending`/`processing` 状态禁用重新索引；`failed` 显示 `error_message`（为空时回退通用失败文案）；窄屏由表格切换为卡片列表——Task 2 实现与手工验证清单覆盖。
- **管理员路由守卫与入口一致性**：非管理员直接访问 `/admin/knowledge` 被重定向首页且用户菜单不显示入口；`isAdmin` 来自服务端 `GET /api/me`，不信任前端本地状态——Task 3 手工验证清单覆盖（含刷新页面后仍生效）。
- **删除/重新索引后的缓存与分页一致性**：删除当前页最后一条文档时回退到上一页，重新索引后立即刷新列表并进入轮询——Task 1 hooks 失效 `aiKeys.knowledgeDocuments()`，Task 2 处理空页回退。

---

## 文件结构总览

**`apps/web`**

- 修改 `src/features/ai/ai-api.ts`：知识文档列表/上传/重新索引/删除请求。
- 修改 `src/features/ai/ai-hooks.ts`：知识文档查询、轮询与变更 hooks。
- 新增 `src/features/ai/knowledge-file.ts`：dropzone accept 映射、前端校验、文件大小格式化。
- 新增 `src/features/ai/components/knowledge-upload-card.tsx`。
- 新增 `src/features/ai/components/knowledge-document-list.tsx`。
- 新增 `src/routes/_auth/admin/knowledge.tsx`。
- 修改 `src/components/layout/user-menu.tsx`：管理员菜单项。
- 修改 `src/i18n/locales/zh-CN.json`、`src/i18n/locales/en-US.json`：新增 `userMenu.knowledge`、`admin.knowledge.*`。
- 新增测试：`test/features/ai/knowledge-file.test.ts`、`test/features/ai/ai-hooks.test.ts`（追加轮询断言）。

---

### Task 1: 知识库管理 REST、查询 hooks、轮询与文件校验工具

**Files:**

- Modify: `apps/web/src/features/ai/ai-api.ts`
- Modify: `apps/web/src/features/ai/ai-hooks.ts`
- Create: `apps/web/src/features/ai/knowledge-file.ts`
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`apps/web/src/i18n/locales/en-US.json`
- Test: `apps/web/test/features/ai/knowledge-file.test.ts`
- Test: `apps/web/test/features/ai/ai-hooks.test.ts`（追加）

**Interfaces:**

- Consumes：`request`、`aiKeys`、`AiKnowledgeDocumentDto`、`Paginated`、`PaginationQuery`、`AI_KNOWLEDGE_EXTENSIONS`、`AI_KNOWLEDGE_MAX_BYTES`、`useQuery`/`useMutation`/`useQueryClient`。
- Produces：

```ts
// apps/web/src/features/ai/ai-api.ts
export function listKnowledgeDocuments(query: PaginationQuery): Promise<Paginated<AiKnowledgeDocumentDto>>
export function uploadKnowledgeDocument(input: { file: File; title?: string }): Promise<AiKnowledgeDocumentDto>
export function reindexKnowledgeDocument(id: string): Promise<AiKnowledgeDocumentDto>
export function deleteKnowledgeDocument(id: string): Promise<null>

// apps/web/src/features/ai/ai-hooks.ts（扩展现有 aiKeys）
export const KNOWLEDGE_LIST_PAGE_SIZE = 20
export const KNOWLEDGE_POLL_INTERVAL_MS = 2_000
export function shouldPollKnowledgeDocuments(
  items: readonly AiKnowledgeDocumentDto[] | undefined,
): boolean
export function useKnowledgeDocuments(page: number)
export function useUploadKnowledgeDocument()
export function useReindexKnowledgeDocument()
export function useDeleteKnowledgeDocument()

// apps/web/src/features/ai/knowledge-file.ts
export const KNOWLEDGE_ACCEPT: Record<string, string[]>
export type KnowledgeValidationErrorKey =
  | 'admin.knowledge.validation.type'
  | 'admin.knowledge.validation.size'
export function validateKnowledgeFile(file: Pick<File, 'name' | 'size'>): KnowledgeValidationErrorKey | null
export function formatFileSize(bytes: number): string
```

- 固定行为：
  - `uploadKnowledgeDocument`：`searchParams` 设置 `fileName = file.name`，`title` 仅在 `title?.trim()` 非空时设置；`method: 'POST'`、`body: file`、`headers: { 'Content-Type': file.type || 'application/octet-stream' }`、`timeout: 60_000`（无 Redis 时请求内同步索引耗时较长）。其余请求：`listKnowledgeDocuments` 调 `request('ai/admin/documents', { searchParams: page/pageSize })`；reindex `POST ai/admin/documents/${encodeURIComponent(id)}/reindex`；delete `DELETE ai/admin/documents/${encodeURIComponent(id)}`。
  - `aiKeys` 扩展：`knowledgeDocuments: () => [...aiKeys.all, 'knowledge-documents'] as const`、`knowledgeDocumentList: (page: number) => [...aiKeys.knowledgeDocuments(), page] as const`。
  - `shouldPollKnowledgeDocuments(items)`：`items?.some((item) => item.status === 'pending' || item.status === 'processing') ?? false`。
  - `useKnowledgeDocuments(page)`：`queryKey: aiKeys.knowledgeDocumentList(page)`，`queryFn: () => listKnowledgeDocuments({ page, pageSize: KNOWLEDGE_LIST_PAGE_SIZE })`，`refetchInterval: (query) => (shouldPollKnowledgeDocuments(query.state.data?.items) ? KNOWLEDGE_POLL_INTERVAL_MS : false)`。
  - 三个 mutation 的 `onSuccess` 均 `queryClient.invalidateQueries({ queryKey: aiKeys.knowledgeDocuments() })`。
  - `KNOWLEDGE_ACCEPT` 固定为：`{ 'text/markdown': ['.md', '.markdown'], 'text/plain': ['.txt'], 'application/pdf': ['.pdf'], 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'] }`。
  - `validateKnowledgeFile`：取文件名最后一个 `.` 后的扩展名小写判断是否在 `AI_KNOWLEDGE_EXTENSIONS` 中（无扩展名或不在白名单返回 type 错误）；`size > AI_KNOWLEDGE_MAX_BYTES` 返回 size 错误；通过返回 `null`。
  - `formatFileSize`：`< 1024` 返回 `${bytes} B`；`< 1024 * 1024` 返回 `${Math.max(1, Math.round(bytes / 1024))} KB`；否则返回 `${(bytes / (1024 * 1024)).toFixed(1)} MB`。
- i18n 新增 Key：
  - `userMenu.knowledge`（知识库管理 / Knowledge base）。
  - `admin.knowledge.title`、`admin.knowledge.description`、`admin.knowledge.upload.title`、`admin.knowledge.upload.titleLabel`、`admin.knowledge.upload.titlePlaceholder`、`admin.knowledge.upload.dropTitle`、`admin.knowledge.upload.dropHint`、`admin.knowledge.upload.selectedFile`（`已选文件：{{name}}（{{size}}）`）、`admin.knowledge.upload.submit`、`admin.knowledge.upload.hint`、`admin.knowledge.upload.success`、`admin.knowledge.list.title`、`admin.knowledge.list.columns.title/fileName/size/chunks/status/updatedAt/actions`、`admin.knowledge.list.empty`、`admin.knowledge.list.loadError`、`admin.knowledge.list.failureReason`（`失败原因：{{reason}}`）、`admin.knowledge.status.pending/processing/ready/failed`、`admin.knowledge.actions.reindex/retry/delete`、`admin.knowledge.delete.title/description/confirm/success`、`admin.knowledge.reindex.success`、`admin.knowledge.validation.type/size`。

- [ ] **Step 1: 编写失败的工具与轮询单测**

创建 `apps/web/test/features/ai/knowledge-file.test.ts`：

```ts
import { AI_KNOWLEDGE_MAX_BYTES } from '@repo/shared'
import { describe, expect, it } from 'vitest'
import { formatFileSize, validateKnowledgeFile } from '@/features/ai/knowledge-file'

describe('knowledge-file', () => {
  it('校验扩展名白名单与 5MB 大小上限', () => {
    expect(validateKnowledgeFile({ name: 'manual.md', size: 1024 })).toBeNull()
    expect(validateKnowledgeFile({ name: 'faq.PDF', size: 2048 })).toBeNull()
    expect(validateKnowledgeFile({ name: 'notes.docx', size: 1024 })).toBeNull()
    expect(validateKnowledgeFile({ name: 'archive.zip', size: 1024 })).toBe(
      'admin.knowledge.validation.type',
    )
    expect(validateKnowledgeFile({ name: 'README', size: 1024 })).toBe(
      'admin.knowledge.validation.type',
    )
    expect(validateKnowledgeFile({ name: 'manual.md', size: AI_KNOWLEDGE_MAX_BYTES + 1 })).toBe(
      'admin.knowledge.validation.size',
    )
    expect(validateKnowledgeFile({ name: 'manual.md', size: AI_KNOWLEDGE_MAX_BYTES })).toBeNull()
  })

  it('格式化文件大小', () => {
    expect(formatFileSize(512)).toBe('512 B')
    expect(formatFileSize(12 * 1024)).toBe('12 KB')
    expect(formatFileSize(AI_KNOWLEDGE_MAX_BYTES)).toBe('5.0 MB')
  })
})
```

在 `apps/web/test/features/ai/ai-hooks.test.ts` 追加：

```ts
import { shouldPollKnowledgeDocuments } from '@/features/ai/ai-hooks'

it('存在 pending/processing 文档时轮询，否则停止', () => {
  const base = {
    id: 'd1',
    title: '手册',
    fileName: 'a.md',
    mimeType: 'text/markdown',
    sizeBytes: 10,
    errorMessage: null,
    chunkCount: 1,
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z',
  }
  expect(shouldPollKnowledgeDocuments(undefined)).toBe(false)
  expect(shouldPollKnowledgeDocuments([])).toBe(false)
  expect(
    shouldPollKnowledgeDocuments([
      { ...base, status: 'ready' },
      { ...base, id: 'd2', status: 'failed' },
    ]),
  ).toBe(false)
  expect(shouldPollKnowledgeDocuments([{ ...base, status: 'pending' }])).toBe(true)
  expect(shouldPollKnowledgeDocuments([{ ...base, status: 'processing' }])).toBe(true)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/web exec vitest run test/features/ai/knowledge-file.test.ts test/features/ai/ai-hooks.test.ts`  
Expected: FAIL，模块/导出不存在。

- [ ] **Step 3: 实现 API、hooks、校验工具与文案**

按 Interfaces 实现 `knowledge-file.ts`、扩展 `ai-api.ts` 与 `ai-hooks.ts`，并在 `zh-CN.json`/`en-US.json` 同步补齐 Key（文案示例：`admin.knowledge.description` = 「上传站点说明文档，AI 助手与智能客服将基于这些内容回答用户问题」；`admin.knowledge.validation.type` = 「仅支持 .md / .txt / .pdf / .docx 文件」；`admin.knowledge.validation.size` = 「文件大小不能超过 5MB」）。

- [ ] **Step 4: 运行测试验证通过**

Run: `pnpm --filter @repo/web exec vitest run test/features/ai/knowledge-file.test.ts test/features/ai/ai-hooks.test.ts`  
Expected: PASS。

- [ ] **Step 5: 格式化、类型检查并等待确认后提交**

Run: `pnpm exec biome check --write . && pnpm typecheck`  
Expected: 无错误。等待确认后提交：

```bash
git add apps/web/src/features/ai/ai-api.ts apps/web/src/features/ai/ai-hooks.ts apps/web/src/features/ai/knowledge-file.ts apps/web/src/i18n/locales/zh-CN.json apps/web/src/i18n/locales/en-US.json apps/web/test/features/ai/knowledge-file.test.ts apps/web/test/features/ai/ai-hooks.test.ts
git commit -m "feat(web): 新增知识库管理请求 hooks 与轮询"
```

---

### Task 2: 知识文档上传卡片与文档列表组件

**Files:**

- Create: `apps/web/src/features/ai/components/knowledge-upload-card.tsx`
- Create: `apps/web/src/features/ai/components/knowledge-document-list.tsx`

**Interfaces:**

- Consumes：`useDropzone`（`react-dropzone`）、`KNOWLEDGE_ACCEPT`、`validateKnowledgeFile`、`formatFileSize`、`useUploadKnowledgeDocument`、`useKnowledgeDocuments`、`useReindexKnowledgeDocument`、`useDeleteKnowledgeDocument`、`KNOWLEDGE_LIST_PAGE_SIZE`、`formatConversationTime`（`ai-chat.ts`）、`Card`/`Input`/`Label`/`Button`/`Badge`/`Skeleton`/`ConfirmDialog`/`Pagination`、`toastError`/`toastSuccess`、lucide 图标（`UploadCloud`/`Loader2`/`RefreshCw`/`Trash2`/`CheckCircle2`/`AlertCircle`/`Clock`）、i18n `admin.knowledge.*`。
- Produces：

```tsx
// knowledge-upload-card.tsx
export function KnowledgeUploadCard(): ReactNode

// knowledge-document-list.tsx
interface KnowledgeDocumentListProps {
  page: number
  onPageChange: (page: number) => void
}
export function KnowledgeDocumentList(props: KnowledgeDocumentListProps): ReactNode
```

- `KnowledgeUploadCard` 固定行为：
  - `Card` 标题 `admin.knowledge.upload.title`；可选标题 `Input`（`Label` + placeholder `admin.knowledge.upload.titlePlaceholder`）。
  - 虚线拖拽区复用 `react-dropzone`（`accept: KNOWLEDGE_ACCEPT`、`maxSize: AI_KNOWLEDGE_MAX_BYTES`、`multiple: false`、`disabled: isPending`），显示 `UploadCloud` 图标 + `dropTitle` + `dropHint`；`onDropAccepted` 取第一个文件调用 `validateKnowledgeFile`，校验失败 `toastError(key)` 并忽略，通过后 `setSelectedFile(file)`；`onDropRejected` 按 `firstError?.code === 'file-too-large'` 映射 `admin.knowledge.validation.size`，否则 `admin.knowledge.validation.type`。
  - 已选文件行：`t('admin.knowledge.upload.selectedFile', { name: file.name, size: formatFileSize(file.size) })`，右侧「上传并索引」主按钮（无选中文件或 pending 时禁用；pending 时显示 `Loader2` 旋转图标，按钮尺寸固定）；提交调用 `uploadMutation.mutateAsync({ file, title: title.trim() || undefined })`，成功 `toastSuccess('admin.knowledge.upload.success')` 并清空标题与选择文件，失败 `toastError(error)`（展示后端翻译的 `message`）。
  - 底部提示小字 `admin.knowledge.upload.hint`。
- `KnowledgeDocumentList` 固定行为：
  - `Card` 标题 `admin.knowledge.list.title`；使用 `useKnowledgeDocuments(page)`；`isPending` 显示 3 行 `Skeleton`；`isError` 显示 `admin.knowledge.list.loadError` + 错误信息 + 重试按钮（`refetch`）；空态显示 `admin.knowledge.list.empty`。
  - 桌面表格（`hidden md:block`）列顺序：标题、文件名、大小、分块、状态、更新时间、操作；窄屏卡片列表（`md:hidden`）展示相同信息。
  - 状态徽标：`pending` 灰色（`Clock` 图标 + `admin.knowledge.status.pending`）、`processing` 蓝色（`Loader2` 旋转 + `admin.knowledge.status.processing`）、`ready` 绿色（`CheckCircle2` + `admin.knowledge.status.ready`）、`failed` 红色（`AlertCircle` + `admin.knowledge.status.failed`）；`failed` 文档在标题/行下方展示 `t('admin.knowledge.list.failureReason', { reason: errorMessage ?? t('admin.knowledge.status.failed') })`。
  - 操作列：重新索引图标按钮（`RefreshCw`，`pending`/`processing` 时禁用并降低透明度；`failed` 时文案 `admin.knowledge.actions.retry`，其他为 `admin.knowledge.actions.reindex`；成功 `toastSuccess('admin.knowledge.reindex.success')`，失败 `toastError`）；删除图标按钮（`Trash2`）打开 `ConfirmDialog`（标题 `admin.knowledge.delete.title`、描述 `admin.knowledge.delete.description`、确认文案 `admin.knowledge.delete.confirm`、`confirmVariant="destructive"`），确认后删除，成功 `toastSuccess('admin.knowledge.delete.success')`，失败 `toastError`；若删除的是当前页最后一条且 `page > 1`，成功后调用 `onPageChange(page - 1)`。
  - 列表底部 `<Pagination page={data?.page ?? page} pageSize={KNOWLEDGE_LIST_PAGE_SIZE} total={data?.total ?? 0} onPageChange={onPageChange} />`。
  - 更新时间列使用 `formatConversationTime(item.updatedAt)`；大小列使用 `formatFileSize(item.sizeBytes)`；分块列展示 `item.chunkCount`。

- [ ] **Step 1: 实现上传卡片与文档列表组件**

按 Interfaces 实现 `knowledge-upload-card.tsx` 与 `knowledge-document-list.tsx`；表格外层可加 `overflow-x-auto` 保证中等宽度不溢出；窄屏卡片布局与现有 `TaskCard` 风格一致，操作按钮复用项目图标按钮动效（`hover:scale-110 active:scale-[0.95] duration-200 ease-out`）。

- [ ] **Step 2: 构建验证**

Run: `pnpm --filter @repo/web typecheck && pnpm --filter @repo/web build`  
Expected: 构建成功。

- [ ] **Step 3: 格式化并等待确认后提交**

Run: `pnpm exec biome check --write .`  
Expected: 无错误。等待确认后提交：

```bash
git add apps/web/src/features/ai/components/knowledge-upload-card.tsx apps/web/src/features/ai/components/knowledge-document-list.tsx
git commit -m "feat(web): 新增知识文档上传卡片与列表组件"
```

---

### Task 3: `/admin/knowledge` 路由、管理员守卫与用户菜单入口

**Files:**

- Create: `apps/web/src/routes/_auth/admin/knowledge.tsx`
- Modify: `apps/web/src/components/layout/user-menu.tsx:19-23,92-97`
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`apps/web/src/i18n/locales/en-US.json`（若 Task 1 有遗漏 Key 在此补齐）

**Interfaces:**

- Consumes：`sessionQueryOptions`、`KnowledgeUploadCard`、`KnowledgeDocumentList`、`UserProfileDto.isAdmin`、`Link`、`BookOpen`（lucide）、`AppShell`（由 `_auth` 布局提供）。
- Produces：

```tsx
// apps/web/src/routes/_auth/admin/knowledge.tsx
export const Route = createFileRoute('/_auth/admin/knowledge')({
  beforeLoad: async ({ context }) => {
    const user = await context.queryClient.query(sessionQueryOptions)
    if (!user?.isAdmin) throw redirect({ to: '/' })
  },
  component: AdminKnowledgePage,
})
```

- 页面固定结构：标题 `admin.knowledge.title` + 说明 `admin.knowledge.description`（`space-y-1`，与现有任务/项目页标题区一致），下方 `space-y-6` 依次渲染 `<KnowledgeUploadCard />` 与 `<KnowledgeDocumentList page={page} onPageChange={setPage} />`；`page` 为 `useState(1)`；内容宽度沿用 `AppShell` 的 `max-w-5xl`。
- `UserMenu`：`user` prop 类型改为 `Pick<UserProfileDto, 'name' | 'email' | 'imageUrl' | 'isAdmin'>`；在分隔线后、设置项之前，当 `user.isAdmin` 为 true 时渲染：

  ```tsx
  <DropdownMenuItem asChild>
    <Link to="/admin/knowledge">
      <BookOpen className="size-4" />
      {t('userMenu.knowledge')}
    </Link>
  </DropdownMenuItem>
  ```

  `AppHeader` 已将完整 `UserProfileDto`（含 `isAdmin`）传入 `UserMenu`，无需改动。

- [ ] **Step 1: 实现路由页面与管理员菜单项**

按 Interfaces 创建 `apps/web/src/routes/_auth/admin/knowledge.tsx` 并修改 `user-menu.tsx`；确认 i18n `userMenu.knowledge` 与 `admin.knowledge.*` 已存在。

- [ ] **Step 2: 构建与手工验证**

Run: `pnpm --filter @repo/web typecheck && pnpm --filter @repo/web build`  
Expected: 构建成功并自动生成新路由。手工验证清单：

1. 管理员登录后用户菜单显示「知识库管理」；普通用户菜单不显示该入口。
2. 普通用户直接访问 `/admin/knowledge` 被重定向首页；管理员可正常进入，标题与说明正确，空列表展示引导空态。
3. 拖拽/选择 `.md`/`.txt`/`.pdf`/`.docx` 文件显示已选文件行（名称与大小），可选标题；选择 `.zip` 或超 5MB 文件被前端拒绝并提示对应文案。
4. 点击「上传并索引」按钮禁用并显示 loading；成功后清空选择、toast 提示并刷新列表；后端配置错误（如未配置 Embedding 模型）时 toast 展示后端 `message`。
5. 文档状态为待处理/处理中时每 2 秒自动刷新，状态徽标正确（处理中带旋转图标）；进入就绪/失败后停止轮询；失败行下方展示失败原因。
6. 处理中文档重新索引按钮禁用；失败文档显示「重试」；重新索引后 toast 并刷新列表；删除弹出确认框，确认后删除成功；分页切换正常。

- [ ] **Step 3: 格式化并等待确认后提交**

Run: `pnpm exec biome check --write . && pnpm typecheck`  
Expected: 无错误。等待确认后提交：

```bash
git add apps/web/src/routes/_auth/admin/knowledge.tsx apps/web/src/components/layout/user-menu.tsx apps/web/src/i18n/locales/zh-CN.json apps/web/src/i18n/locales/en-US.json apps/web/src/routeTree.gen.ts
git commit -m "feat(web): 新增管理员知识库管理页面与菜单入口"
```

> 若 `routeTree.gen.ts` 在提交前已由构建自动更新则一并提交；未变化时不加入提交。
