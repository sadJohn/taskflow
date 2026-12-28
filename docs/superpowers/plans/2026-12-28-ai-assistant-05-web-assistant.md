# AI 助手 05：前端 AI 助手 `/ai` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现登录用户 AI 助手页面 `/ai`：基于 `useChat` + `DefaultChatTransport` 的流式对话、会话侧栏（新建/切换/删除）、工具调用状态条、`streamdown` 流式 Markdown、历史消息校准、URL `?c=` 同步与顶栏「AI 助手」入口。

**Architecture:** 在 `apps/web/src/features/ai/` 下分层：`ai-api.ts` 封装会话/消息 REST；`ai-chat.ts` 封装 `DefaultChatTransport` 请求体裁剪、会话 ID 响应头同步、`useChat` hook、消息校准与纯工具函数；`ai-hooks.ts` 提供 TanStack Query 会话/消息 hooks；`components/` 提供聊天气泡、输入区、消息列表面板与会话侧栏；`routes/_auth/ai.tsx` 组装双栏固定高度卡片页面。用户私有查询 Key `['ai']` 注册到 `PRIVATE_QUERY_KEYS`。

**Tech Stack:** React 19、TanStack Router（文件式路由，`routeTree.gen.ts` 自动生成）、TanStack Query、Vercel AI SDK（`ai`、`@ai-sdk/react`）、`streamdown`、Tailwind CSS、shadcn 风格组件、lucide-react、i18next、Vitest。

**Spec:** `/Users/wangty/Workspace/taskflow/AI_ASSISTANT_SPEC.md`（2.1 依赖、4.2 接口、4.3 流式协议、7.1–7.2、7.5）

## Global Constraints

- 依赖按需引入：仅在 Task 1 安装 `ai`、`@ai-sdk/react`、`streamdown`（`pnpm --filter @repo/web add ai @ai-sdk/react streamdown`）。
- 前端仅通过 `DefaultChatTransport` 的 `prepareSendMessagesRequest` 发送 `{ message, conversationId?, timezone? }`，禁止把完整 `UIMessage[]` 发给登录对话接口；历史上下文由服务端从数据库加载。
- 请求头必须携带 `Accept-Language: getCurrentLanguage()` 与 Cookie（`credentials: 'include'`），`X-Conversation-Id` 响应头用于同步新会话 ID 与地址栏 `?c=`。
- 每次对话结束（`onFinish`）或请求失败/中止后，前端以 `GET /api/ai/conversations/:id/messages` 返回数据校准本地消息；切换会话时先显示 `Skeleton`，失败显示重试按钮。
- 所有 UI 文案接入 `i18next`，新增 Key 必须同时补 `zh-CN` 与 `en-US`；图标仅使用 `lucide-react`。
- 不手改 `apps/web/src/routeTree.gen.ts`；新增路由由 `vite build`/`vite dev` 自动生成。
- 本计划无 React 组件测试依赖（仓库未安装 `@testing-library/react`），纯函数逻辑通过 Vitest 覆盖，页面交互通过构建 + 本地手工/浏览器验证。
- 每个任务完成时：运行对应测试 + `pnpm exec biome check --write .` + `pnpm typecheck`，展示改动等待用户确认后再提交（一个任务一个 commit）。

## Review Focus

- **请求体裁剪与非法负载**：登录对话请求体只能含 `{ message, conversationId?, timezone? }`，不得携带 `UIMessage[]`；未选择会话时不能发送 `conversationId: undefined` 之外的字段——Task 1 的 `buildChatRequestPayload` 单测覆盖。
- **会话 ID 同步不中断流式输出**：收到 `X-Conversation-Id` 后应只更新本地会话 ID 与地址栏 `?c=`，不得重新挂载/重置 `useChat` 导致当前流被截断——Task 1/3 明确以 `conversationIdRef` + `replace` 导航实现，并在 Task 3 手工验证。
- **工具调用 parts 状态映射**：未知工具名、`input-streaming`/`input-available`/`output-available`/`output-error`/`dynamic-tool` 都必须有确定展示（loading/done/error 或跳过），不能因未知 part 抛错——Task 1 的 `getToolPartView` 单测覆盖。
- **503 AI_UNAVAILABLE 降级提示**：服务端未配置 Key 时历史消息仍可查看，输入区上方展示可关闭的常驻提示条，不能整页崩溃——Task 1 `isAiUnavailableError` 单测 + Task 3 渲染分支。
- **会话切换/删除与当前流冲突**：删除当前会话后应清空消息并回到新对话态；`useConversationMessages` 在生成中不得用旧数据覆盖正在流式输出的消息——Task 3 以 `status === 'ready'` 门控并在手工验证步骤检查。
- **错误时保留输入内容**：请求失败时 toast + 助手气泡内错误文案，且发送的草稿文本恢复到输入区不被清空——Task 3 以 `lastSentRef` 恢复实现并在手工验证步骤确认。

