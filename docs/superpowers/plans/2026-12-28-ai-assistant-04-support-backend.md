# AI 助手 04：后端游客智能客服 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 提供公开的游客流式客服接口 `POST /api/ai/support/chat`，按 IP 限流，仅注入知识库上下文、不注册任何用户数据工具、不落库消息。

**Architecture:** 复用计划 02 的 `AiService` 流式编排与 `pipeUiMessageStream`/`createRequestAbortController`，在 `AiService` 增加 `startSupportChat`（系统提示词使用 `buildSupportSystemPrompt`，上下文为请求携带的最近 10 条历史 + 知识库检索结果，无 tools）；新增 `SupportController` 在 `AiModule` 注册，方法级 `RateLimitGuard` 按 IP 限流。

**Tech Stack:** NestJS、Vercel AI SDK `streamText`、`@repo/shared` Zod 契约、Vitest。

**Spec:** `/Users/wangty/Workspace/taskflow/AI_ASSISTANT_SPEC.md`（4.2 游客接口、4.3 流式协议、5.3 检索注入、7.3 游客客服）

## Global Constraints

- 游客接口完全公开（不挂 `AuthGuard`），不触发任何用户数据工具，只读知识库；不写数据库、不创建会话。
- 请求体契约固定 `aiSupportChatRequestSchema`（`message`、`history` 最多 10 条且角色仅 `user`/`assistant`、可选 `timezone`），服务端对非法角色/超长历史返回 `VALIDATION_ERROR`。
- 流式响应头与错误处理复用 `pipeUiMessageStream`：`Content-Type: text/event-stream; charset=utf-8`、`Cache-Control: no-store, no-transform`、`X-Accel-Buffering: no`；流开始前错误（如 503 `AI_UNAVAILABLE`）仍走标准 `ApiResponse` JSON。
- 限流固定 `{ name: 'ai-support-chat', limit: 10, windowMs: 60_000 }`（按 IP，沿用现有 `RateLimitGuard` 与 `trustProxy` 解析的真实客户端 IP）。
- 每个任务完成时：运行对应测试 + `pnpm exec biome check --write .` + `pnpm typecheck`，展示改动等待用户确认后再提交（一个任务一个 commit）。

## Review Focus

- **游客越权访问私有数据**：调用 `streamText` 的选项不得包含 `tools`，不得调用 `ProjectService`/`TaskService` 或任何会话/消息仓储写方法——Task 1 单测覆盖。
- **历史长度与角色校验**：第 11 条历史或 `role: 'system'` 必须被 Zod 拒绝（`VALIDATION_ERROR`），服务端再截断最近 10 条兜底——Task 1 单测 + 共享 Schema 测试覆盖。
- **AI 未配置时的错误形态**：未配置 `GOOGLE_GENERATIVE_AI_API_KEY` 时返回 `503 AI_UNAVAILABLE` 的标准 JSON 错误，且不写出 SSE 响应头、不调用知识检索——Task 1/Task 2 单测覆盖。
- **按 IP 限流与公开访问**：客服接口不能挂 `AuthGuard`，但必须挂 `RateLimitGuard` 且元数据固定 10 次/分钟，超限返回 `429 TOO_MANY_REQUESTS` 与 `Retry-After`——Task 2 单测覆盖。
- **客户端断开中止**：客户端停止生成后通过 `AbortSignal` 取消模型调用且控制器静默结束响应——Task 2 单测断言信号被传入 `startSupportChat`。

---

## 文件结构总览

**`apps/server`**

- 修改 `src/modules/ai/ai.service.ts`：新增 `startSupportChat`。
- 创建 `src/modules/ai/support.controller.ts`：`POST /api/ai/support/chat`。
- 修改 `src/modules/ai/ai.module.ts`：注册 `SupportController` 与 `RateLimitGuard`。
- 修改测试：`test/modules/ai/ai.service.test.ts`（追加客服用例）。
- 新增测试：`test/modules/ai/support.controller.test.ts`。

---

### Task 1: AiService 游客客服流式编排

**Files:**

- Modify: `apps/server/src/modules/ai/ai.service.ts`
- Test: `apps/server/test/modules/ai/ai.service.test.ts`

**Interfaces:**

- Consumes：`AiModelService.requireChatModel`、`KnowledgeService.retrieveContext`、`buildSupportSystemPrompt`、`pipeUiMessageStream` 无关的 SDK `streamText`、`AI_SUPPORT_HISTORY_MAX_ITEMS`、`AiSupportChatRequest`。
- Produces：

```ts
// apps/server/src/modules/ai/ai.service.ts
async startSupportChat(
  input: AiSupportChatRequest,
  options?: StartChatOptions,
): Promise<StartChatResult>
```

