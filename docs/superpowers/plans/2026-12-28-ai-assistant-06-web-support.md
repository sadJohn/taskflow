# AI 助手 06：前端游客智能客服 `/support` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现公开的游客智能客服页面 `/support`：复用聊天气泡/输入区/面板组件，通过 `DefaultChatTransport` 发送裁剪后的 `{ message, history, timezone }`，对话仅保存在组件内存；并补齐顶栏游客入口与首页游客入口。

**Architecture:** 在 `ai-chat.ts` 增加游客专用请求体裁剪、transport 与 `useSupportChat`（无会话持久化、无历史校准），纯函数由 Vitest 覆盖；`components/support-chat.tsx` 复用 `ChatPanel`/`ChatMessage`，以欢迎气泡 + 4 个常见问题作为空态；新增公开路由 `routes/support.tsx`，在 `AppHeader` 与首页欢迎区添加游客入口与文案。

**Tech Stack:** React 19、TanStack Router（公开布局路由）、Vercel AI SDK `useChat` + `DefaultChatTransport`、Tailwind CSS、lucide-react、i18next、Vitest。

**Spec:** `/Users/wangty/Workspace/taskflow/AI_ASSISTANT_SPEC.md`（7.1 路由与入口、7.3 游客客服）

## Global Constraints

- `/support` 为公开路由（不放在 `routes/_auth` 下），无需登录即可访问；不显示会话侧栏、工具状态条与历史加载。
- 请求体裁剪固定：`{ message, history（最近 10 条，仅 user/assistant 且 content 非空，扁平化为 { role, content }）, timezone? }`；对话仅保存在组件内存，刷新即清空。
- 复用计划 05 的 `ChatPanel`/`ChatMessage`/`ChatInput` 与 `streamdown` 渲染，不重复实现气泡与输入逻辑；图标仅使用 `lucide-react`。
- 新增 i18n Key 必须同时补 `zh-CN` 与 `en-US`；不手改 `routeTree.gen.ts`。
- 每个任务完成时：运行对应测试 + `pnpm exec biome check --write .` + `pnpm typecheck`，展示改动等待用户确认后再提交（一个任务一个 commit）。

## Review Focus

- **游客历史裁剪与角色合法性**：只取最近 10 条、过滤空内容，`message` 只取最新用户消息文本，且 `role` 仅 `user`/`assistant`，不把工具 parts 或 UI 元数据发给服务端——Task 1 单测覆盖。
- **多轮上下文顺序**：历史必须按时间升序保留最近 10 条（截断最旧的，而不是保留最旧的），保证与当前 `message` 拼接后轮次连续——Task 1 单测覆盖。
- **游客页面误展示登录态数据**：不支持历史加载、会话切换、工具状态条；发送失败时保留草稿并恢复输入，刷新页面清空对话——Task 2 实现与手工验证清单覆盖。
- **入口按登录态切换**：顶栏登录用户显示「AI 助手」、游客显示「智能客服」；首页游客在登录/注册旁显示「智能客服」次按钮；已登录用户访问 `/support` 显示「前往 AI 助手」链接——Task 2 手工验证清单覆盖。
- **HTTP 错误解析**：非 2xx（校验错误、429 限流、503 未配置）统一解析 `ApiResponse` 文案并通过 toast + 气泡错误文案展示——复用 `createApiErrorFromResponse`，Task 1 单测覆盖该解析函数对 503 `AI_UNAVAILABLE` 负载的 code/message/requestId 映射，transport 的自定义 fetch 直接复用它。

---

## 文件结构总览

**`apps/web`**

- 修改 `src/features/ai/ai-chat.ts`：新增 `buildSupportChatRequestPayload`、`createSupportTransport`、`useSupportChat`。
- 新增 `src/features/ai/components/support-chat.tsx`。
- 新增 `src/routes/support.tsx`。
- 修改 `src/components/layout/app-header.tsx`：游客显示「智能客服」入口。
- 修改 `src/routes/index.tsx`：首页游客入口增加「智能客服」次按钮。
- 修改 `src/i18n/locales/zh-CN.json`、`src/i18n/locales/en-US.json`：新增 `nav.support`、`welcome.cta.support`、`support.*`。
- 新增测试：`test/features/ai/support-chat.test.ts`。