---

## 文件结构总览

**`apps/web`**

- 修改 `package.json`：新增 `ai`、`@ai-sdk/react`、`streamdown`。
- 修改 `src/lib/api-client.ts`：抽出并导出 `createApiErrorFromResponse` 供 chat transport 解析 `ApiResponse` 错误。
- 新增 `src/features/ai/ai-api.ts`：会话列表/消息加载/删除会话 REST。
- 新增 `src/features/ai/ai-chat.ts`：`DefaultChatTransport`、`useAssistantChat`、请求体裁剪、消息映射、工具 parts 解析、时间/搜索/错误纯函数。
- 新增 `src/features/ai/ai-hooks.ts`：`aiKeys` 与会话/消息 TanStack Query hooks。
- 修改 `src/features/auth/auth-hooks.ts`：`PRIVATE_QUERY_KEYS` 增加 `['ai']`。
- 新增 `src/features/ai/components/chat-message.tsx`、`chat-input.tsx`、`chat-panel.tsx`、`conversation-sidebar.tsx`。
- 新增 `src/routes/_auth/ai.tsx`。
- 修改 `src/components/layout/app-header.tsx`：登录用户显示「AI 助手」导航。
- 修改 `src/i18n/locales/zh-CN.json`、`src/i18n/locales/en-US.json`：新增 `nav.ai`、`ai.*`。
- 新增测试：`test/features/ai/ai-chat.test.ts`、`test/features/ai/ai-hooks.test.ts`。

---

### Task 1: 前端 AI 基础层（依赖、REST、Transport、Hooks、i18n）

**Files:**

- Modify: `apps/web/package.json`
- Modify: `apps/web/src/lib/api-client.ts`
- Create: `apps/web/src/features/ai/ai-api.ts`
- Create: `apps/web/src/features/ai/ai-chat.ts`
- Create: `apps/web/src/features/ai/ai-hooks.ts`
- Modify: `apps/web/src/features/auth/auth-hooks.ts:21`
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`apps/web/src/i18n/locales/en-US.json`
- Test: `apps/web/test/features/ai/ai-chat.test.ts`

**Interfaces:**

- Produces：

```ts
// apps/web/src/lib/api-client.ts
export function createApiErrorFromResponse(status: number, body: unknown, requestId?: string): ApiError

// apps/web/src/features/ai/ai-api.ts
export function listConversations(query: PaginationQuery): Promise<Paginated<AiConversationDto>>
export function listMessages(conversationId: string): Promise<AiMessageListDto>
export function deleteConversation(conversationId: string): Promise<null>

// apps/web/src/features/ai/ai-hooks.ts
export const aiKeys = {
  all: ['ai'] as const,
  conversations: () => [...aiKeys.all, 'conversations'] as const,
  conversationList: (query: PaginationQuery) => [...aiKeys.conversations(), query] as const,
  messages: (conversationId: string) => [...aiKeys.all, 'messages', conversationId] as const,
}
export const AI_CONVERSATION_LIST_QUERY: PaginationQuery // { page: 1, pageSize: 50 }
export function useConversationList(query?: PaginationQuery)
export function useConversationMessages(conversationId: string | null) // enabled: conversationId !== null
export function useDeleteConversation() // onSuccess invalidate aiKeys.conversations() 并 remove aiKeys.messages(id)

// apps/web/src/features/ai/ai-chat.ts
export function getUIMessageText(message: UIMessage): string // 拼接所有 text parts
export function buildChatRequestPayload(input: {
  messages: UIMessage[]
  conversationId?: string | null
  timezone?: string
}): { message: string; conversationId?: string; timezone?: string }
export function resolveBrowserTimezone(): string | undefined
export function mapAiMessagesToUIMessages(items: readonly AiMessageDto[]): UIMessage[]
export interface ToolPartView { toolName: string; status: 'loading' | 'done' | 'error' }
export function getToolPartView(part: unknown): ToolPartView | null
export function getToolLabelKey(toolName: string): 'ai.message.tool.list_projects' | 'ai.message.tool.get_project' | 'ai.message.tool.list_tasks' | 'ai.message.tool.get_task' | 'ai.message.tool.unknown'
export function isAiUnavailableError(error: unknown): boolean
export function shouldSubmitOnKeyDown(event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'isComposing'>): boolean
export function formatConversationTime(iso: string, now?: Date, locale?: string): string
export function parseAiConversationSearch(search: Record<string, unknown>): { c?: string }
export function createAssistantTransport(getConversationId: () => string | null): DefaultChatTransport<UIMessage>
export interface UseAssistantChatOptions {
  conversationId: string | null
  onConversationIdChange: (id: string) => void
  onConversationsChange?: () => void | Promise<void>
  onError?: (error: unknown) => void
}
export interface UseAssistantChatResult {
  messages: UIMessage[]
  status: ChatStatus // 'ready' | 'submitted' | 'streaming' | 'error'
  error: unknown
  sendMessage: (text: string) => void
  stop: () => void
  setMessages: (messages: UIMessage[]) => void
  reset: () => void
}
export function useAssistantChat(options: UseAssistantChatOptions): UseAssistantChatResult
```