- 固定流程：
  1. `this.model.requireChatModel()`（未配置抛 503，不调用检索/模型）。
  2. `const history = input.history.slice(-AI_SUPPORT_HISTORY_MAX_ITEMS)`。
  3. `const retrieval = await this.knowledge.retrieveContext({ message: input.message, history })`。
  4. `const system = buildSupportSystemPrompt({ timezone: input.timezone, knowledge: retrieval.chunks, hasKnowledgeBase: retrieval.hasKnowledgeBase })`。
  5. `const messages = [...history.map(({ role, content }) => ({ role, content })), { role: 'user' as const, content: input.message }]`。
  6. `streamText({ model, system, messages, abortSignal: options?.signal, onFinish, onError })`：**不传 `tools`**；`onFinish` 仅记录 `logger.log({ usage }, '游客客服对话完成')`，`onError` 记录错误日志；**不调用任何 `AiRepository` 写方法**。
  7. 返回 `{ response: result.toUIMessageStreamResponse() }`（不带会话 ID 头）。

- [ ] **Step 1: 编写失败的游客客服编排单测**

在 `apps/server/test/modules/ai/ai.service.test.ts` 追加（复用该文件已有的 `vi.mock('ai', ...)` 与 `createService()`，确保 `knowledgeMock.retrieveContext` 在 `createService` 中作为可断言桩，并补充 `repositoryMock.createMessage`/`createConversation`/`touchConversation`）：

```ts
it('startSupportChat 只注入知识库上下文与最近历史，不注册工具也不写库', async () => {
  knowledgeMock.retrieveContext.mockResolvedValue({
    chunks: [{ title: '产品手册', content: '如何创建项目', score: 0.9 }],
    hasKnowledgeBase: true,
  })
  mockStream('客服回答')
  const history = [
    { role: 'user' as const, content: 'TaskFlow 能做什么？' },
    { role: 'assistant' as const, content: '它是一款任务管理工具。' },
  ]
  const service = createService()
  const result = await service.startSupportChat({
    message: '如何创建项目？',
    history,
    timezone: 'Asia/Shanghai',
  })

  expect(knowledgeMock.retrieveContext).toHaveBeenCalledWith({
    message: '如何创建项目？',
    history,
  })
  const options = streamTextMock.mock.calls[0]?.[0]
  expect(options.tools).toBeUndefined()
  expect(options.system).toContain('仅依据站点知识库回答')
  expect(options.system).toContain('产品手册')
  expect(options.messages).toEqual([
    { role: 'user', content: 'TaskFlow 能做什么？' },
    { role: 'assistant', content: '它是一款任务管理工具。' },
    { role: 'user', content: '如何创建项目？' },
  ])
  expect(repositoryMock.createConversation).not.toHaveBeenCalled()
  expect(repositoryMock.createMessage).not.toHaveBeenCalled()
  expect(result.response.headers.get('X-Conversation-Id')).toBeNull()
})

it('startSupportChat 在 AI 未配置时抛 503 且不检索知识库', async () => {
  modelMock.requireChatModel.mockImplementationOnce(() => {
    throw new BusinessException(ErrorCode.AiUnavailable, MessageKey.AiUnavailable)
  })
  await expect(
    createService().startSupportChat({ message: '你好', history: [] }),
  ).rejects.toMatchObject({ code: 'AI_UNAVAILABLE' })
  expect(knowledgeMock.retrieveContext).not.toHaveBeenCalled()
  expect(streamTextMock).not.toHaveBeenCalled()
})

it('startSupportChat 将 AbortSignal 传给 streamText', async () => {
  knowledgeMock.retrieveContext.mockResolvedValue({ chunks: [], hasKnowledgeBase: false })
  mockStream('ok')
  const controller = new AbortController()
  await createService().startSupportChat(
    { message: 'hi', history: [] },
    { signal: controller.signal },
  )
  expect(streamTextMock.mock.calls[0]?.[0].abortSignal).toBe(controller.signal)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/ai/ai.service.test.ts`  
Expected: FAIL，`startSupportChat is not a function`。

- [ ] **Step 3: 在 AiService 实现 `startSupportChat`**

按 Interfaces 第 1–7 步实现；导入 `buildSupportSystemPrompt` 与 `AI_SUPPORT_HISTORY_MAX_ITEMS`；记录日志时使用对象优先写法 `this.logger.log({ usage }, '游客客服对话完成')`。

- [ ] **Step 4: 运行测试验证通过**

Run: `pnpm --filter @repo/server exec vitest run test/modules/ai/ai.service.test.ts`  
Expected: PASS。

- [ ] **Step 5: 格式化、类型检查并等待确认后提交**

Run: `pnpm exec biome check --write . && pnpm typecheck`  
Expected: 无错误。等待确认后提交：

```bash
git add apps/server/src/modules/ai/ai.service.ts apps/server/test/modules/ai/ai.service.test.ts
git commit -m "feat(ai): 新增游客客服流式对话编排"
```

---

### Task 2: 公开客服流式接口与按 IP 限流

**Files:**

- Create: `apps/server/src/modules/ai/support.controller.ts`
- Modify: `apps/server/src/modules/ai/ai.module.ts`
- Test: `apps/server/test/modules/ai/support.controller.test.ts`

**Interfaces:**

- Consumes：`AiService.startSupportChat`、`aiSupportChatRequestSchema`/`AiSupportChatRequest`、`ZodBody`、`RateLimitGuard`、`RateLimit`、`createRequestAbortController`、`pipeUiMessageStream`。
- Produces：