---

### Task 1: 游客聊天传输层与请求体裁剪

**Files:**

- Modify: `apps/web/src/features/ai/ai-chat.ts`
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`apps/web/src/i18n/locales/en-US.json`
- Test: `apps/web/test/features/ai/support-chat.test.ts`

**Interfaces:**

- Consumes：`createApiErrorFromResponse`、`env.apiBaseUrl`、`getCurrentLanguage`、`resolveBrowserTimezone`、`getUIMessageText`、`AiSupportChatRequest`、`DefaultChatTransport`、`useChat`。
- Produces：

```ts
// apps/web/src/features/ai/ai-chat.ts
export function buildSupportChatRequestPayload(
  messages: UIMessage[],
  timezone?: string,
): {
  message: string
  history: Array<{ role: 'user' | 'assistant'; content: string }>
  timezone?: string
}
export function createSupportTransport(): DefaultChatTransport<UIMessage>
export interface UseSupportChatOptions {
  onError?: (error: unknown) => void
}
export interface UseSupportChatResult {
  messages: UIMessage[]
  status: ChatStatus
  error: unknown
  sendMessage: (text: string) => void
  stop: () => void
}
export function useSupportChat(options?: UseSupportChatOptions): UseSupportChatResult
```

- 固定行为：
  - `buildSupportChatRequestPayload`：从 `messages` 末尾向前找最后一条 `role === 'user'` 的消息作为 `message`（文本 `trim()`，找不到则为空串）；其之前的消息按顺序过滤 `role` 为 `user`/`assistant` 且文本非空，映射 `{ role, content }` 后 `.slice(-10)`；`timezone` 非空时才能出现在返回对象中。
  - `createSupportTransport`：`api: \`${env.apiBaseUrl}/api/ai/support/chat\``、`credentials: 'include'`、`headers: () => ({ 'Accept-Language': getCurrentLanguage() })`、自定义 `fetch`错误解析与助手 transport 相同（复用`createApiErrorFromResponse`）；`prepareSendMessagesRequest: ({ messages }) => ({ body: buildSupportChatRequestPayload(messages, resolveBrowserTimezone()) })`。
  - `useSupportChat`：transport 只创建一次（`useRef`），`useChat({ transport, onError: (error) => optionsRef.current?.onError?.(error) })`；无持久化、无 `X-Conversation-Id` 处理。
- i18n 新增 Key（Task 1 先补齐全部 `support.*` 与 `nav.support`、`welcome.cta.support`，Task 2 直接使用）：`nav.support`、`welcome.cta.support`、`support.title`、`support.description`、`support.welcome`、`support.examples.whatCanDo`、`support.examples.howToCreateProject`、`support.examples.howToAssignTask`、`support.examples.loginMethods`、`support.input.placeholder`、`support.input.hint`、`support.footer`、`support.goToAssistant`、`support.error`。

- [ ] **Step 1: 编写失败的游客请求体单测**

创建 `apps/web/test/features/ai/support-chat.test.ts`：