- 行为固定值：
  - `buildChatRequestPayload`：`message` 取 `messages` 中最后一条 `role === 'user'` 消息的文本（`trim()` 后）；`conversationId`/`timezone` 为空字符串/`undefined`/`null` 时不出现在返回对象中。
  - `getToolPartView` 识别 `type` 以 `tool-` 开头（工具名为去掉前缀部分），也识别 `type === 'dynamic-tool'` 使用 `part.toolName`；状态映射：`input-streaming`/`input-available` → `loading`，`output-available` → `done`，`output-error` → `error`，其他（含无 `type` 非对象）返回 `null`。
  - `shouldSubmitOnKeyDown`：`key === 'Enter' && !shiftKey && !isComposing` 返回 `true`，其余 `false`。
  - `formatConversationTime`：差值 <60 秒返回 `Intl.RelativeTimeFormat(locale ?? 'zh-CN', { numeric: 'auto' }).format(0, 'second')`；否则按分钟/小时/天取整格式化（<60 分钟按分钟、<24 小时按小时、否则按天，负数表示过去时间）。
  - `parseAiConversationSearch`：`search.c` 为非空字符串时返回 `{ c: value.trim() }`，否则返回 `{}`。
  - `createAssistantTransport`：`api: \`${env.apiBaseUrl}/api/ai/chat\``、`credentials: 'include'`、`headers: () => ({ 'Accept-Language': getCurrentLanguage() })`、自定义 `fetch`在`!response.ok`时解析 JSON 并`throw createApiErrorFromResponse(response.status, body, response.headers.get('x-request-id') ?? undefined)`；`prepareSendMessagesRequest: ({ messages }) => ({ body: buildChatRequestPayload({ messages, conversationId: getConversationId(), timezone: resolveBrowserTimezone() }) })`。
  - `useAssistantChat`：`conversationIdRef` 每次渲染同步；`onResponse` 读取 `response.headers.get(AI_CONVERSATION_ID_HEADER)`，非空且与当前不同则调用 `onConversationIdChange`；`onFinish` 用 `listMessages(id)` 校准 `setMessages(mapAiMessagesToUIMessages(items))` 并调用 `onConversationsChange?.()`；`onError` 调用 `options.onError` 并在已有会话 ID 时尝试校准；`stop` 直接调用 SDK `stop()`，由 `onFinish`/状态回归后的校准兜底；`reset` 清空 `messages`。
- i18n Key 固定集合（`zh-CN` / `en-US` 同步）：`nav.ai`；`ai.title`、`ai.description`、`ai.newConversation`、`ai.conversations`、`ai.conversationTitle`（`AI 助手 · {{title}}`）、`ai.emptyConversations`、`ai.deleteTitle`、`ai.deleteDescription`、`ai.deleteConfirm`、`ai.deleteSuccess`、`ai.mobileSelectPlaceholder`、`ai.empty.title`、`ai.empty.description`、`ai.empty.examples.dueThisWeek`、`ai.empty.examples.activeProjects`、`ai.empty.examples.taskOverview`、`ai.empty.examples.howToUse`、`ai.input.placeholder`、`ai.input.hint`、`ai.input.send`、`ai.input.stop`、`ai.message.assistant`、`ai.message.thinking`、`ai.message.tool.list_projects`、`ai.message.tool.get_project`、`ai.message.tool.list_tasks`、`ai.message.tool.get_task`、`ai.message.tool.unknown`、`ai.message.tool.loading`、`ai.message.tool.done`、`ai.message.tool.error`、`ai.message.error`、`ai.error.unavailable`、`ai.error.unavailableHint`、`ai.error.conversationNotFound`、`ai.error.requestFailed`、`ai.messages.loading`、`ai.messages.loadError`、`ai.messages.retry`、`ai.scrollToBottom`。copy 示例：`ai.empty.title` = 「有什么可以帮你？」/「How can I help?」；`ai.input.hint` = 「Enter 发送，Shift + Enter 换行 · AI 可能出错，请核对重要信息」。