```ts
// apps/server/src/modules/ai/support.controller.ts
@Controller('ai/support')
export class SupportController {
  constructor(ai: AiService)
  @Post('chat')
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'ai-support-chat', limit: 10, windowMs: 60_000 })
  async chat(
    @ZodBody(aiSupportChatRequestSchema) body: AiSupportChatRequest,
    @Res() response: NodeResponse,
  ): Promise<void>
}
```

- `chat` 实现：`const abort = createRequestAbortController(response)`；`const { response: streamResponse } = await this.ai.startSupportChat(body, { signal: abort.signal })`；`await pipeUiMessageStream(streamResponse, response)`。
- `AiModule`：`controllers` 增加 `SupportController`，`providers` 增加 `RateLimitGuard`（与 `KnowledgeModule` 中已注册的 `RateLimitGuard` 互不影响）。

- [ ] **Step 1: 编写失败的客服控制器单测**

创建 `apps/server/test/modules/ai/support.controller.test.ts`：

```ts
import { GUARDS_METADATA } from '@nestjs/common/constants'
import type { NodeResponse } from '@nestjs/platform-node'
import { describe, expect, it, vi } from 'vitest'
import { RATE_LIMIT_METADATA_KEY } from '../../../src/common/decorators/rate-limit.decorator.js'
import { RateLimitGuard } from '../../../src/common/guards/rate-limit.guard.js'
import type { AiService } from '../../../src/modules/ai/ai.service.js'
import { SupportController } from '../../../src/modules/ai/support.controller.js'

function createNodeResponse() {
  return {
    statusCode: 0,
    writableEnded: false,
    setHeader: vi.fn(),
    flushHeaders: vi.fn(),
    write: vi.fn(),
    end: vi.fn(),
    once: vi.fn(),
    on: vi.fn(),
    emit: vi.fn(),
    off: vi.fn(),
    removeListener: vi.fn(),
    writable: true,
  } as unknown as NodeResponse
}

describe('SupportController', () => {
  it('公开接口不挂 AuthGuard，仅方法级 RateLimitGuard 限流 10 次/分钟', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, SupportController)).toBeUndefined()
    expect(Reflect.getMetadata(GUARDS_METADATA, SupportController.prototype.chat)).toEqual([
      RateLimitGuard,
    ])
    expect(Reflect.getMetadata(RATE_LIMIT_METADATA_KEY, SupportController.prototype.chat)).toEqual({
      name: 'ai-support-chat',
      limit: 10,
      windowMs: 60_000,
    })
  })

  it('将请求体与取消信号传给 startSupportChat 并透传 SSE 响应', async () => {
    const streamResponse = new Response('data: ok\n\n', {
      headers: { 'content-type': 'text/event-stream; charset=utf-8' },
    })
    const service = { startSupportChat: vi.fn().mockResolvedValue({ response: streamResponse }) }
    const controller = new SupportController(service as unknown as AiService)
    const response = createNodeResponse()
    const body = {
      message: '如何创建项目？',
      history: [{ role: 'user' as const, content: 'TaskFlow 能做什么？' }],
    }
    await controller.chat(body, response)
    expect(service.startSupportChat).toHaveBeenCalledWith(body, { signal: expect.any(AbortSignal) })
    expect(response.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store, no-transform')
    expect(response.setHeader).toHaveBeenCalledWith('X-Accel-Buffering', 'no')
  })

  it('流开始前校验失败（AI 未配置）时异常向上抛出且不写出响应头', async () => {
    const service = {
      startSupportChat: vi.fn().mockRejectedValue(new Error('AI unavailable')),
    }
    const controller = new SupportController(service as unknown as AiService)
    const response = createNodeResponse()
    await expect(controller.chat({ message: 'hi', history: [] }, response)).rejects.toThrow(
      'AI unavailable',
    )
    expect(response.setHeader).not.toHaveBeenCalled()
    expect(response.flushHeaders).not.toHaveBeenCalled()
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/modules/ai/support.controller.test.ts`  
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 SupportController 并注册到 AiModule**

按 Interfaces 创建 `support.controller.ts` 并在 `ai.module.ts` 注册控制器与 `RateLimitGuard`；确认没有在类上添加 `@UseGuards(AuthGuard)`。

- [ ] **Step 4: 运行测试验证通过**

Run: `pnpm --filter @repo/server exec vitest run test/modules/ai/support.controller.test.ts test/common/guards/rate-limit.guard.test.ts`  
Expected: PASS。

- [ ] **Step 5: 全量校验后等待确认提交**

Run: `pnpm exec biome check --write . && pnpm typecheck && pnpm --filter @repo/server test`  
Expected: 全部通过。等待确认后提交：

```bash
git add apps/server/src/modules/ai/support.controller.ts apps/server/src/modules/ai/ai.module.ts apps/server/test/modules/ai/support.controller.test.ts
git commit -m "feat(ai): 新增游客客服公开流式接口与限流"
```