```ts
import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import { buildSupportChatRequestPayload } from '@/features/ai/ai-chat'
import { createApiErrorFromResponse } from '@/lib/api-client'

function msg(role: 'user' | 'assistant', text: string, id = `${role}-${text}`): UIMessage {
  return { id, role, parts: [{ type: 'text', text }] }
}

describe('buildSupportChatRequestPayload', () => {
  it('最新用户消息作为 message，其余按顺序作为 history 并携带时区', () => {
    const messages = [msg('user', '提问一'), msg('assistant', '回答一'), msg('user', '提问二')]
    expect(buildSupportChatRequestPayload(messages, 'Asia/Shanghai')).toEqual({
      message: '提问二',
      history: [
        { role: 'user', content: '提问一' },
        { role: 'assistant', content: '回答一' },
      ],
      timezone: 'Asia/Shanghai',
    })
  })

  it('history 仅保留最近 10 条且过滤空内容', () => {
    const messages: UIMessage[] = []
    for (let index = 0; index < 7; index += 1) {
      messages.push(msg('user', `问${index}`, `u${index}`))
      messages.push(msg('assistant', `答${index}`, `a${index}`))
    }
    messages.push(msg('assistant', '   ', 'empty'))
    messages.push(msg('user', '最新问题', 'last'))

    const payload = buildSupportChatRequestPayload(messages)
    expect(payload.message).toBe('最新问题')
    expect(payload.history).toHaveLength(10)
    expect(payload.history[0]).toEqual({ role: 'user', content: '问2' })
    expect(payload.history[9]).toEqual({ role: 'assistant', content: '答6' })
    expect(payload).not.toHaveProperty('timezone')
  })

  it('没有用户消息时 message 为空串且 history 为空', () => {
    expect(buildSupportChatRequestPayload([msg('assistant', '你好')]).message).toBe('')
  })

  it('将后端 ApiResponse 错误解析为带 code 与 message 的 ApiError', () => {
    const error = createApiErrorFromResponse(
      503,
      {
        code: 'AI_UNAVAILABLE',
        messageKey: 'ai.error.unavailable',
        message: 'AI 服务未配置或暂不可用',
        data: null,
        timestamp: 1,
      },
      'req-1',
    )
    expect(error.code).toBe('AI_UNAVAILABLE')
    expect(error.messageKey).toBe('ai.error.unavailable')
    expect(error.message).toBe('AI 服务未配置或暂不可用')
    expect(error.status).toBe(503)
    expect(error.requestId).toBe('req-1')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/web exec vitest run test/features/ai/support-chat.test.ts`  
Expected: FAIL，`buildSupportChatRequestPayload` 不存在。

- [ ] **Step 3: 实现游客传输层与 i18n**

在 `ai-chat.ts` 按 Interfaces 新增三个导出；`useSupportChat` 注意用 `optionsRef` 保存最新 `onError`，避免 `useChat` 闭包捕获旧回调。同步在 `zh-CN.json`、`en-US.json` 添加 Global Constraints 列出的 Key（文案示例：`support.title` = 智能客服 / Support；`support.welcome` = 你好！我是 TaskFlow 智能客服，请问有什么可以帮你？ / Hi! I'm TaskFlow Support. How can I help you?；`support.footer` = 回答基于站点知识库生成，仅供参考；登录后可使用 AI 助手查询个人任务 / Answers are generated from the site knowledge base for reference only...）。

- [ ] **Step 4: 运行测试验证通过**

Run: `pnpm --filter @repo/web exec vitest run test/features/ai/ai-chat.test.ts test/features/ai/support-chat.test.ts`  
Expected: PASS。

- [ ] **Step 5: 格式化、类型检查并等待确认后提交**

Run: `pnpm exec biome check --write . && pnpm typecheck`  
Expected: 无错误。等待确认后提交：

```bash
git add apps/web/src/features/ai/ai-chat.ts apps/web/src/i18n/locales/zh-CN.json apps/web/src/i18n/locales/en-US.json apps/web/test/features/ai/support-chat.test.ts
git commit -m "feat(web): 新增游客客服传输层与请求体裁剪"
```

---

### Task 2: `/support` 页面与游客入口

**Files:**

- Create: `apps/web/src/features/ai/components/support-chat.tsx`
- Create: `apps/web/src/routes/support.tsx`
- Modify: `apps/web/src/components/layout/app-header.tsx`
- Modify: `apps/web/src/routes/index.tsx:28-45`
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`apps/web/src/i18n/locales/en-US.json`（若 Task 1 有遗漏 Key 在此补齐）

**Interfaces:**

- Consumes：`useSupportChat`、`ChatPanel`、`useSession`、`AppShell`、`Link`、`buttonVariants`、`ApiError`、`toastError`、`isAiUnavailableError`。
- Produces：

```tsx
// apps/web/src/features/ai/components/support-chat.tsx
export function SupportChat(): ReactNode
// 内部：useSession() 判断已登录；居中单栏卡片 max-w-3xl mx-auto；
// 外层高度 h-[calc(100dvh-9.5rem)] min-h-[560px]（含页面上下 padding 与标题区）
```