- [ ] **Step 1: 安装依赖**

```bash
pnpm --filter @repo/web add ai @ai-sdk/react streamdown
```

用途：`ai` + `@ai-sdk/react` 提供 `useChat`、`DefaultChatTransport` 与 UI Message Stream 客户端；`streamdown` 负责流式未闭合 Markdown 渲染（规格指定）。

- [ ] **Step 2: 编写失败的前端纯函数单测**

创建 `apps/web/test/features/ai/ai-chat.test.ts`：

```ts
import type { UIMessage } from 'ai'
import { ApiError } from '@/lib/api-error'
import { describe, expect, it } from 'vitest'
import {
  buildChatRequestPayload,
  formatConversationTime,
  getToolLabelKey,
  getToolPartView,
  getUIMessageText,
  isAiUnavailableError,
  mapAiMessagesToUIMessages,
  parseAiConversationSearch,
  shouldSubmitOnKeyDown,
} from '@/features/ai/ai-chat'

function userMessage(text: string): UIMessage {
  return { id: `u-${text}`, role: 'user', parts: [{ type: 'text', text }] }
}

describe('AI 聊天纯函数', () => {
  it('请求体裁剪只保留最新用户文本、会话 ID 与时区', () => {
    const messages = [
      userMessage('第一句'),
      {
        ...userMessage('第二句'),
        parts: [
          { type: 'text', text: ' 第二句 ' },
          { type: 'text', text: '补充' },
        ] as UIMessage['parts'],
      },
    ]
    expect(
      buildChatRequestPayload({ messages, conversationId: 'c1', timezone: 'Asia/Shanghai' }),
    ).toEqual({
      message: '第二句 补充',
      conversationId: 'c1',
      timezone: 'Asia/Shanghai',
    })
    expect(buildChatRequestPayload({ messages, conversationId: null, timezone: '' })).toEqual({
      message: '第二句 补充',
    })
    expect(getUIMessageText(messages[0] as UIMessage)).toBe('第一句')
  })

  it('工具 parts 状态映射覆盖静态/动态工具与错误状态', () => {
    expect(getToolPartView({ type: 'tool-list_tasks', state: 'input-streaming' })).toEqual({
      toolName: 'list_tasks',
      status: 'loading',
    })
    expect(getToolPartView({ type: 'tool-list_tasks', state: 'output-available' })).toEqual({
      toolName: 'list_tasks',
      status: 'done',
    })
    expect(getToolPartView({ type: 'tool-get_task', state: 'output-error' })).toEqual({
      toolName: 'get_task',
      status: 'error',
    })
    expect(
      getToolPartView({ type: 'dynamic-tool', toolName: 'get_project', state: 'input-available' }),
    ).toEqual({
      toolName: 'get_project',
      status: 'loading',
    })
    expect(getToolPartView({ type: 'text', text: 'hi' })).toBeNull()
    expect(getToolPartView(null)).toBeNull()
  })

  it('工具名称映射到固定 i18n Key，未知工具降级', () => {
    expect(getToolLabelKey('list_tasks')).toBe('ai.message.tool.list_tasks')
    expect(getToolLabelKey('unknown_tool')).toBe('ai.message.tool.unknown')
  })

  it('会话消息映射为仅含文本 parts 的 UIMessage', () => {
    const ui = mapAiMessagesToUIMessages([
      {
        id: 'm1',
        conversationId: 'c1',
        role: 'user',
        content: '你好',
        createdAt: '2026-12-28T00:00:00.000Z',
      },
      {
        id: 'm2',
        conversationId: 'c1',
        role: 'assistant',
        content: '你好！',
        createdAt: '2026-12-28T00:00:01.000Z',
      },
    ])
    expect(ui).toEqual([
      { id: 'm1', role: 'user', parts: [{ type: 'text', text: '你好' }] },
      { id: 'm2', role: 'assistant', parts: [{ type: 'text', text: '你好！' }] },
    ])
  })

  it('识别 AI 不可用错误并处理键盘发送规则', () => {
    expect(
      isAiUnavailableError(
        new ApiError({ code: 'AI_UNAVAILABLE', message: '不可用', status: 503 }),
      ),
    ).toBe(true)
    expect(
      isAiUnavailableError(new ApiError({ code: 'NOT_FOUND', message: '不存在', status: 404 })),
    ).toBe(false)
    expect(isAiUnavailableError(new Error('network'))).toBe(false)
    expect(shouldSubmitOnKeyDown({ key: 'Enter', shiftKey: false, isComposing: false })).toBe(true)
    expect(shouldSubmitOnKeyDown({ key: 'Enter', shiftKey: true, isComposing: false })).toBe(false)
    expect(shouldSubmitOnKeyDown({ key: 'Enter', shiftKey: false, isComposing: true })).toBe(false)
    expect(shouldSubmitOnKeyDown({ key: 'a', shiftKey: false, isComposing: false })).toBe(false)
  })

  it('相对时间短期显示刚刚，并按分钟/小时/天格式化', () => {
    const now = new Date('2026-12-28T12:00:00.000Z')
    expect(formatConversationTime('2026-12-28T11:59:30.000Z', now, 'en-US')).toBe('now')
    expect(formatConversationTime('2026-12-28T11:55:00.000Z', now, 'en-US')).toBe('5 minutes ago')
    expect(formatConversationTime('2026-12-28T10:00:00.000Z', now, 'en-US')).toBe('2 hours ago')
    expect(formatConversationTime('2026-12-26T12:00:00.000Z', now, 'en-US')).toBe('2 days ago')
  })

  it('解析 ?c= 会话搜索参数', () => {
    expect(parseAiConversationSearch({ c: ' conv-1 ' })).toEqual({ c: 'conv-1' })
    expect(parseAiConversationSearch({ c: '' })).toEqual({})
    expect(parseAiConversationSearch({ c: ['a'] })).toEqual({})
    expect(parseAiConversationSearch({})).toEqual({})
  })
})
```

在 `apps/web/test/features/ai/ai-hooks.test.ts` 编写最小测试：断言 `aiKeys.conversationList({ page: 1, pageSize: 50 })` 以 `['ai']` 开头且 `AI_CONVERSATION_LIST_QUERY` 为 `{ page: 1, pageSize: 50 }`（避免导出未使用常量）。

- [ ] **Step 3: 运行测试确认失败**

Run: `pnpm --filter @repo/web exec vitest run test/features/ai/ai-chat.test.ts test/features/ai/ai-hooks.test.ts`  
Expected: FAIL，模块不存在。

- [ ] **Step 4: 实现 AI 基础层**

1. `api-client.ts`：把现有 `toApiError` 的解析逻辑抽出为 `export function createApiErrorFromResponse(status: number, body: unknown, requestId?: string): ApiError`（保持 message 优先取 `body.message`，其次 `translateKey(messageKey)`，最后 `fallbackMessage(status)`；`code` 缺省 `HTTP_${status}`），`toApiError` 改为调用它。
2. 按 Interfaces 实现 `ai-api.ts`（`request('ai/conversations', { searchParams })`、`request(\`ai/conversations/${encodeURIComponent(id)}/messages\`)`、`request(\`ai/conversations/${encodeURIComponent(id)}\`, { method: 'DELETE' })`）。
3. 按 Interfaces 实现 `ai-chat.ts`；`useAssistantChat` 用 `useRef` 保存最新 `conversationId`、回调与 transport 实例（transport 只创建一次，`getConversationId` 读取 ref），`useChat({ transport, onResponse, onFinish, onError })`；`sendMessage(text)` 调用 SDK `sendMessage({ text })`。
4. 按 Interfaces 实现 `ai-hooks.ts`；`useConversationList` 查询 `listConversations(query)`，`useConversationMessages` 查询 `listMessages(conversationId)` 且 `enabled: conversationId !== null`；`useDeleteConversation` 成功后 `queryClient.removeQueries({ queryKey: aiKeys.messages(id) })` 并 invalidate `aiKeys.conversations()`。
5. `auth-hooks.ts` 的 `PRIVATE_QUERY_KEYS` 增加 `['ai']`。
6. 在 `zh-CN.json` 与 `en-US.json` 同步添加 Global Constraints 中的 i18n Key 集合（嵌套结构 `nav.ai`、`ai.*`）。

- [ ] **Step 5: 运行测试验证通过**

Run: `pnpm --filter @repo/web exec vitest run test/features/ai/ai-chat.test.ts test/features/ai/ai-hooks.test.ts`  
Expected: PASS。

- [ ] **Step 6: 格式化、类型检查并等待确认后提交**

Run: `pnpm exec biome check --write . && pnpm typecheck`  
Expected: 无错误。等待确认后提交：