- 组件固定行为：
  - 卡片顶部标题区：`Sparkles` 图标 + `support.title` + `support.description`。
  - `ChatPanel` 属性：`showToolParts={false}`、`messages`、`isGenerating={status === 'submitted' || status === 'streaming'}`、`emptyContent` 为欢迎气泡（`Bot` 图标 + `support.welcome` + 4 个常见问题按钮：`support.examples.whatCanDo` / `howToCreateProject` / `howToAssignTask` / `loginMethods`，点击直接发送对应文本，发送前同步 `lastSentRef` 并清空 `errorText`）、`draft`/`onDraftChange`、`placeholder={t('support.input.placeholder')}`、`hint={t('support.input.hint')}`、`errorText`、`onSend`/`onStop`。
  - `handleSend`：文本 `trim()` 为空则返回；`lastSentRef.current = text`；`setDraft('')`；`setErrorText(null)`；`sendMessage(text)`。
  - `useSupportChat({ onError })`：`onError` 时 `toastError(error)`；`errorText` 设为 `error instanceof ApiError ? error.message : t('support.error')`；并用函数式更新恢复草稿 `setDraft((current) => (current === '' ? lastSentRef.current : current))`；`isAiUnavailableError(error)` 时 toast 展示后端 `message` 即可（不额外要求常驻提示条，与规格 7.3 一致）。
  - 底部提示：卡片外下方小字 `support.footer`；若 `session.data` 存在，追加链接 `<Link to="/ai">{t('support.goToAssistant')}</Link>`。

- [ ] **Step 1: 实现 `SupportChat` 与 `/support` 路由**

按 Interfaces 实现 `support-chat.tsx`；创建 `apps/web/src/routes/support.tsx`：

```tsx
export const Route = createFileRoute('/support')({ component: SupportPage })
// SupportPage 渲染 <AppShell><div className="mx-auto w-full max-w-3xl space-y-3"><SupportChat /></div></AppShell>
```

- [ ] **Step 2: 添加顶栏与首页游客入口**

1. `AppHeader`：左侧导航区按登录态渲染——已登录显示「AI 助手」（计划 05 已加），未登录显示 `<Link to="/support" className="text-sm text-muted-foreground hover:text-foreground">{t('nav.support')}</Link>`。
2. `routes/index.tsx` 首页游客分支（`session.data` 为假）在登录/注册旁增加次按钮：`<Link to="/support" className={buttonVariants({ variant: 'outline', size: 'lg' })}>{t('welcome.cta.support')}</Link>`，保持按钮顺序为 注册（主按钮）、登录（次按钮）、智能客服（次按钮）。

- [ ] **Step 3: 构建与手工验证**

Run: `pnpm --filter @repo/web typecheck && pnpm --filter @repo/web build`  
Expected: 构建成功。手工验证清单：

1. 未登录状态下顶栏显示「智能客服」，点击进入 `/support`；首页欢迎区显示注册/登录/智能客服三个按钮。
2. 游客进入 `/support` 看到居中单栏卡片、欢迎气泡与 4 个常见问题按钮；点击示例问题直接发送并流式返回答案，连续多轮追问上下文携带正确（Network 请求体仅包含 `{ message, history, timezone }`，`history` ≤ 10 条）。
3. 刷新页面后对话清空；无会话侧栏、无工具状态条、无「新建对话」按钮。
4. 已登录用户访问 `/support` 底部显示「前往 AI 助手」链接，顶栏导航显示「AI 助手」而非「智能客服」。
5. 未配置 API Key 或触发限流时显示后端错误 toast 且输入草稿保留。

- [ ] **Step 4: 格式化并等待确认后提交**

Run: `pnpm exec biome check --write .`  
Expected: 无错误。等待确认后提交：

```bash
git add apps/web/src/features/ai/components/support-chat.tsx apps/web/src/routes/support.tsx apps/web/src/components/layout/app-header.tsx apps/web/src/routes/index.tsx apps/web/src/i18n/locales/zh-CN.json apps/web/src/i18n/locales/en-US.json apps/web/src/routeTree.gen.ts
git commit -m "feat(web): 新增游客智能客服页面与入口"
```

> 若 `routeTree.gen.ts` 在提交前已由构建自动更新则一并提交；未变化时不加入提交。