```bash
git add apps/web/package.json pnpm-lock.yaml apps/web/src/lib/api-client.ts apps/web/src/features/ai apps/web/src/features/auth/auth-hooks.ts apps/web/src/i18n/locales/zh-CN.json apps/web/src/i18n/locales/en-US.json apps/web/test/features/ai
git commit -m "feat(web): 搭建 AI 聊天传输层、查询 hooks 与文案"
```

---

### Task 2: 聊天气泡、输入区与消息列表面板组件

**Files:**

- Create: `apps/web/src/features/ai/components/chat-message.tsx`
- Create: `apps/web/src/features/ai/components/chat-input.tsx`
- Create: `apps/web/src/features/ai/components/chat-panel.tsx`

**Interfaces:**

- Consumes（Task 1）：`getUIMessageText`、`getToolPartView`、`getToolLabelKey`、`shouldSubmitOnKeyDown`、`ai.*` i18n Key；`Button`、`Textarea`、`Skeleton`、`cn`。
- Produces：

```tsx
// chat-message.tsx
interface ChatMessageProps {
  message: UIMessage
  isStreaming?: boolean // 助手气泡末尾显示闪烁光标
  showToolParts?: boolean // 默认 true；游客客服传 false
}
export function ChatMessage(props: ChatMessageProps): ReactNode

// chat-input.tsx
interface ChatInputProps {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  isGenerating: boolean
  disabled?: boolean
  placeholder: string
  hint: string
}
export function ChatInput(props: ChatInputProps): ReactNode

// chat-panel.tsx
interface ChatPanelProps {
  title?: ReactNode
  toolbar?: ReactNode
  messages: UIMessage[]
  isGenerating: boolean
  showToolParts?: boolean
  emptyContent: ReactNode
  isLoading?: boolean
  loadError?: { message: string; onRetry: () => void } | null
  errorText?: string | null
  notice?: { message: string; onDismiss: () => void } | null
  draft: string
  onDraftChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  inputDisabled?: boolean
  placeholder: string
  hint: string
}
export function ChatPanel(props: ChatPanelProps): ReactNode
```

- 视觉与交互固定：
  - 用户气泡右对齐 `bg-primary text-primary-foreground max-w-[80%]`、圆角；助手气泡左对齐 `Sparkles` 图标 + `bg-card border max-w-[85%]`；消息正文遍历 `message.parts`：`type === 'text'` 使用 `streamdown` 的 `Streamdown` 渲染；`showToolParts` 为 true 时工具 parts 用 `getToolPartView` 在气泡内渲染一行状态条（loading：`Loader2` 旋转 + `ai.message.tool.loading`；done：`Check` + `ai.message.tool.done`；error：红色 + `ai.message.tool.error`），工具名称从 `getToolLabelKey` 取对应 `ai.message.tool.*`。
  - `ChatInput`：`Textarea` 自适应高度（最高约 5 行，`rows` 受控或 `scrollHeight` 计算并限制 `max-h-32`）；右侧固定尺寸图标按钮（`size-9`）：可发送为 `Send`（`aria-label={t('ai.input.send')}`），生成中为 `Square`（`aria-label={t('ai.input.stop')}`），空内容或 `disabled` 时禁用发送；`onKeyDown` 使用 `shouldSubmitOnKeyDown` 且阻止默认换行后调用 `onSend`；底部小字 `hint`。
  - `ChatPanel`：外层 `flex h-full flex-col`；标题/toolbar 顶部 `border-b`；消息区 `flex-1 overflow-y-auto` 独立滚动；`isLoading` 显示 3 行 `Skeleton`；`loadError` 显示错误文案与重试按钮；`messages.length === 0 && !isLoading && !loadError` 显示 `emptyContent`；`errorText` 存在时在消息末尾渲染助手错误气泡（`ai.message.error` 文案优先 `errorText`）；`notice` 存在时在输入区上方显示带关闭按钮（`X`）的提示条；输入区底部 `border-t` 包含 `ChatInput`。
  - 自动滚动：监听消息区 `scroll` 计算距底部阈值（约 80px），接近底部时新消息/流式更新自动滚到底部；用户上滚时停止自动滚动并显示「回到底部」悬浮按钮（`ArrowDown` + `ai.scrollToBottom`），点击后滚到底部并恢复自动滚动。

- [ ] **Step 1: 实现三个 UI 组件**

按 Interfaces 实现 `chat-message.tsx`、`chat-input.tsx`、`chat-panel.tsx`。`streamdown` 渲染用法以安装版本导出为准（默认 `<Streamdown>{text}</Streamdown>`）；若某条消息包含多个 text parts 可分别渲染或合并文本再用 `Streamdown` 渲染（保持流式输出时最后一个 text part 可见）。所有图标按钮动效沿用项目约定 `hover:scale-110 active:scale-[0.95] duration-200 ease-out`。

- [ ] **Step 2: 构建验证**

Run: `pnpm --filter @repo/web typecheck && pnpm --filter @repo/web build`  
Expected: 构建成功且 `routeTree.gen.ts` 无报错。

- [ ] **Step 3: 格式化并等待确认后提交**

Run: `pnpm exec biome check --write .`  
Expected: 无错误。等待确认后提交：

```bash
git add apps/web/src/features/ai/components/chat-message.tsx apps/web/src/features/ai/components/chat-input.tsx apps/web/src/features/ai/components/chat-panel.tsx
git commit -m "feat(web): 新增 AI 聊天气泡、输入区与消息面板组件"
```

---

### Task 3: `/ai` 页面、会话侧栏与导航入口

**Files:**

- Create: `apps/web/src/features/ai/components/conversation-sidebar.tsx`
- Create: `apps/web/src/routes/_auth/ai.tsx`
- Modify: `apps/web/src/components/layout/app-header.tsx:22-31`
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`apps/web/src/i18n/locales/en-US.json`（如 Task 1 有遗漏 Key 在此补齐）

**Interfaces:**

- Consumes：`useAssistantChat`、`createAssistantTransport`、`mapAiMessagesToUIMessages`、`formatConversationTime`、`parseAiConversationSearch`、`isAiUnavailableError`、`useConversationList`、`useConversationMessages`、`useDeleteConversation`、`AI_CONVERSATION_LIST_QUERY`、`ChatPanel`、`ChatMessage`、`ConfirmDialog`、`Button`、`Select`、`Skeleton`、`Card`、`Sparkles`/`Plus`/`Trash2`/`BookOpen` 等 lucide 图标、`i18next`。
- Produces：

```tsx
// conversation-sidebar.tsx
interface ConversationSidebarProps {
  items: AiConversationDto[]
  activeId: string | null
  isPending: boolean
  isError: boolean
  errorMessage: string
  onRetry: () => void
  onSelect: (id: string) => void
  onNew: () => void
  onDeleted: () => void
}
export function ConversationSidebar(props: ConversationSidebarProps): ReactNode
// 内部持有待删除会话与 ConfirmDialog 状态；调用 useDeleteConversation，成功后 toastSuccess('ai.deleteSuccess') 并调用 onDeleted()
```

- `/ai` 路由固定行为：
  - `createFileRoute('/_auth/ai')`，`validateSearch: (search) => parseAiConversationSearch(search)`；`component: AiAssistantPage`。
  - `const conversationId = search.c ?? null`；`const [draft, setDraft] = useState('')`；`const lastSentRef = useRef('')`；`const [noticeVisible, setNoticeVisible] = useState(true)`；`const [errorText, setErrorText] = useState<string | null>(null)`。
  - 会话列表：`useConversationList(AI_CONVERSATION_LIST_QUERY)`。
  - 历史加载：`useConversationMessages(conversationId)`；当 `conversationId` 变化且 `status === 'ready'` 且查询有数据时通过 `setMessages(mapAiMessagesToUIMessages(items))` 注入；加载中显示 `ChatPanel` 的 `isLoading`，失败显示 `loadError` 重试。
  - `useAssistantChat({ conversationId, onConversationIdChange, onConversationsChange, onError })`：
    - `onConversationIdChange(id)`：用 `navigate({ to: '/ai', search: { c: id }, replace: true })` 同步地址栏（不触发组件重建/流中断），并 invalidate 会话列表。
    - `onConversationsChange`：invalidate `aiKeys.conversations()`，并保证当前会话消息已由 hook 内部校准。
    - `onError(error)`：`toastError(error)`；`setErrorText(error instanceof ApiError ? error.message : t('ai.message.error'))`；若 `isAiUnavailableError(error)` 则显示常驻提示条；`onError` 回调内避免读取过期 state，统一用函数式更新恢复草稿：`setDraft((current) => (current === '' ? lastSentRef.current : current))`（`lastSentRef.current` 非空时）。
  - `handleSend()`：`const text = draft.trim(); if (!text) return`；`lastSentRef.current = text`；`setDraft('')`；`setErrorText(null)`；`sendMessage(text)`。若当前不是已有会话且新建会话，首次消息发送后 `onResponse` 同步 `?c=`。
  - `handleNew()`：若生成中先 `stop()`；`setMessages([])`；`setErrorText(null)`；`navigate({ to: '/ai', search: {}, replace: true })`。
  - `handleSelect(id)`：若生成中先 `stop()`；`navigate({ to: '/ai', search: { c: id } })`；`setErrorText(null)`。
  - 删除回调 `onDeleted`：若删除的是当前 `conversationId` 则 `handleNew()`。
  - 布局：外层 `<div className="flex h-[calc(100dvh-7.5rem)] min-h-140 overflow-hidden rounded-xl border bg-background">`；左侧 `ConversationSidebar` 宽 `w-60 shrink-0 border-r` 且 `< md` 隐藏（`hidden md:flex`）；右侧 `flex min-w-0 flex-1 flex-col`。移动端在 `ChatPanel` 的 `toolbar` 中渲染原生 `Select` 切换会话（值为 `conversationId ?? ''`，选项来自会话列表，不可选占位 `ai.mobileSelectPlaceholder`）+ 新建对话图标按钮（`Plus`）。
  - 头部标题：`t('ai.conversationTitle', { title: activeConversation?.title ?? t('ai.title') })` 或未选中时 `t('ai.title')`。
  - 空态（无消息）：`Sparkles` 图标 + `ai.empty.title` + `ai.empty.description` + 4 个示例问题按钮（`ai.empty.examples.*`，点击后 `setDraft(example); handleSendWith(example)`，即直接把示例文本作为 `message` 发送，不依赖异步 state）；每个示例点击前同样 `lastSentRef.current = example`、`setErrorText(null)`、`sendMessage(example)`。
  - 503 提示条：`noticeVisible && unavailable` 时传入 `ChatPanel.notice`，文案 `ai.error.unavailable` + `ai.error.unavailableHint`，可关闭（`setNoticeVisible(false)`）；历史消息仍可查看与切换。
  - 生成中最近一条助手气泡末尾光标闪烁：`ChatPanel` 将 `isStreaming={status === 'streaming'}` 传给最后一条助手 `ChatMessage`（`chat-panel` 内部处理）。
- `AppHeader`：已登录用户在「项目」后增加 `<Link to="/ai" className="text-sm text-muted-foreground hover:text-foreground">{t('nav.ai')}</Link>`；游客入口在计划 06 添加。

- [ ] **Step 1: 实现会话侧栏与 `/ai` 路由页面**

按 Interfaces 实现 `conversation-sidebar.tsx`（顶部全宽「新建对话」按钮 `Plus`；列表按 `updatedAt` 倒序展示，项内单行截断标题 + `formatConversationTime(updatedAt)`；`hover`/选中态显示 `Trash2` 图标按钮，点击 `stopPropagation` 打开 `ConfirmDialog`；当前会话 `bg-muted`；`isPending` 显示 3 行 `Skeleton`；空列表显示 `ai.emptyConversations`；加载失败显示错误与重试）和 `routes/_auth/ai.tsx`。

- [ ] **Step 2: 更新顶栏导航**

在 `AppHeader` 已登录分支添加 AI 助手链接；确认 i18n `nav.ai` 已存在。

- [ ] **Step 3: 构建与手工验证**

Run: `pnpm --filter @repo/web typecheck && pnpm --filter @repo/web build`  
Expected: 构建成功。手工验证清单（本地启动 dev 服务后检查）：

1. 登录用户访问 `/ai` 显示双栏固定高度卡片，侧栏空态显示「暂无历史对话」。
2. 未配置 `GOOGLE_GENERATIVE_AI_API_KEY` 时发送消息显示可关闭的不可用提示条、toast 错误且输入草稿恢复；历史会话仍可切换查看。
3. 配置 Key 后发送「本周到期的任务」出现工具状态条（正在查询→已完成）、流式 Markdown 与末尾光标；发送完成后侧栏出现新会话且 `?c=` 已更新，刷新页面消息保留。
4. 切换/新建/删除会话（含当前会话删除回到新对话）行为符合预期；移动端宽度（< md）侧栏隐藏并出现会话下拉与新建按钮。
5. 生成中点击停止，保留已生成内容并在结束后与服务端持久化消息一致。

- [ ] **Step 4: 格式化并等待确认后提交**

Run: `pnpm exec biome check --write .`  
Expected: 无错误。等待确认后提交：

```bash
git add apps/web/src/features/ai/components/conversation-sidebar.tsx apps/web/src/routes/_auth/ai.tsx apps/web/src/components/layout/app-header.tsx apps/web/src/i18n/locales/zh-CN.json apps/web/src/i18n/locales/en-US.json apps/web/src/routeTree.gen.ts
git commit -m "feat(web): 新增 AI 助手页面与会话侧栏"
```

> 若 `routeTree.gen.ts` 在提交前已由构建自动更新则一并提交；未变化时不加入提交。
