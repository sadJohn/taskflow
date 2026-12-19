# P8 前端应用（MVP 最小闭环） Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 完成 `PROJECT_SPEC.md` 中 P8.1–P8.4：为已稳定的后端 API 建立可用的最小前端闭环（注册 / 登录 / 退出、任务列表 / 筛选 / 搜索 / 排序 / 分页、创建 / 编辑 / 详情 / 删除、状态切换、加载 / 空 / 错误态与响应式布局），使 MVP 可端到端验收；P8.5 协作界面不在本计划范围（随 P3 实现）。

**Architecture:** `apps/web` 使用 Vite + React + TanStack Router（文件式路由，`routeTree.gen.ts` 自动生成）+ TanStack Query + ky + react-hook-form + zod + shadcn 风格基础组件 + Tailwind CSS v4 + i18next + sonner。请求统一走现有 `@/lib/api-client`（业务接口用 `request<T>` 解包 `ApiResponse`，Better Auth 原始端点用 `api` 直接调用）；登录态由 `useSession`（`GET /api/me`，401 视为未登录）+ 路由 `beforeLoad` 守卫控制；任务契约与状态流转规则复用 `@repo/shared`，权限与合法性始终由后端权威校验，前端只做体验层约束。按 `features/auth`、`features/tasks` 聚合 API / hooks / 表单逻辑 / 组件，路由文件只负责装配。

**Tech Stack:** Vite、React 19、TypeScript `strict`、TanStack Router + TanStack Query、ky、react-hook-form + `@hookform/resolvers/zod`、zod 4、Tailwind CSS v4 + `@tailwindcss/vite`、shadcn 风格组件（`class-variance-authority` + `clsx` + `tailwind-merge` + `@radix-ui/react-dialog`）、lucide-react、sonner、i18next + react-i18next、Vitest + jsdom（单测纯逻辑与关键技术契约，不引入组件测试库与 E2E 框架，P7.4 E2E 留待后续）、Biome、pnpm Workspace。

**Spec:** `/Users/wangty/Workspace/taskflow/PROJECT_SPEC.md`（第 1.2、2.6、3、4、14、15、19、23、24 节）；工程规范见 `/Users/wangty/Workspace/taskflow/AGENTS.md`。

## Global Constraints

- 使用 `pnpm`，禁止 `npm` / `yarn`；**按需安装当时最新版本**，禁止一次性全量安装白名单依赖；禁止安装重叠替代品（已有 `lucide-react` 不装其他图标库，已有 `sonner` 不装其他 toast，已有 `ky` 不装 axios，已有 `es-toolkit` 不装 lodash；本计划不需要 zustand / motion / recharts / dnd-kit / tiptap / AI SDK）。
- TypeScript `strict: true`、`noUncheckedIndexedAccess: true`、`verbatimModuleSyntax: true`，禁止 `any`；类型导入必须用 `import type`；`apps/web` 内使用 `@/` 别名指向 `src`，跨包仅通过 `@repo/shared`（禁止引用 `@repo/db`）。
- 每个任务完成后先运行 `pnpm exec biome check --write <files>` 与 `pnpm lint`；通过后按任务一个 Conventional Commits 提交，但**不自行执行 `git commit`**，等待用户审核后由用户确认提交时机。
- 界面文案禁止硬编码：所有用户可见文案走 i18next（`zh-CN` 为类型基准，新增 Key 必须同步补齐 `en-US`，插值使用 `{{name}}`）；后端错误优先展示后端按 `Accept-Language` 翻译好的 `ApiResponse.message`，找不到时回退本地 Key。
- API 请求只能经 `@/lib/api-client` 发出：业务接口返回统一 `ApiResponse<T>`，使用 `request<T>` 自动解包；Better Auth 端点（`/api/auth/*`）返回非包装 JSON，使用 `api.post/get` 直接调用并自行处理错误（登录/注册/退出均依赖 Cookie，必须保留 `credentials: 'include'` 与 `Accept-Language` 头）。
- 前端类型与校验契约来自 `@repo/shared`（`TaskDto`、`TaskStatus`、`TaskPriority`、`CreateTaskInput`、`UpdateTaskInput`、`TaskListQuery`、`Paginated`、`createTaskSchema`、`updateTaskSchema`、`taskListQuerySchema`、`canTransitionTaskStatus`、`TASK_STATUSES`、`TASK_PRIORITIES`、`TASK_TITLE_MAX_LENGTH`、`TASK_DESCRIPTION_MAX_LENGTH`）；不得在前端另写一套与后端冲突的任务字段校验规则。
- 后端是权限与业务规则的权威边界：任务归属、404、状态流转 409 都由后端保证；前端不得发送 `userId` / `id` 企图改变归属，状态切换仅使用 `canTransitionTaskStatus` 过滤可选项目（同时处理后端 409 响应）。
- 所有时间入参接受带偏移 ISO 8601，响应为 UTC 字符串；表单 `datetime-local` 值需转换为 ISO（`new Date(value).toISOString()`）后提交，空值提交 `null`；展示时间统一用 `Intl.DateTimeFormat` 按当前语言格式化。
- 表单统一使用 `react-hook-form` + `zodResolver`，提交按钮在请求 pending 期间必须 `disabled` 防重复提交；数据获取只用 TanStack Query，禁止在 `useEffect` 中手写请求；请求成功/失败反馈统一用 `sonner` toast。
- 组件使用函数组件 + React 19（`ref` 作为普通 prop 透传到原生元素，保证 `react-hook-form` 的 `register` 可拿到真实 DOM）；组件与页面不直接拼装 `fetch`。
- 注释只写复杂规则、边界条件或非显而易见的 "Why"；不引入与当前功能无关的抽象。
- 不修改后端代码；若联调发现后端 bug，记录并反馈，不扩大本次任务范围。

## Review Focus

- 登录后的 `redirect` 查询参数被篡改为外站地址（`https://evil.com`、`//evil.com`、`javascript:...`）时，只能回到站内 `/tasks` 路径，禁止开放重定向（Task 2 `getSafeRedirect` 单测）。
- Better Auth 登录/注册失败返回的是非 `ApiResponse` 的 `{ message, code }`（如 401 `INVALID_EMAIL_OR_PASSWORD`），前端必须解析为 `ApiError` 并展示本地化文案，不能出现空白或 `undefined`（Task 2 `auth-api` / `auth-errors` 单测）。
- 状态流转 409（如 `completed → todo`、`in_progress → todo`）在界面上不得提供非法选项；若因并发仍收到 409，必须 toast 展示后端翻译后的 `message` 且详情状态保持不变（Task 4 `getAllowedStatusOptions` 单测、Task 4 `updateTask` 错误解析单测、Task 6 冒烟）。
- `dueAt` 的 `datetime-local` → ISO → `datetime-local` 往返不能出现时区偏移错误；清空输入必须提交 `null` 以清空后端字段而非空字符串（Task 4 `task-form` 单测）。
- 跨端口开发（`5173 → 3000`）下所有请求必须携带 Cookie（`credentials: 'include'`）与 `Accept-Language`，否则刷新后登录态丢失或错误文案不是当前语言（Task 2 `auth-api` 单测断言请求头与 credentials）。

---

## File Structure（apps/web）

```text
apps/web/
├── .env.example                         # VITE_API_BASE_URL 示例
├── index.html                           # Vite 入口 HTML
├── vite.config.ts                       # React + TanStack Router 插件 + Tailwind v4 + @ 别名
├── vitest.config.ts                     # jsdom + @ 与 @repo/shared 源码别名
├── tsconfig.json                        # 继承根配置，DOM lib、react-jsx、@/* 别名
├── src/
│   ├── main.tsx                         # 初始化 i18n、QueryClientProvider、RouterProvider、Toaster
│   ├── router.tsx                       # createRouter + RouterContext + Register 类型声明
│   ├── router-context.ts                # { queryClient: QueryClient } 类型（避免循环依赖）
│   ├── routeTree.gen.ts                 # TanStack Router 自动生成，禁止手改
│   ├── routes/
│   │   ├── __root.tsx                   # 根路由 + Outlet + 404 组件
│   │   ├── login.tsx                    # /login
│   │   ├── register.tsx                 # /register
│   │   ├── _auth.tsx                    # 受保护布局：beforeLoad 会话守卫 + AppShell
│   │   ├── _auth.index.tsx              # / 重定向 /tasks
│   │   ├── _auth.tasks.index.tsx        # /tasks 列表页
│   │   └── _auth.tasks.$taskId.tsx      # /tasks/:taskId 详情页
│   ├── components/
│   │   ├── layout/app-header.tsx        # 顶部导航 / 语言切换图标 / 用户邮箱 / 退出登录
│   │   ├── layout/app-shell.tsx         # 页面容器与主内容区
│   │   └── ui/                          # shadcn 风格基础组件：button/input/textarea/label/select/card/badge/dialog/skeleton
│   ├── features/
│   │   ├── auth/
│   │   │   ├── auth-api.ts              # fetchSession / signIn / signUp / signOut
│   │   │   ├── auth-errors.ts           # resolveAuthErrorMessageKey
│   │   │   ├── auth-forms.ts            # 登录/注册表单 schema + getSafeRedirect
│   │   │   └── auth-hooks.ts            # sessionQueryKey / sessionQueryOptions / useSession / useSignIn / useSignUp / useSignOut
│   │   └── tasks/
│   │       ├── task-api.ts              # 列表/详情/创建/更新/删除请求与查询参数构造
│   │       ├── task-query.ts            # DEFAULT_TASK_LIST_QUERY / parseTaskListSearch
│   │       ├── task-format.ts           # formatDateTime / formatDueDate
│   │       ├── task-form.ts             # 表单 schema、DTO ↔ 表单值转换、允许的状态选项
│   │       ├── task-hooks.ts            # taskKeys 与各查询/变更 hooks
│   │       └── components/
│   │           ├── task-status-badge.tsx
│   │           ├── task-priority-badge.tsx
│   │           ├── task-filters.tsx
│   │           ├── task-card.tsx
│   │           ├── task-pagination.tsx
│   │           ├── task-form-dialog.tsx
│   │           ├── task-status-select.tsx
│   │           └── task-delete-dialog.tsx
│   ├── hooks/use-language.ts            # 已有
│   ├── i18n/                            # 已有，按任务补充语言包 Key
│   ├── lib/
│   │   ├── api-client.ts                # 已有，改为读取 env.apiBaseUrl
│   │   ├── api-error.ts                 # 已有，补 isApiErrorStatus
│   │   ├── env.ts                       # resolveApiBaseUrl + env
│   │   ├── query-client.ts              # shouldRetryQuery / createQueryClient / queryClient
│   │   └── utils.ts                     # cn + getErrorMessage
│   └── styles/index.css                 # Tailwind v4 入口 + 主题变量
└── test/
    ├── lib/                             # env / query-client / utils / api-error 单测
    ├── i18n/locales.test.ts             # 中英文 Key 一致性
    └── features/{auth,tasks}/           # 表单、错误映射、API 请求单测
```

---

### Task 1: P8.1 前端工程基础、环境校验与路由骨架

**Files:**

- Modify: `apps/web/package.json`
- Create: `apps/web/.env.example`
- Create: `apps/web/index.html`
- Create: `apps/web/vite.config.ts`
- Create: `apps/web/vitest.config.ts`
- Create: `apps/web/tsconfig.json`
- Create: `apps/web/src/styles/index.css`
- Create: `apps/web/src/lib/env.ts`
- Create: `apps/web/src/lib/utils.ts`（`cn` + `getErrorMessage`）
- Create: `apps/web/src/lib/query-client.ts`
- Modify: `apps/web/src/lib/api-client.ts:15-35`（baseUrl 改用 `env.apiBaseUrl`）
- Create: `apps/web/src/components/ui/{button,input,textarea,label,select,card,badge,dialog,skeleton}.tsx`
- Create: `apps/web/src/components/layout/app-header.tsx`
- Create: `apps/web/src/components/layout/app-shell.tsx`
- Create: `apps/web/src/router-context.ts`
- Create: `apps/web/src/router.tsx`
- Create: `apps/web/src/main.tsx`
- Create: `apps/web/src/routes/__root.tsx`
- Create: `apps/web/src/routes/index.tsx`（临时占位，Task 2 删除）
- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`apps/web/src/i18n/locales/en-US.json`
- Create: `apps/web/test/lib/env.test.ts`
- Create: `apps/web/test/lib/query-client.test.ts`
- Create: `apps/web/test/lib/utils.test.ts`
- Create: `apps/web/test/i18n/locales.test.ts`

**Interfaces:**

- Consumes: `@/i18n`（`getCurrentLanguage`、`translateKey`）、`@/hooks/use-language`、`@/lib/api-client`、`@/lib/api-error`
- Produces:
  - `resolveApiBaseUrl(raw: string | undefined): string`；`env: { apiBaseUrl: string }`
  - `shouldRetryQuery(failureCount: number, error: unknown): boolean`；`createQueryClient(): QueryClient`；`queryClient: QueryClient`
  - `getErrorMessage(error: unknown): string`；`cn(...inputs: ClassValue[]): string`
  - UI 组件：`Button`（variants `default | secondary | outline | ghost | destructive`，sizes `default | sm | lg | icon`）、`Input`、`Textarea`、`Label`、`Select`（原生 select 封装）、`Card`/`CardHeader`/`CardTitle`/`CardDescription`/`CardContent`/`CardFooter`、`Badge`（variants `default | secondary | outline | destructive`）、`Dialog` 系列（基于 `@radix-ui/react-dialog`）、`Skeleton`
  - `AppHeader()`（品牌 + 语言切换图标按钮；Task 2 补导航 / 用户 / 退出）、`AppShell({ children }: { children: ReactNode })`（布局容器 + `AppHeader` + `<main>`）
  - `RouterContext { queryClient: QueryClient }`、`router`、`routeTree.gen.ts`

- [ ] **Step 1: 安装按需依赖并写入工程配置**

1. 在 `apps/web/package.json` 的 `scripts` 增加：

   ```json
   "dev": "vite",
   "build": "vite build",
   "preview": "vite preview",
   "typecheck": "tsc -p tsconfig.json --noEmit",
   "test": "vitest run",
   "lint": "biome check src test"
   ```

   在 `dependencies` 手动添加 `"@repo/shared": "workspace:^"`。
2. 执行安装（理由：路由/数据请求/表单/Tailwind/shadcn 基础组件/测试环境，均为 P8.1–P8.4 必需）：

   ```bash
   pnpm --filter @repo/web add react-dom @tanstack/react-router @tanstack/react-query react-hook-form @hookform/resolvers zod lucide-react sonner class-variance-authority clsx tailwind-merge @radix-ui/react-dialog
   pnpm --filter @repo/web add -D vite @vitejs/plugin-react @tanstack/router-plugin tailwindcss @tailwindcss/vite jsdom @types/react-dom
   pnpm install
   ```
3. 创建配置文件：

`apps/web/.env.example`：

```dotenv
VITE_API_BASE_URL=http://localhost:3000
```

`apps/web/tsconfig.json`：

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "jsx": "react-jsx",
    "types": ["vite/client", "node"],
    "noEmit": true,
    "declaration": false,
    "declarationMap": false,
    "sourceMap": false,
    "paths": { "@/*": ["./src/*"] }
  },
  "include": ["src", "test", "vite.config.ts", "vitest.config.ts"]
}
```

`apps/web/vite.config.ts`：

```ts
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // TanStack Router 插件必须早于 react 插件，构建时自动生成 src/routeTree.gen.ts
  plugins: [tanstackRouter({ target: 'react', autoCodeSplitting: true }), react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173 },
})
```

`apps/web/vitest.config.ts`：

```ts
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@repo/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
  },
})
```

`apps/web/index.html`：标准 Vite HTML（`<html lang="zh-CN">`、`<meta name="viewport" content="width=device-width, initial-scale=1.0" />`、`<title>TaskFlow</title>`、`<div id="root"></div>`、`<script type="module" src="/src/main.tsx"></script>`）。

4. `apps/web/src/styles/index.css` 使用 Tailwind v4 + shadcn 浅色主题变量（`@import "tailwindcss"`；`:root` 定义 `--radius` 与 `--background/--foreground/--card/--card-foreground/--primary/--primary-foreground/--secondary/--secondary-foreground/--muted/--muted-foreground/--accent/--accent-foreground/--destructive/--destructive-foreground/--border/--input/--ring`，取值参考 shadcn neutral `oklch` 默认主题；`@theme inline` 把上述变量映射到 `--color-*` 与 `--radius-sm/md/lg`；`@layer base` 中 `* { @apply border-border outline-ring/50; }`、`body { @apply bg-background text-foreground; }`）。不实现暗色模式。

5. 同步补齐 `zh-CN.json` / `en-US.json` 公共 Key（en-US 与 zh-CN 结构完全一致）：

| Key               | zh-CN       | en-US             |
| ----------------- | ----------- | ----------------- |
| `app.name`        | `TaskFlow`  | `TaskFlow`        |
| `language.label`  | `语言`      | `Language`        |
| `language.switch` | `切换语言`  | `Switch language` |
| `language.zh-CN`  | `简体中文`  | `简体中文`        |
| `language.en-US`  | `English`   | `English`         |
| `common.loading`  | `加载中...` | `Loading...`      |
| `common.retry`    | `重试`      | `Retry`           |
| `common.cancel`   | `取消`      | `Cancel`          |
| `common.close`    | `关闭`      | `Close`           |
| `common.save`     | `保存`      | `Save`            |
| `nav.tasks`       | `任务`      | `Tasks`           |

- [ ] **Step 2: 写失败测试**

`apps/web/test/lib/env.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { resolveApiBaseUrl } from '@/lib/env'

describe('resolveApiBaseUrl', () => {
  it('缺省时回退到 http://localhost:3000 并去除末尾斜杠', () => {
    expect(resolveApiBaseUrl(undefined)).toBe('http://localhost:3000')
    expect(resolveApiBaseUrl('http://localhost:4000/')).toBe('http://localhost:4000')
  })

  it('拒绝非法 URL', () => {
    expect(() => resolveApiBaseUrl('not-a-url')).toThrow()
  })
})
```

`apps/web/test/lib/query-client.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { ApiError } from '@/lib/api-error'
import { shouldRetryQuery } from '@/lib/query-client'

describe('shouldRetryQuery', () => {
  it('4xx 业务错误不重试，5xx 与网络错误最多重试一次', () => {
    expect(
      shouldRetryQuery(0, new ApiError({ code: 'NOT_FOUND', status: 404, message: 'x' })),
    ).toBe(false)
    expect(
      shouldRetryQuery(0, new ApiError({ code: 'INTERNAL_ERROR', status: 500, message: 'x' })),
    ).toBe(true)
    expect(shouldRetryQuery(0, new Error('network'))).toBe(true)
    expect(shouldRetryQuery(1, new Error('network'))).toBe(true)
    expect(shouldRetryQuery(2, new Error('network'))).toBe(false)
  })
})
```

`apps/web/test/lib/utils.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { translateKey } from '@/i18n'
import { ApiError } from '@/lib/api-error'
import { cn, getErrorMessage } from '@/lib/utils'

describe('cn', () => {
  it('合并 class 并以后传入的 Tailwind 冲突类为准', () => {
    expect(cn('p-2', false, 'p-4')).toBe('p-4')
  })
})

describe('getErrorMessage', () => {
  it('优先展示 ApiError 的后端 message，其次 Error.message，未知错误回退通用文案', () => {
    expect(
      getErrorMessage(new ApiError({ code: 'NOT_FOUND', status: 404, message: '任务不存在' })),
    ).toBe('任务不存在')
    expect(getErrorMessage(new Error('boom'))).toBe('boom')
    expect(getErrorMessage('unknown')).toBe(translateKey('common.internal_error'))
  })
})
```

`apps/web/test/i18n/locales.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import enUS from '@/i18n/locales/en-US.json'
import zhCN from '@/i18n/locales/zh-CN.json'

function flattenKeys(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix]
  return Object.entries(value).flatMap(([key, child]) =>
    flattenKeys(child, prefix ? `${prefix}.${key}` : key),
  )
}

describe('locales', () => {
  it('zh-CN 与 en-US 的 Key 完全一致', () => {
    expect(flattenKeys(enUS).sort()).toEqual(flattenKeys(zhCN).sort())
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `pnpm --filter @repo/web test`
Expected: FAIL，报找不到 `@/lib/env`、`@/lib/query-client`、`@/lib/utils`。

- [ ] **Step 4: 实现基础库与 UI 基础组件、布局、路由骨架**

1. `src/lib/env.ts`：`resolveApiBaseUrl` 用 `z.string().url().parse(raw ?? 'http://localhost:3000')` 校验并去掉末尾 `/`；导出 `env = { apiBaseUrl: resolveApiBaseUrl(import.meta.env.VITE_API_BASE_URL) }`，非法配置在模块加载时抛错阻断启动。
2. `src/lib/utils.ts`：`cn(...inputs: ClassValue[]) => twMerge(clsx(inputs))`；`getErrorMessage` 依次取 `ApiError.message`、`Error.message`，否则 `translateKey('common.internal_error')`。
3. `src/lib/query-client.ts`：`shouldRetryQuery` 对 `ApiError` 且 `400 <= status < 500` 返回 `false`，否则 `failureCount < 2`；`createQueryClient` 默认配置 `queries: { retry: shouldRetryQuery, staleTime: 30_000, refetchOnWindowFocus: false }, mutations: { retry: false }`；导出单例 `queryClient`。
4. 修改 `src/lib/api-client.ts`：`baseUrl: env.apiBaseUrl`（移除本地 `DEFAULT_BASE_URL` 常量），其余逻辑保持不变。
5. `components/ui/*` 按 `Interfaces` 中列出的导出与 variant 实现 shadcn 风格组件；所有组件用 `cn` 合并 `className`；`Input` / `Textarea` / `Select` / `Label` 将 `ComponentProps<'input' | 'textarea' | 'select' | 'label'>` 透传到原生元素（含 `ref`，保证 RHF 注册可用）；`Dialog` 基于 `@radix-ui/react-dialog` 提供 `Dialog/DialogTrigger/DialogPortal/DialogOverlay/DialogContent/DialogHeader/DialogFooter/DialogTitle/DialogDescription/DialogClose`，`DialogContent` 内置遮罩、居中卡片与右上角 `X` 关闭按钮（lucide-react）。
6. `components/layout/app-header.tsx`（Task 1 版本）：顶部 header 展示 `t('app.name')` 与语言切换图标按钮（`Languages` 图标，使用 `useLanguage` 在中英文间切换，`aria-label={t('language.switch')}`），`border-b bg-background`，移动端允许换行；`components/layout/app-shell.tsx`：整体 `min-h-screen bg-muted/30`，渲染 `AppHeader` 与 `<main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">` 包裹 children。
7. `src/router-context.ts`：`export interface RouterContext { queryClient: QueryClient }`。
8. `src/routes/__root.tsx`：`createRootRouteWithContext<RouterContext>()({ component: () => <Outlet />, notFoundComponent })`；`notFoundComponent` 展示 `t('common.not_found')` 与指向 `/` 的 `<Link>`。
9. `src/routes/index.tsx`（临时）：`createFileRoute('/')({ component: HomePlaceholder })`，用 `AppShell` + `Card` 展示 `t('app.name')`。
10. `src/router.tsx`：创建 `router = createRouter({ routeTree, context: { queryClient }, defaultPreload: 'intent', scrollRestoration: true })`，并声明 `declare module '@tanstack/react-router' { interface Register { router: typeof router } }`。
11. `src/main.tsx`：按 `File Structure` 装配 `StrictMode + QueryClientProvider + RouterProvider + Toaster`，导入 `@/i18n` 与 `@/styles/index.css`；找不到 `#root` 时抛错。

- [ ] **Step 5: 运行测试、生成路由树、构建与类型检查**

Run:
`pnpm --filter @repo/web test && pnpm --filter @repo/web build && pnpm --filter @repo/web typecheck`
Expected: 4 个测试文件 PASS；`vite build` 生成 `src/routeTree.gen.ts`（禁止手改，但需提交）；typecheck 0 error。

- [ ] **Step 6: 格式化与 lint**

Run: `pnpm exec biome check --write apps/web && pnpm lint`
Expected: 0 error。

- [ ] **Step 7: Commit（等待用户确认后再执行）**

```bash
git add apps/web/package.json apps/web/.env.example apps/web/index.html apps/web/vite.config.ts apps/web/vitest.config.ts apps/web/tsconfig.json apps/web/src apps/web/test pnpm-lock.yaml
git commit -m "feat: 搭建前端工程基础与路由骨架"
```

---

### Task 2: P8.2 身份认证页面、登录态与路由守卫

**Files:**

- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`apps/web/src/i18n/locales/en-US.json`
- Modify: `apps/web/src/lib/api-error.ts`（新增 `isApiErrorStatus`）
- Create: `apps/web/src/features/auth/auth-api.ts`
- Create: `apps/web/src/features/auth/auth-errors.ts`
- Create: `apps/web/src/features/auth/auth-forms.ts`
- Create: `apps/web/src/features/auth/auth-hooks.ts`
- Modify: `apps/web/src/components/layout/app-header.tsx`（补任务导航、用户邮箱、退出登录）
- Create: `apps/web/src/routes/login.tsx`
- Create: `apps/web/src/routes/register.tsx`
- Create: `apps/web/src/routes/_auth.tsx`
- Create: `apps/web/src/routes/_auth.index.tsx`
- Create: `apps/web/src/routes/_auth.tasks.index.tsx`（Task 2 为占位页，Task 3 替换）
- Delete: `apps/web/src/routes/index.tsx`
- Create: `apps/web/test/features/auth/auth-forms.test.ts`
- Create: `apps/web/test/features/auth/auth-errors.test.ts`
- Create: `apps/web/test/features/auth/auth-api.test.ts`
- Create: `apps/web/test/lib/api-error.test.ts`

**Interfaces:**

- Consumes: `@/lib/api-client`（`api`、`request`）、`ApiError`、`@/components/ui/*`、`@/components/layout/app-header`、`@/lib/utils`（`getErrorMessage`）、`@/i18n`、`sonner`
- Produces:
  - `SessionUser { id: string; email: string }`
  - `SignInInput { email: string; password: string }`；`SignUpInput { name: string; email: string; password: string }`
  - `fetchSession(): Promise<SessionUser | null>`；`signIn(input: SignInInput): Promise<void>`；`signUp(input: SignUpInput): Promise<void>`；`signOut(): Promise<void>`
  - `resolveAuthErrorMessageKey(error: unknown): string`
  - `signInFormSchema`、`signUpFormSchema`、`SignInFormValues`、`SignUpFormValues`、`getSafeRedirect(value: string | undefined): string`
  - `isApiErrorStatus(error: unknown, status: number): error is ApiError`
  - `sessionQueryKey = ['session'] as const`；`sessionQueryOptions`；`useSession()`；`useSignIn()`；`useSignUp()`；`useSignOut()`
  - 路由：`/login`、`/register`、`/_auth` 守卫布局、`/_auth/` 重定向、`/_auth/tasks/`（占位）

- [ ] **Step 1: 写失败测试**

`apps/web/test/lib/api-error.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { ApiError, isApiErrorStatus } from '@/lib/api-error'

describe('isApiErrorStatus', () => {
  it('仅匹配 ApiError 且状态码一致', () => {
    const error = new ApiError({ code: 'NOT_FOUND', status: 404, message: 'x' })
    expect(isApiErrorStatus(error, 404)).toBe(true)
    expect(isApiErrorStatus(error, 401)).toBe(false)
    expect(isApiErrorStatus(new Error('404'), 404)).toBe(false)
  })
})
```

`apps/web/test/features/auth/auth-forms.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { getSafeRedirect, signInFormSchema, signUpFormSchema } from '@/features/auth/auth-forms'

describe('auth forms', () => {
  it('登录表单校验邮箱格式与密码非空', () => {
    expect(signInFormSchema.safeParse({ email: '  a@example.com ', password: 'x' }).success).toBe(
      true,
    )
    expect(signInFormSchema.safeParse({ email: 'bad', password: 'x' }).success).toBe(false)
    expect(signInFormSchema.safeParse({ email: 'a@example.com', password: '' }).success).toBe(false)
  })

  it('注册表单要求姓名与 8 位以上密码', () => {
    expect(
      signUpFormSchema.safeParse({ name: 'A', email: 'a@example.com', password: '12345678' })
        .success,
    ).toBe(true)
    expect(
      signUpFormSchema.safeParse({ name: '  ', email: 'a@example.com', password: '12345678' })
        .success,
    ).toBe(false)
    expect(
      signUpFormSchema.safeParse({ name: 'A', email: 'a@example.com', password: '1234567' })
        .success,
    ).toBe(false)
  })
})

describe('getSafeRedirect', () => {
  it('仅允许站内 /tasks 路径，拒绝外站与协议相对地址', () => {
    expect(getSafeRedirect('/tasks')).toBe('/tasks')
    expect(getSafeRedirect('/tasks/abc?page=2')).toBe('/tasks/abc?page=2')
    expect(getSafeRedirect(undefined)).toBe('/tasks')
    expect(getSafeRedirect('https://evil.com')).toBe('/tasks')
    expect(getSafeRedirect('//evil.com/tasks')).toBe('/tasks')
    expect(getSafeRedirect('javascript:alert(1)')).toBe('/tasks')
    expect(getSafeRedirect('/login')).toBe('/tasks')
  })
})
```

`apps/web/test/features/auth/auth-errors.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { resolveAuthErrorMessageKey } from '@/features/auth/auth-errors'
import { ApiError } from '@/lib/api-error'

describe('resolveAuthErrorMessageKey', () => {
  it('按 Better Auth 业务错误码映射到本地 i18n Key', () => {
    expect(
      resolveAuthErrorMessageKey(
        new ApiError({
          code: 'INVALID_EMAIL_OR_PASSWORD',
          status: 401,
          message: 'Invalid email or password',
        }),
      ),
    ).toBe('auth.error.invalidCredentials')
    expect(
      resolveAuthErrorMessageKey(
        new ApiError({ code: 'USER_ALREADY_EXISTS', status: 422, message: 'exists' }),
      ),
    ).toBe('auth.error.emailExists')
    expect(
      resolveAuthErrorMessageKey(
        new ApiError({
          code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL',
          status: 422,
          message: 'exists',
        }),
      ),
    ).toBe('auth.error.emailExists')
    expect(
      resolveAuthErrorMessageKey(
        new ApiError({ code: 'PASSWORD_TOO_SHORT', status: 400, message: 'short' }),
      ),
    ).toBe('auth.error.passwordTooShort')
    expect(resolveAuthErrorMessageKey(new Error('network'))).toBe('auth.error.failed')
  })
})
```

`apps/web/test/features/auth/auth-api.test.ts`：（mock `globalThis.fetch`，返回 `Response`）

```ts
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchSession, signIn, signOut } from '@/features/auth/auth-api'
import { ApiError } from '@/lib/api-error'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

const envelope = (data: unknown) => ({
  code: 'SUCCESS',
  messageKey: 'common.ok',
  message: 'ok',
  data,
  timestamp: 1,
})

function readRequest(call: unknown[]): Request {
  const [input, init] = call as [RequestInfo | URL, RequestInit | undefined]
  return input instanceof Request ? input : new Request(String(input), init)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('auth-api', () => {
  it('fetchSession 200 返回用户，401 视为未登录返回 null', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(envelope({ id: 'u1', email: 'a@b.com' })))
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchSession()).resolves.toEqual({ id: 'u1', email: 'a@b.com' })

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        jsonResponse(
          {
            code: 'UNAUTHORIZED',
            messageKey: 'common.unauthorized',
            message: '未登录',
            data: null,
            timestamp: 1,
          },
          401,
        ),
      ),
    )
    await expect(fetchSession()).resolves.toBeNull()
  })

  it('signIn / signOut 携带 credentials 与 Accept-Language，非包装错误解析为 ApiError', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ token: 't', user: { id: 'u1' } }))
    vi.stubGlobal('fetch', fetchMock)
    await signIn({ email: 'a@b.com', password: 'password123' })
    const request = readRequest(fetchMock.mock.calls[0]!)
    expect(request.url).toBe('http://localhost:3000/api/auth/sign-in/email')
    expect(request.method).toBe('POST')
    expect(request.credentials).toBe('include')
    expect(request.headers.get('accept-language')).toBeTruthy()
    await expect(request.clone().json()).resolves.toEqual({
      email: 'a@b.com',
      password: 'password123',
    })

    const failMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { message: 'Invalid email or password', code: 'INVALID_EMAIL_OR_PASSWORD' },
          401,
        ),
      )
    vi.stubGlobal('fetch', failMock)
    const failure = signIn({ email: 'a@b.com', password: 'wrong' })
    await expect(failure).rejects.toBeInstanceOf(ApiError)
    await expect(failure).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_EMAIL_OR_PASSWORD',
    })

    const outMock = vi.fn().mockResolvedValueOnce(jsonResponse({}, 200))
    vi.stubGlobal('fetch', outMock)
    await signOut()
    expect(readRequest(outMock.mock.calls[0]!).url).toBe('http://localhost:3000/api/auth/sign-out')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/web test -- test/features/auth test/lib/api-error.test.ts`
Expected: FAIL，报模块或导出不存在。

- [ ] **Step 3: 实现认证数据层与错误/表单逻辑**

1. `src/lib/api-error.ts` 追加：

   ```ts
   export function isApiErrorStatus(error: unknown, status: number): error is ApiError {
     return error instanceof ApiError && error.status === status
   }
   ```
2. `src/features/auth/auth-api.ts`：
   - `fetchSession`: `request<SessionUser>('me')`，`isApiErrorStatus(error, 401)` 返回 `null`，其余 rethrow。
   - `signIn`: `await api.post('auth/sign-in/email', { json: input })`；
   - `signUp`: `await api.post('auth/sign-up/email', { json: input })`；
   - `signOut`: `await api.post('auth/sign-out', { json: {} })`。
   - 这三个函数不解析 Better Auth 的非包装响应（Cookie 为权威），失败时由 `api-client` 的 `toApiError` 转成 `ApiError`（其现有逻辑已能读取顶层 `code`/`message`）。
3. `src/features/auth/auth-errors.ts`：`resolveAuthErrorMessageKey(error)` 按 `ApiError.code` 映射——`INVALID_EMAIL_OR_PASSWORD → auth.error.invalidCredentials`、`USER_ALREADY_EXISTS` / `USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL → auth.error.emailExists`、`PASSWORD_TOO_SHORT → auth.error.passwordTooShort`，其他（含非 ApiError）→ `auth.error.failed`。
4. `src/features/auth/auth-forms.ts`：
   - `signInFormSchema`: `email` 去空白、非空、`max(254)`、邮箱正则 `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`（错误消息用 `auth.validation.email`）；`password` 非空（`auth.validation.password`）。
   - `signUpFormSchema`: 继承 `signInFormSchema` 的 `email`，加 `name`（trim、1..100，`auth.validation.name`），`password` 覆盖为 8..128（`auth.validation.passwordLength`）。
   - `getSafeRedirect(value)`: 仅当 `value` 以 `/tasks` 开头且不以 `//` 开头且不以 `/tasks-evil` 之类伪造前缀（用 `value === '/tasks' || value.startsWith('/tasks/') || value.startsWith('/tasks?')`）时返回 `value`，否则返回 `/tasks`。
   - Zod 4 错误消息可直接写字符串参数（如 `z.string().trim().min(1, 'auth.validation.name')`）。

- [ ] **Step 4: 实现认证 hooks、页面与路由守卫**

1. `src/features/auth/auth-hooks.ts`：
   - `sessionQueryKey = ['session'] as const`；`sessionQueryOptions = queryOptions({ queryKey: sessionQueryKey, queryFn: fetchSession, staleTime: 0 })`。
   - `useSession()` 返回 `useQuery(sessionQueryOptions)`（`data` 为 `SessionUser | null | undefined`）。
   - `useSignIn` / `useSignUp`：`useMutation`，`onSuccess` 调用 `queryClient.invalidateQueries({ queryKey: sessionQueryKey })` 并返回 Promise。
   - `useSignOut`：`useMutation`，`onSuccess` 执行 `queryClient.setQueryData(sessionQueryKey, null)` 与 `queryClient.removeQueries({ queryKey: ['tasks'] })`。
2. `src/components/layout/app-header.tsx` 扩展：增加 `<Link to="/tasks">{t('nav.tasks')}</Link>`、当前用户邮箱（`useSession().data?.email`）、保留语言切换图标；右侧增加退出登录按钮（`LogOut` 图标 + `t('auth.signOut')`），点击调用 `useSignOut().mutateAsync()`，成功 `toast.success(t('auth.signOutSuccess'))` 后通过 `useNavigate()` 执行 `navigate({ to: '/login', replace: true })`，失败 `toast.error(getErrorMessage(error))`，pending 时按钮 `disabled`。
3. `src/routes/login.tsx`：
   - `validateSearch`: 仅保留 `redirect` 字符串字段；
   - `beforeLoad`: `ensureQueryData(sessionQueryOptions)`，已有会话则 `throw redirect({ to: '/tasks' })`；
   - 页面：居中 `Card`，标题/副标题 `auth.login.title/subtitle`，字段 `email`、`password`，`useForm({ resolver: zodResolver(signInFormSchema), defaultValues: { email: '', password: '' } })`；提交时 trim `email` 后调用 `signIn.mutateAsync`，成功后 `const router = useRouter(); router.history.push(getSafeRedirect(search.redirect))`；失败 `toast.error(t(resolveAuthErrorMessageKey(error)))`；提交按钮在 `isSubmitting || mutation.isPending` 时 `disabled` 并显示 `Loader2` 旋转图标；底部链接到 `/register` 并透传 `search={{ redirect: search.redirect }}`。
4. `src/routes/register.tsx`：结构同上，字段 `name`、`email`、`password`，使用 `signUpFormSchema` 与 `useSignUp`，成功后跳转目标同样使用 `getSafeRedirect(search.redirect)`（默认 `/tasks`），链接回 `/login` 透传 `redirect`。
5. `src/routes/_auth.tsx`：

   ```ts
   beforeLoad: async ({ context, location }) => {
     const user = await context.queryClient.ensureQueryData(sessionQueryOptions)
     if (!user) {
       throw redirect({ to: '/login', search: { redirect: location.href } })
     }
   }
   ```

   component 渲染 `<AppShell><Outlet /></AppShell>`。
6. `src/routes/_auth.index.tsx`：`beforeLoad: () => { throw redirect({ to: '/tasks' }) }`，`component: () => null`。
7. `src/routes/_auth.tasks.index.tsx` 占位：`createFileRoute('/_auth/tasks/')`，渲染 `t('nav.tasks')` 标题。
8. 删除 `src/routes/index.tsx`。

- [ ] **Step 5: 补充语言包**

在 `zh-CN.json` / `en-US.json` 增加 `auth` 命名空间（结构完全一致）：

| Key                              | zh-CN                   | en-US                                       |
| -------------------------------- | ----------------------- | ------------------------------------------- |
| `auth.login.title`               | `登录`                  | `Sign in`                                   |
| `auth.login.subtitle`            | `登录后管理你的任务`    | `Sign in to manage your tasks`              |
| `auth.login.submit`              | `登录`                  | `Sign in`                                   |
| `auth.login.noAccount`           | `还没有账号？`          | `Don't have an account?`                    |
| `auth.login.goRegister`          | `去注册`                | `Sign up`                                   |
| `auth.register.title`            | `注册`                  | `Sign up`                                   |
| `auth.register.subtitle`         | `创建账号开始管理任务`  | `Create an account to start managing tasks` |
| `auth.register.submit`           | `注册`                  | `Sign up`                                   |
| `auth.register.hasAccount`       | `已有账号？`            | `Already have an account?`                  |
| `auth.register.goLogin`          | `去登录`                | `Sign in`                                   |
| `auth.fields.name`               | `姓名`                  | `Name`                                      |
| `auth.fields.email`              | `邮箱`                  | `Email`                                     |
| `auth.fields.password`           | `密码`                  | `Password`                                  |
| `auth.validation.name`           | `请输入姓名`            | `Please enter your name`                    |
| `auth.validation.email`          | `请输入有效的邮箱地址`  | `Please enter a valid email`                |
| `auth.validation.password`       | `请输入密码`            | `Please enter your password`                |
| `auth.validation.passwordLength` | `密码长度需为 8-128 位` | `Password must be 8-128 characters`         |
| `auth.error.invalidCredentials`  | `邮箱或密码错误`        | `Invalid email or password`                 |
| `auth.error.emailExists`         | `该邮箱已被注册`        | `Email is already registered`               |
| `auth.error.passwordTooShort`    | `密码长度不符合要求`    | `Password does not meet requirements`       |
| `auth.error.failed`              | `操作失败，请稍后重试`  | `Operation failed, please try again later`  |
| `auth.signOut`                   | `退出登录`              | `Sign out`                                  |
| `auth.signOutSuccess`            | `已退出登录`            | `Signed out`                                |

页面表单字段错误显示 `t(errors.<field>.message)`（Zod 消息为 i18n Key）。

- [ ] **Step 6: 运行测试、重新生成路由树、构建与类型检查**

Run:
`pnpm --filter @repo/web test && pnpm --filter @repo/web build && pnpm --filter @repo/web typecheck`
Expected: 测试全部 PASS；`routeTree.gen.ts` 更新包含 `/login`、`/register`、`/_auth`、`/_auth/`、`/_auth/tasks/`；typecheck 0 error。

- [ ] **Step 7: 格式化与 lint**

Run: `pnpm exec biome check --write apps/web && pnpm lint`
Expected: 0 error。

- [ ] **Step 8: Commit（等待用户确认后再执行）**

```bash
git add apps/web/src apps/web/test
git commit -m "feat: 实现前端身份认证页面与路由守卫"
```

---

### Task 3: P8.3 任务列表、筛选搜索、排序分页与状态展示

**Files:**

- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`apps/web/src/i18n/locales/en-US.json`
- Create: `apps/web/src/features/tasks/task-api.ts`
- Create: `apps/web/src/features/tasks/task-query.ts`
- Create: `apps/web/src/features/tasks/task-format.ts`
- Create: `apps/web/src/features/tasks/task-hooks.ts`
- Create: `apps/web/src/features/tasks/components/task-status-badge.tsx`
- Create: `apps/web/src/features/tasks/components/task-priority-badge.tsx`
- Create: `apps/web/src/features/tasks/components/task-filters.tsx`
- Create: `apps/web/src/features/tasks/components/task-card.tsx`
- Create: `apps/web/src/features/tasks/components/task-pagination.tsx`
- Modify: `apps/web/src/routes/_auth.tasks.index.tsx`（替换占位页为完整列表页）
- Create: `apps/web/test/features/tasks/task-query.test.ts`
- Create: `apps/web/test/features/tasks/task-api.test.ts`
- Create: `apps/web/test/features/tasks/task-format.test.ts`

**Interfaces:**

- Consumes: `@repo/shared`（`TaskDto`、`Paginated`、`TaskListQuery`、`taskListQuerySchema`、`TASK_STATUSES`、`TASK_PRIORITIES`、`TaskStatus`、`TaskPriority`）、`@/lib/api-client`（`request`）、`@/lib/utils`（`getErrorMessage`）、Task 1 UI 组件、Task 2 守卫布局
- Produces:
  - `DEFAULT_TASK_LIST_QUERY: TaskListQuery`；`parseTaskListSearch(search: Record<string, unknown>): TaskListQuery`
  - `toTaskListSearchParams(query: TaskListQuery): URLSearchParams`；`listTasks(query: TaskListQuery): Promise<Paginated<TaskDto>>`
  - `formatDateTime(iso: string, language: Language): string`；`formatDueDate(iso: string | null, language: Language): string | null`
  - `taskKeys = { all: ['tasks'] as const, lists: () => [...taskKeys.all, 'list'] as const, list: (query: TaskListQuery) => [...taskKeys.lists(), query] as const, detail: (id: string) => [...taskKeys.all, 'detail', id] as const }`
  - `useTaskList(query: TaskListQuery)`（`queryKey: taskKeys.list(query)`、`placeholderData: keepPreviousData`）
  - 组件：`TaskStatusBadge({ status })`、`TaskPriorityBadge({ priority })`、`TaskFilters({ query, onChange })`、`TaskCard({ task })`、`TaskPagination({ page, pageSize, total, onPageChange })`

- [ ] **Step 1: 写失败测试**

`apps/web/test/features/tasks/task-query.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { DEFAULT_TASK_LIST_QUERY, parseTaskListSearch } from '@/features/tasks/task-query'

describe('parseTaskListSearch', () => {
  it('解析 URL 查询参数并强制转换分页数字，补默认排序', () => {
    expect(
      parseTaskListSearch({
        page: '2',
        pageSize: '10',
        status: 'todo',
        q: ' 关键词 ',
        sortBy: 'dueAt',
      }),
    ).toEqual({
      page: 2,
      pageSize: 10,
      status: 'todo',
      q: '关键词',
      sortBy: 'dueAt',
      sortOrder: 'desc',
    })
  })

  it('非法查询参数回退默认值', () => {
    expect(parseTaskListSearch({ status: 'done', sortBy: 'title' })).toEqual(
      DEFAULT_TASK_LIST_QUERY,
    )
  })
})
```

`apps/web/test/features/tasks/task-api.test.ts`：

```ts
import { afterEach, describe, expect, it, vi } from 'vitest'
import { listTasks, toTaskListSearchParams } from '@/features/tasks/task-api'

const envelope = (data: unknown) =>
  new Response(
    JSON.stringify({ code: 'SUCCESS', messageKey: 'common.ok', message: 'ok', data, timestamp: 1 }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  )

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('toTaskListSearchParams', () => {
  it('只输出已提供的筛选参数并跳过空查询词', () => {
    const params = toTaskListSearchParams({
      page: 2,
      pageSize: 10,
      status: 'todo',
      priority: undefined,
      q: '',
      sortBy: 'dueAt',
      sortOrder: 'asc',
    })
    expect(params.get('page')).toBe('2')
    expect(params.get('pageSize')).toBe('10')
    expect(params.get('status')).toBe('todo')
    expect(params.get('q')).toBeNull()
    expect(params.get('priority')).toBeNull()
    expect(params.get('sortBy')).toBe('dueAt')
    expect(params.get('sortOrder')).toBe('asc')
  })
})

describe('listTasks', () => {
  it('调用 GET /api/tasks 并返回分页数据', async () => {
    const data = { items: [], total: 0, page: 1, pageSize: 20 }
    const fetchMock = vi.fn().mockResolvedValueOnce(envelope(data))
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      listTasks({ page: 1, pageSize: 20, sortBy: 'createdAt', sortOrder: 'desc' }),
    ).resolves.toEqual(data)

    const request = fetchMock.mock.calls[0]?.[0] as Request
    expect(request.url).toContain('http://localhost:3000/api/tasks?page=1&pageSize=20')
  })
})
```

`apps/web/test/features/tasks/task-format.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { formatDateTime, formatDueDate } from '@/features/tasks/task-format'

describe('task-format', () => {
  it('空截止时间返回 null，有效时间返回非空本地化文本', () => {
    expect(formatDueDate(null, 'zh-CN')).toBeNull()
    expect(formatDueDate('2026-12-19T12:00:00.000Z', 'zh-CN')).toBeTruthy()
    expect(formatDateTime('2026-12-19T12:00:00.000Z', 'en-US')).toBeTruthy()
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/web test -- test/features/tasks`
Expected: FAIL，报模块不存在。

- [ ] **Step 3: 实现任务查询、格式化与 hooks**

1. `task-query.ts`：`DEFAULT_TASK_LIST_QUERY = taskListQuerySchema.parse({})`；`parseTaskListSearch(search)` 用 `taskListQuerySchema.safeParse(search)`，成功返回 `data`，失败返回 `DEFAULT_TASK_LIST_QUERY`。
2. `task-api.ts`：
   - `toTaskListSearchParams(query)`：写入 `page`、`pageSize`、`sortBy`、`sortOrder`；`status` / `priority` 非空时写入；`q` 非空（trim 后）时写入。
   - `listTasks(query)`：`request<Paginated<TaskDto>>('tasks', { searchParams: toTaskListSearchParams(query) })`。
3. `task-format.ts`：`formatDateTime(iso, language)` 用 `new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))`；`formatDueDate(iso, language)` 为 `iso === null ? null : formatDateTime(iso, language)`。
4. `task-hooks.ts`：实现 `taskKeys` 与 `useTaskList`（`useQuery({ queryKey: taskKeys.list(query), queryFn: () => listTasks(query), placeholderData: keepPreviousData })`）。
5. `components/task-status-badge.tsx` / `task-priority-badge.tsx`：只读展示；文案 `t('tasks.status.<status>')` / `t('tasks.priority.<priority>')`；用 `Badge` 变体或自定义颜色 class（`todo` 中性、`in_progress` 蓝色、`completed` 绿色；`urgent` 红色、`high` 橙色、`medium` 黄色、`low` 灰色，浅色背景 + 深色文字，适配 Tailwind v4 默认色板）。
6. `components/task-filters.tsx`：props `{ query: TaskListQuery; onChange: (patch: Partial<TaskListQuery>) => void }`。包含：
   - 搜索表单：本地受控输入 `qInput`（初始 `query.q ?? ''`，用 `useEffect` 在 `query.q` 变化时同步），提交时 `onChange({ q: qInput.trim() || undefined, page: 1 })`；
   - 状态 `Select`（全部 + `TASK_STATUSES` 映射 `t('tasks.status.*')`），变化 `onChange({ status: value || undefined, page: 1 })`；
   - 优先级 `Select`（全部 + `TASK_PRIORITIES`），同理；
   - `sortBy` `Select`（`createdAt` / `updatedAt` / `dueAt`）、`sortOrder` `Select`（`desc` / `asc`）、`pageSize` `Select`（10 / 20 / 50），变化均重置 `page: 1`；
   - 重置按钮：`onChange({ ...DEFAULT_TASK_LIST_QUERY, status: undefined, priority: undefined, q: undefined })`；
   - 响应式：`flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end`，每个控件有 `Label` + `aria-label`。
7. `components/task-card.tsx`：props `{ task: TaskDto }`。卡片内标题为 `<Link to="/tasks/$taskId" params={{ taskId: task.id }}>`；展示 `TaskStatusBadge`、`TaskPriorityBadge`、截止时间（`formatDueDate(task.dueAt, language) ?? t('tasks.dueDate.none')`，使用 `useLanguage()`）；布局 `flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between`。
8. `components/task-pagination.tsx`：props `{ page: number; pageSize: number; total: number; onPageChange: (page: number) => void }`；`totalPages = Math.max(1, Math.ceil(total / pageSize))`；`total === 0` 时返回 `null`；展示 `t('tasks.pagination.total', { total })`、`t('tasks.pagination.pageInfo', { page, totalPages })`；上一页/下一页按钮（`ChevronLeft`/`ChevronRight`，禁用越界）。
9. `routes/_auth.tasks.index.tsx` 列表页：
   - `validateSearch: parseTaskListSearch`；`createFileRoute('/_auth/tasks/')`；
   - `const search = Route.useSearch()`；`updateSearch(patch)` 调用 `navigate({ to: '/tasks', search: (prev) => ({ ...prev, ...patch }), replace: true })`（传参时保持 typed search 完整）；
   - 使用 `useTaskList(search)`；`const { language } = useLanguage()`；
   - 头部：`h1` `t('tasks.title')` + 描述 `t('tasks.description')`；
   - `TaskFilters`；查询状态：`isPending` 渲染 3 个 `Skeleton` 卡片；`isError` 渲染错误 `Card`（标题 `t('tasks.loadError')` + `getErrorMessage(error)` + 重试按钮 `t('common.retry')` 调 `refetch()`）；`data.items.length === 0` 渲染空态（有筛选条件时提示 `t('tasks.empty.filtered')` 并给重置按钮；否则 `t('tasks.empty.title')` + `t('tasks.empty.hint')`）；否则渲染 `TaskCard` 列表（`space-y-3`）与 `TaskPagination`（`onPageChange: (page) => updateSearch({ page })`）；`isFetching && !isPending` 时在列表区域显示轻微 opacity/加载提示可选。
10. 补充语言包（`zh-CN.json` / `en-US.json` 新增 `tasks` 命名空间，两语言结构一致）：

| Key                           | zh-CN                             | en-US                             |
| ----------------------------- | --------------------------------- | --------------------------------- |
| `tasks.title`                 | `任务`                            | `Tasks`                           |
| `tasks.description`           | `管理你的任务`                    | `Manage your tasks`               |
| `tasks.loadError`             | `加载任务失败`                    | `Failed to load tasks`            |
| `tasks.empty.title`           | `暂无任务`                        | `No tasks yet`                    |
| `tasks.empty.filtered`        | `没有符合条件的任务`              | `No tasks match your filters`     |
| `tasks.empty.hint`            | `点击“新建任务”开始创建`          | `Click "New task" to get started` |
| `tasks.empty.reset`           | `重置筛选`                        | `Reset filters`                   |
| `tasks.search.placeholder`    | `搜索标题或描述`                  | `Search title or description`     |
| `tasks.search.submit`         | `搜索`                            | `Search`                          |
| `tasks.filters.status`        | `状态`                            | `Status`                          |
| `tasks.filters.priority`      | `优先级`                          | `Priority`                        |
| `tasks.filters.sortBy`        | `排序字段`                        | `Sort by`                         |
| `tasks.filters.sortOrder`     | `排序方向`                        | `Sort order`                      |
| `tasks.filters.allStatuses`   | `全部状态`                        | `All statuses`                    |
| `tasks.filters.allPriorities` | `全部优先级`                      | `All priorities`                  |
| `tasks.filters.reset`         | `重置`                            | `Reset`                           |
| `tasks.filters.pageSize`      | `每页条数`                        | `Items per page`                  |
| `tasks.sort.createdAt`        | `创建时间`                        | `Created at`                      |
| `tasks.sort.updatedAt`        | `更新时间`                        | `Updated at`                      |
| `tasks.sort.dueAt`            | `截止时间`                        | `Due date`                        |
| `tasks.sortOrder.desc`        | `降序`                            | `Descending`                      |
| `tasks.sortOrder.asc`         | `升序`                            | `Ascending`                       |
| `tasks.pagination.prev`       | `上一页`                          | `Previous`                        |
| `tasks.pagination.next`       | `下一页`                          | `Next`                            |
| `tasks.pagination.pageInfo`   | `第 {{page}} / {{totalPages}} 页` | `Page {{page}} of {{totalPages}}` |
| `tasks.pagination.total`      | `共 {{total}} 条`                 | `{{total}} total`                 |
| `tasks.status.todo`           | `待办`                            | `To do`                           |
| `tasks.status.in_progress`    | `进行中`                          | `In progress`                     |
| `tasks.status.completed`      | `已完成`                          | `Completed`                       |
| `tasks.priority.low`          | `低`                              | `Low`                             |
| `tasks.priority.medium`       | `中`                              | `Medium`                          |
| `tasks.priority.high`         | `高`                              | `High`                            |
| `tasks.priority.urgent`       | `紧急`                            | `Urgent`                          |
| `tasks.dueDate.label`         | `截止时间`                        | `Due date`                        |
| `tasks.dueDate.none`          | `无截止时间`                      | `No due date`                     |

- [ ] **Step 4: 运行测试、构建与类型检查**

Run:
`pnpm --filter @repo/web test && pnpm --filter @repo/web build && pnpm --filter @repo/web typecheck`
Expected: 全部 PASS，`routeTree.gen.ts` 无异常更新，typecheck 0 error。

- [ ] **Step 5: 格式化与 lint**

Run: `pnpm exec biome check --write apps/web && pnpm lint`
Expected: 0 error。

- [ ] **Step 6: Commit（等待用户确认后再执行）**

```bash
git add apps/web/src apps/web/test
git commit -m "feat: 实现任务列表筛选搜索与分页"
```

---

### Task 4: P8.3 创建任务与编辑任务表单

**Files:**

- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`apps/web/src/i18n/locales/en-US.json`
- Create: `apps/web/src/features/tasks/task-form.ts`
- Modify: `apps/web/src/features/tasks/task-api.ts`（新增 `createTask`、`updateTask`）
- Modify: `apps/web/src/features/tasks/task-hooks.ts`（新增 `useCreateTask`、`useUpdateTask`）
- Create: `apps/web/src/features/tasks/components/task-form-dialog.tsx`
- Modify: `apps/web/src/routes/_auth.tasks.index.tsx`（头部增加“新建任务”按钮与创建弹窗）
- Create: `apps/web/test/features/tasks/task-form.test.ts`
- Modify: `apps/web/test/features/tasks/task-api.test.ts`

**Interfaces:**

- Consumes: `@repo/shared`（`TaskDto`、`TaskStatus`、`TaskPriority`、`TASK_STATUSES`、`TASK_TITLE_MAX_LENGTH`、`TASK_DESCRIPTION_MAX_LENGTH`、`createTaskSchema`、`updateTaskSchema`、`CreateTaskInput`、`UpdateTaskInput`、`canTransitionTaskStatus`）、`taskKeys`、`request`、UI 组件（`Dialog`、`Input`、`Textarea`、`Select`、`Label`、`Button`）、`getErrorMessage`、`sonner`
- Produces:
  - `taskFormSchema`、`TaskFormValues { title: string; description: string; status: TaskStatus; priority: TaskPriority; dueAt: string }`、`emptyTaskFormValues`
  - `taskToFormValues(task: TaskDto): TaskFormValues`
  - `toLocalDateTimeInput(iso: string | null): string`；`fromLocalDateTimeInput(value: string): string | null`
  - `toCreateTaskInput(values: TaskFormValues): CreateTaskInput`；`toUpdateTaskInput(values: TaskFormValues): UpdateTaskInput`
  - `getAllowedStatusOptions(from: TaskStatus): TaskStatus[]`
  - `createTask(input: CreateTaskInput): Promise<TaskDto>`；`updateTask(id: string, input: UpdateTaskInput): Promise<TaskDto>`
  - `useCreateTask()`（`MutationResult<TaskDto, Error, CreateTaskInput>`）；`useUpdateTask()`（variables `{ id: string; input: UpdateTaskInput }`）
  - `TaskFormDialog({ open, onOpenChange, task }: { open: boolean; onOpenChange: (open: boolean) => void; task?: TaskDto })`

- [ ] **Step 1: 写失败测试**

`apps/web/test/features/tasks/task-form.test.ts`：

```ts
import type { TaskDto } from '@repo/shared'
import { describe, expect, it } from 'vitest'
import {
  emptyTaskFormValues,
  fromLocalDateTimeInput,
  getAllowedStatusOptions,
  taskFormSchema,
  taskToFormValues,
  toCreateTaskInput,
  toLocalDateTimeInput,
  toUpdateTaskInput,
} from '@/features/tasks/task-form'

const task: TaskDto = {
  id: 't1',
  userId: 'u1',
  title: '任务',
  description: '描述',
  status: 'in_progress',
  priority: 'high',
  dueAt: '2026-12-19T12:00:00.000Z',
  createdAt: '2026-12-19T10:00:00.000Z',
  updatedAt: '2026-12-19T10:00:00.000Z',
}

describe('taskFormSchema', () => {
  it('标题必填且不超过 200，描述不超过 5000', () => {
    expect(taskFormSchema.safeParse({ ...emptyTaskFormValues, title: '写计划' }).success).toBe(true)
    expect(taskFormSchema.safeParse({ ...emptyTaskFormValues, title: '  ' }).success).toBe(false)
    expect(
      taskFormSchema.safeParse({ ...emptyTaskFormValues, title: 'a'.repeat(201) }).success,
    ).toBe(false)
    expect(
      taskFormSchema.safeParse({
        ...emptyTaskFormValues,
        title: 'x',
        description: 'a'.repeat(5001),
      }).success,
    ).toBe(false)
  })
})

describe('datetime-local 转换', () => {
  it('空值转为 null，分钟精度时间往返一致', () => {
    expect(fromLocalDateTimeInput('')).toBeNull()
    const local = toLocalDateTimeInput('2026-12-19T12:00:00.000Z')
    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    expect(fromLocalDateTimeInput(local)).toBe('2026-12-19T12:00:00.000Z')
  })
})

describe('表单值与契约转换', () => {
  it('空描述与空截止时间提交为 null，其余字段原样进入请求体', () => {
    expect(
      toCreateTaskInput({
        title: '写计划',
        description: '   ',
        status: 'todo',
        priority: 'high',
        dueAt: '',
      }),
    ).toEqual({
      title: '写计划',
      description: null,
      status: 'todo',
      priority: 'high',
      dueAt: null,
    })

    const update = toUpdateTaskInput({
      title: '新标题',
      description: '说明',
      status: 'completed',
      priority: 'medium',
      dueAt: toLocalDateTimeInput('2026-12-19T12:00:00.000Z'),
    })
    expect(update).toEqual({
      title: '新标题',
      description: '说明',
      status: 'completed',
      priority: 'medium',
      dueAt: '2026-12-19T12:00:00.000Z',
    })
  })

  it('从任务回填表单与允许状态选项正确', () => {
    expect(taskToFormValues(task)).toMatchObject({
      title: '任务',
      description: '描述',
      status: 'in_progress',
      priority: 'high',
    })
    expect(taskToFormValues({ ...task, description: null })).toMatchObject({ description: '' })
    expect(getAllowedStatusOptions('todo')).toEqual(['todo', 'in_progress', 'completed'])
    expect(getAllowedStatusOptions('in_progress')).toEqual(['in_progress', 'completed'])
    expect(getAllowedStatusOptions('completed')).toEqual(['completed', 'in_progress'])
  })
})
```

在 `apps/web/test/features/tasks/task-api.test.ts` 追加：

```ts
it('createTask / updateTask 发送正确的方法、路径与 JSON 体，并解析 409 后端错误', async () => {
  const created: TaskDto = {
    id: 't1',
    userId: 'u1',
    title: '任务',
    description: null,
    status: 'todo',
    priority: 'medium',
    dueAt: null,
    createdAt: '2026-12-19T10:00:00.000Z',
    updatedAt: '2026-12-19T10:00:00.000Z',
  }
  const fetchMock = vi.fn().mockResolvedValueOnce(envelope(created))
  vi.stubGlobal('fetch', fetchMock)
  await expect(
    createTask({
      title: '任务',
      description: null,
      status: 'todo',
      priority: 'medium',
      dueAt: null,
    }),
  ).resolves.toEqual(created)
  const createRequest = fetchMock.mock.calls[0]?.[0] as Request
  expect(createRequest.method).toBe('POST')
  expect(createRequest.url).toBe('http://localhost:3000/api/tasks')

  const updateMock = vi.fn().mockResolvedValueOnce(envelope({ ...created, status: 'in_progress' }))
  vi.stubGlobal('fetch', updateMock)
  await expect(updateTask('t1', { status: 'in_progress' })).resolves.toMatchObject({
    status: 'in_progress',
  })
  const updateRequest = updateMock.mock.calls[0]?.[0] as Request
  expect(updateRequest.method).toBe('PATCH')
  expect(updateRequest.url).toBe('http://localhost:3000/api/tasks/t1')

  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 'INVALID_TASK_STATUS_TRANSITION',
          messageKey: 'task.error.invalid_status_transition',
          message: '任务状态不能从 completed 变为 todo',
          data: null,
          timestamp: 1,
        }),
        { status: 409, headers: { 'content-type': 'application/json' } },
      ),
    ),
  )
  await expect(updateTask('t1', { status: 'todo' })).rejects.toMatchObject({
    code: 'INVALID_TASK_STATUS_TRANSITION',
    status: 409,
    message: '任务状态不能从 completed 变为 todo',
  })
})
```

（需在测试文件顶部补充 `import type { TaskDto } from '@repo/shared'` 与 `createTask, updateTask` 导入。）

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/web test -- test/features/tasks`
Expected: FAIL，报 `task-form` 或 `createTask`/`updateTask` 不存在。

- [ ] **Step 3: 实现表单契约、API 与 hooks**

1. `task-form.ts`：
   - `taskFormSchema`：`title: z.string().trim().min(1, 'tasks.validation.titleRequired').max(TASK_TITLE_MAX_LENGTH, 'tasks.validation.titleTooLong')`；`description: z.string().max(TASK_DESCRIPTION_MAX_LENGTH, 'tasks.validation.descriptionTooLong')`；`status: taskStatusSchema`；`priority: taskPrioritySchema`；`dueAt: z.string().refine((value) => value === '' || !Number.isNaN(new Date(value).getTime()), 'tasks.validation.dueAt')`；导出 `TaskFormValues = z.infer<typeof taskFormSchema>` 与 `emptyTaskFormValues = { title: '', description: '', status: 'todo', priority: 'medium', dueAt: '' }`。
   - `toLocalDateTimeInput(iso)`：`null → ''`；否则取本地时间并格式化为 `YYYY-MM-DDTHH:mm`（月日时分 `padStart(2, '0')`）。
   - `fromLocalDateTimeInput(value)`：`value.trim() === '' → null`；否则 `new Date(value).toISOString()`。
   - `normalizeDescription(value)`（内部）：`value.trim() === '' ? null : value`。
   - `toCreateTaskInput(values)`：`createTaskSchema.parse({ title: values.title, description: normalizeDescription(values.description), status: values.status, priority: values.priority, dueAt: fromLocalDateTimeInput(values.dueAt) })`。
   - `toUpdateTaskInput(values)`：`updateTaskSchema.parse` 同结构（包含全部字段）：`{ title, description: normalizeDescription(...), status, priority, dueAt: fromLocalDateTimeInput(...) }`。
   - `taskToFormValues(task)`：`{ title: task.title, description: task.description ?? '', status: task.status, priority: task.priority, dueAt: toLocalDateTimeInput(task.dueAt) }`。
   - `getAllowedStatusOptions(from)`：`TASK_STATUSES.filter((status) => canTransitionTaskStatus(from, status))`。
2. `task-api.ts` 追加：
   - `createTask(input)`: `request<TaskDto>('tasks', { method: 'POST', json: input })`；
   - `updateTask(id, input)`: `request<TaskDto>(\`tasks/${encodeURIComponent(id)}\`, { method: 'PATCH', json: input })`。
3. `task-hooks.ts` 追加：
   - `useCreateTask`: `useMutation({ mutationFn: createTask, onSuccess: () => queryClient.invalidateQueries({ queryKey: taskKeys.lists() }) })`；
   - `useUpdateTask`: `useMutation({ mutationFn: ({ id, input }) => updateTask(id, input), onSuccess: (updated, { id }) => { queryClient.setQueryData(taskKeys.detail(id), updated); queryClient.invalidateQueries({ queryKey: taskKeys.lists() }) } })`。
4. 补充 `tasks.form`、`tasks.validation`、`tasks.toast.created`、`tasks.toast.updated` 语言包（zh-CN / en-US）：

| Key                                   | zh-CN                      | en-US                                         |
| ------------------------------------- | -------------------------- | --------------------------------------------- |
| `tasks.form.createTitle`              | `新建任务`                 | `New task`                                    |
| `tasks.form.editTitle`                | `编辑任务`                 | `Edit task`                                   |
| `tasks.form.title`                    | `标题`                     | `Title`                                       |
| `tasks.form.description`              | `描述`                     | `Description`                                 |
| `tasks.form.status`                   | `状态`                     | `Status`                                      |
| `tasks.form.priority`                 | `优先级`                   | `Priority`                                    |
| `tasks.form.dueAt`                    | `截止时间`                 | `Due date`                                    |
| `tasks.form.titlePlaceholder`         | `输入任务标题`             | `Enter task title`                            |
| `tasks.form.descriptionPlaceholder`   | `输入任务描述（可选）`     | `Enter task description (optional)`           |
| `tasks.form.submitCreate`             | `创建`                     | `Create`                                      |
| `tasks.form.submitEdit`               | `保存`                     | `Save`                                        |
| `tasks.form.dialogHint`               | `填写任务信息后保存`       | `Fill in the task details and save`           |
| `tasks.validation.titleRequired`      | `请输入任务标题`           | `Please enter a task title`                   |
| `tasks.validation.titleTooLong`       | `标题不能超过 200 个字符`  | `Title must be at most 200 characters`        |
| `tasks.validation.descriptionTooLong` | `描述不能超过 5000 个字符` | `Description must be at most 5000 characters` |
| `tasks.validation.dueAt`              | `截止时间格式不正确`       | `Invalid due date`                            |
| `tasks.toast.created`                 | `任务已创建`               | `Task created`                                |
| `tasks.toast.updated`                 | `任务已更新`               | `Task updated`                                |

- [ ] **Step 4: 实现 `TaskFormDialog` 并接入列表页**

1. `components/task-form-dialog.tsx`：
   - `const isEdit = task !== undefined`；`useForm<TaskFormValues>({ resolver: zodResolver(taskFormSchema), defaultValues: task ? taskToFormValues(task) : emptyTaskFormValues })`；当 `open` 或 `task` 变化时 `reset(...)`。
   - 状态选项：创建用 `TASK_STATUSES`，编辑用 `getAllowedStatusOptions(task.status)`；`description` 用 `Textarea`，`dueAt` 用 `<Input type="datetime-local" />`。
   - 提交：`await (task ? updateMutation.mutateAsync({ id: task.id, input: toUpdateTaskInput(values) }) : createMutation.mutateAsync(toCreateTaskInput(values)))`；成功 `toast.success(t(task ? 'tasks.toast.updated' : 'tasks.toast.created'))` 并 `onOpenChange(false)`；失败 `toast.error(getErrorMessage(error))`（保留弹窗以便重试）；提交按钮 `disabled={isSubmitting || isPending}` 并显示 `Loader2` 图标；取消按钮使用 `DialogClose`；必须包含 `DialogTitle`（`tasks.form.createTitle` / `tasks.form.editTitle`）与 `DialogDescription`（`t('tasks.form.dialogHint')`）以满足 Radix 无障碍要求。
   - 所有字段错误 `t(errors.<field>.message)`。
2. `routes/_auth.tasks.index.tsx`：头部右侧增加 `Button`（`Plus` 图标 + `t('tasks.form.createTitle')`），`useState(false)` 控制创建弹窗；渲染 `<TaskFormDialog open={createOpen} onOpenChange={setCreateOpen} />`；空态提示引导点击该按钮。创建成功后列表自动刷新（createdAt desc 新任务在最前）。

- [ ] **Step 5: 运行测试、构建与类型检查**

Run:
`pnpm --filter @repo/web test && pnpm --filter @repo/web build && pnpm --filter @repo/web typecheck`
Expected: 全部 PASS，typecheck 0 error。

- [ ] **Step 6: 格式化与 lint**

Run: `pnpm exec biome check --write apps/web && pnpm lint`
Expected: 0 error。

- [ ] **Step 7: Commit（等待用户确认后再执行）**

```bash
git add apps/web/src apps/web/test
git commit -m "feat: 实现任务创建与编辑表单"
```

---

### Task 5: P8.3 任务详情、状态切换与删除确认

**Files:**

- Modify: `apps/web/src/i18n/locales/zh-CN.json`、`apps/web/src/i18n/locales/en-US.json`
- Modify: `apps/web/src/features/tasks/task-api.ts`（新增 `getTask`、`removeTask`）
- Modify: `apps/web/src/features/tasks/task-hooks.ts`（新增 `useTask`、`useDeleteTask`）
- Create: `apps/web/src/features/tasks/components/task-status-select.tsx`
- Create: `apps/web/src/features/tasks/components/task-delete-dialog.tsx`
- Create: `apps/web/src/routes/_auth.tasks.$taskId.tsx`
- Modify: `apps/web/test/features/tasks/task-api.test.ts`

**Interfaces:**

- Consumes: `@repo/shared`（`TaskDto`、`TaskStatus`）、`getAllowedStatusOptions`、`TaskFormDialog`、`useUpdateTask`、`taskKeys`、`isApiErrorStatus`、`getErrorMessage`、`TaskStatusBadge`、`TaskPriorityBadge`、`formatDueDate`、`formatDateTime`、`useLanguage`
- Produces:
  - `getTask(id: string): Promise<TaskDto>`；`removeTask(id: string): Promise<void>`
  - `useTask(id: string)`；`useDeleteTask()`（variables `string`，成功移除详情缓存并刷新列表）
  - `TaskStatusSelect({ task }: { task: TaskDto })`
  - `TaskDeleteDialog({ task, open, onOpenChange }: { task: TaskDto; open: boolean; onOpenChange: (open: boolean) => void })`
  - 路由 `/_auth/tasks/$taskId`（详情页）

- [ ] **Step 1: 写失败测试**

在 `apps/web/test/features/tasks/task-api.test.ts` 追加：

```ts
it('getTask / removeTask 请求正确路径与方法', async () => {
  const task = {
    id: 't1',
    userId: 'u1',
    title: '详情任务',
    description: null,
    status: 'todo',
    priority: 'medium',
    dueAt: null,
    createdAt: '2026-12-19T10:00:00.000Z',
    updatedAt: '2026-12-19T10:00:00.000Z',
  }
  const getMock = vi.fn().mockResolvedValueOnce(envelope(task))
  vi.stubGlobal('fetch', getMock)
  await expect(getTask('t1')).resolves.toEqual(task)
  const getRequest = getMock.mock.calls[0]?.[0] as Request
  expect(getRequest.method).toBe('GET')
  expect(getRequest.url).toBe('http://localhost:3000/api/tasks/t1')

  const deleteMock = vi.fn().mockResolvedValueOnce(envelope(null))
  vi.stubGlobal('fetch', deleteMock)
  await expect(removeTask('t1')).resolves.toBeUndefined()
  const deleteRequest = deleteMock.mock.calls[0]?.[0] as Request
  expect(deleteRequest.method).toBe('DELETE')
  expect(deleteRequest.url).toBe('http://localhost:3000/api/tasks/t1')
})
```

（文件顶部补充导入 `getTask, removeTask`。）

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/web test -- test/features/tasks/task-api.test.ts`
Expected: FAIL，报 `getTask` / `removeTask` 未导出。

- [ ] **Step 3: 实现详情 API、hooks 与状态切换组件**

1. `task-api.ts` 追加：`getTask(id)` 用 `request<TaskDto>(\`tasks/${encodeURIComponent(id)}\`)`；`removeTask(id)`用`await request<null>(\`tasks/${encodeURIComponent(id)}\`, { method: 'DELETE' })`（返回 void）。
2. `task-hooks.ts` 追加：
   - `useTask(id)`: `useQuery({ queryKey: taskKeys.detail(id), queryFn: () => getTask(id) })`；
   - `useDeleteTask`: `useMutation({ mutationFn: removeTask, onSuccess: (_data, id) => { queryClient.removeQueries({ queryKey: taskKeys.detail(id) }); return queryClient.invalidateQueries({ queryKey: taskKeys.lists() }) } })`。
3. `components/task-status-select.tsx`：props `{ task: TaskDto }`；`const mutation = useUpdateTask()`；`const options = getAllowedStatusOptions(task.status)`；`<Select value={task.status} disabled={mutation.isPending} aria-label={t('tasks.detail.status')} onChange={...}>`，选项仅渲染 `options` 并翻译 `t('tasks.status.<option>')`；`onChange` 若 `next === task.status` 直接返回，否则 `mutation.mutateAsync({ id: task.id, input: { status: next } })`，成功 `toast.success(t('tasks.toast.statusUpdated'))`，失败 `toast.error(getErrorMessage(error))`（含 409 后端 message）；状态展示不回滚为乐观值（等待服务端响应后再更新缓存）。
4. 补充语言包（两语言同步）：

| Key                          | zh-CN                                       | en-US                                                                 |
| ---------------------------- | ------------------------------------------- | --------------------------------------------------------------------- |
| `tasks.detail.title`         | `任务详情`                                  | `Task details`                                                        |
| `tasks.detail.back`          | `返回任务列表`                              | `Back to tasks`                                                       |
| `tasks.detail.notFound`      | `任务不存在或无权访问`                      | `Task not found or unavailable`                                       |
| `tasks.detail.description`   | `描述`                                      | `Description`                                                         |
| `tasks.detail.noDescription` | `暂无描述`                                  | `No description`                                                      |
| `tasks.detail.status`        | `状态`                                      | `Status`                                                              |
| `tasks.detail.priority`      | `优先级`                                    | `Priority`                                                            |
| `tasks.detail.dueDate`       | `截止时间`                                  | `Due date`                                                            |
| `tasks.detail.createdAt`     | `创建时间`                                  | `Created at`                                                          |
| `tasks.detail.updatedAt`     | `更新时间`                                  | `Updated at`                                                          |
| `tasks.detail.edit`          | `编辑`                                      | `Edit`                                                                |
| `tasks.detail.delete`        | `删除`                                      | `Delete`                                                              |
| `tasks.delete.title`         | `删除任务`                                  | `Delete task`                                                         |
| `tasks.delete.description`   | `确定要删除“{{title}}”吗？此操作无法撤销。` | `Are you sure you want to delete "{{title}}"? This cannot be undone.` |
| `tasks.delete.confirm`       | `确认删除`                                  | `Delete`                                                              |
| `tasks.toast.deleted`        | `任务已删除`                                | `Task deleted`                                                        |
| `tasks.toast.statusUpdated`  | `状态已更新`                                | `Status updated`                                                      |

- [ ] **Step 4: 实现删除弹窗与任务详情页**

1. `components/task-delete-dialog.tsx`：使用 `Dialog` 展示标题 `tasks.delete.title`、说明 `t('tasks.delete.description', { title: task.title })`；确认按钮 `variant="destructive"`，pending 时 `disabled` 并显示 `Loader2`；点击调用 `useDeleteTask().mutateAsync(task.id)`，成功 `toast.success(t('tasks.toast.deleted'))`、`onOpenChange(false)`、通过 `useNavigate()` 执行 `navigate({ to: '/tasks' })`；失败 `toast.error(getErrorMessage(error))` 保持弹窗。`DialogDescription` 必填以满足无障碍。
2. `routes/_auth.tasks.$taskId.tsx`：
   - `createFileRoute('/_auth/tasks/$taskId')`；`const { taskId } = Route.useParams()`；
   - `useTask(taskId)` 返回 `{ data, isPending, isError, error, refetch }`；`useLanguage()`；`useState` 控制 `editOpen` / `deleteOpen`；
   - `isPending`：详情骨架屏；
   - `isError`：`isApiErrorStatus(error, 404)` 展示 `t('tasks.detail.notFound')` + 返回列表链接；其他错误展示 `t('tasks.loadError')` + `getErrorMessage(error)` + 重试按钮；
   - 成功：顶部返回链接（`ArrowLeft` + `t('tasks.detail.back')`）；标题 `h1` + `TaskStatusBadge` + `TaskPriorityBadge`；右侧操作按钮 `编辑`（`Pencil` 图标，打开 `TaskFormDialog` 并传入 `task`）与 `删除`（`Trash2` 图标，打开 `TaskDeleteDialog`）；
   - `Card` 内容：描述（`whitespace-pre-wrap`，空值展示 `tasks.detail.noDescription`）；`TaskStatusSelect` 状态切换；优先级徽章；截止时间 `formatDueDate(task.dueAt, language) ?? t('tasks.dueDate.none')`；创建时间/更新时间 `formatDateTime(..., language)`；布局在移动端单列堆叠、`sm:grid-cols-2` 展示字段；
   - 弹窗：`<TaskFormDialog open={editOpen} onOpenChange={setEditOpen} task={task} />`（更新成功后 `useUpdateTask` 已回填详情缓存）；`<TaskDeleteDialog task={task} open={deleteOpen} onOpenChange={setDeleteOpen} />`。

- [ ] **Step 5: 运行测试、重新生成路由树、构建与类型检查**

Run:
`pnpm --filter @repo/web test && pnpm --filter @repo/web build && pnpm --filter @repo/web typecheck`
Expected: 测试全部 PASS；`routeTree.gen.ts` 包含 `/_auth/tasks/$taskId`；typecheck 0 error。

- [ ] **Step 6: 格式化与 lint**

Run: `pnpm exec biome check --write apps/web && pnpm lint`
Expected: 0 error。

- [ ] **Step 7: Commit（等待用户确认后再执行）**

```bash
git add apps/web/src apps/web/test
git commit -m "feat: 实现任务详情状态切换与删除"
```

---

### Task 6: P8 验收、全量质量门禁、端到端冒烟与路线图同步

**Files:**

- Modify: `PROJECT_SPEC.md`（第 2.6、4、15、23、24 节及头部）
- Audit: `apps/web/src` 全部模块（分层与分层职责、文案硬编码、any、依赖白名单）

**Interfaces:**

- Consumes: Task 1–5 全部实现与测试
- Produces: 完整质量门禁通过；前后端联调冒烟通过；`PROJECT_SPEC.md` 的 P8 进度同步（P8.1–P8.4 勾选，P8.5 保持未完成并注明随 P3）

- [ ] **Step 1: 前端代码审计**

检查并仅在发现违规时修复：

- `features/*` 只通过 `@/lib/api-client` 发请求，无直接 `fetch` / `ky` 调用；无 `useEffect` 数据请求；无 `any` 与无类型断言绕过。
- 页面与组件无硬编码用户可见文案；中英文 locale Key 完全一致（`pnpm --filter @repo/web test` 的 locales 测试通过）。
- 所有表单提交按钮在 pending 时禁用；请求失败均有 toast 或错误态提示。
- 未引入非白名单依赖或未使用的库（尤其确认未安装 zustand / motion / recharts 等未用依赖）；`git diff --stat` 检查是否误改后端或 `packages/db`。
- 若发现重构需求，先单独运行相关测试并提交 `refactor: 整理前端模块边界`；无改动则继续。

- [ ] **Step 2: 全量质量门禁**

Run:
`pnpm exec biome check --write apps/web PROJECT_SPEC.md && pnpm lint && pnpm typecheck && pnpm build && pnpm test`
Expected: Biome 0 error；typecheck、build 通过；`@repo/shared`（37）、`@repo/server`（79）、`@repo/db`（18）与 `@repo/web` 单测全部 PASS；集成测试使用独立库 `taskflow_tasks_test`，不触碰开发库 `taskflow`。

- [ ] **Step 3: 前后端端到端冒烟（两个用户 + 校验 + 权限隔离 + 状态流转）**

1. 终端 A：`pnpm --filter @repo/server dev`；终端 B：`pnpm --filter @repo/web dev`（或根目录 `pnpm dev`）；等待 `http://localhost:3000/api/health` 返回 200 与 `http://localhost:5173` 可访问。
2. 使用浏览器自动化（可用时走 `browser_use`）依次验证并记录结果：
   - 未登录直接访问 `http://localhost:5173/tasks` 被重定向到 `/login?redirect=%2Ftasks`；直接访问 `/tasks/any-id` 同样被守卫拦截。
   - 注册用户 A（`p8-smoke-a-<timestamp>@example.com` / `password123`）→ 自动登录并进入 `/tasks`（空态展示引导文案）；退出登录 → 跳转 `/login`；用错误密码登录 → toast 展示本地化错误（中文 `邮箱或密码错误`，切到英文为 `Invalid email or password`）。
   - 用 A 登录；创建任务（标题 `冒烟任务`、描述 `desc`、优先级 `high`、截止时间使用 datetime-local 未来时间）→ toast 成功、列表出现新任务；再创建 2 条不同状态 / 优先级的任务用于筛选分页。
   - 列表：搜索关键词命中标题/描述；按状态、优先级筛选；切换排序字段与方向；切换每页条数触发分页（下一页/上一页）；筛选条件体现在 URL 查询参数且刷新后保留；非法 URL 参数（如 `?status=done`）回退默认值不白屏；清空筛选恢复完整列表。
   - 详情：点击任务标题进入 `/tasks/:id`，字段齐全；`todo → in_progress → completed` 切换成功并 toast；`completed` 状态下状态下拉不包含 `todo`（非法流转不可选）；编辑弹窗修改标题/描述/清空截止时间并保存 → 详情与列表刷新；从编辑弹窗无法把状态改回 `todo`。
   - 删除：点击删除 → 确认弹窗展示任务标题 → 确认后 toast 成功并回到 `/tasks`；直接访问已删除任务 URL 显示“任务不存在或无权访问”错误态并返回列表。
   - 权限隔离：退出 A，注册用户 B（`p8-smoke-b-<timestamp>@example.com`）→ B 列表为空；B 直接访问 A 的任务详情 URL 显示不存在/无权访问错误态（后端返回 404）。
   - 体验：切换语言（中/英）后界面文案与 toast 即时切换并刷新后保持；窄屏（约 375px）下头部、筛选栏、任务卡片与详情均无横向滚动；慢网/首次加载时列表显示骨架屏；浏览器控制台无未捕获错误。
3. 清理冒烟数据并停止服务：

   ```bash
   docker exec taskflow-postgres psql -U postgres -d taskflow -c \
     "DELETE FROM \"user\" WHERE email LIKE 'p8-smoke-%@example.com';"
   ```

   确认无残留用户与任务；关闭两个 dev 进程。

- [ ] **Step 4: 同步 `PROJECT_SPEC.md` 进度与勾选**

按文件当前内容更新：

1. 头部当前阶段改为：`> 当前阶段：P8.1–P8.4 最小前端闭环已完成（MVP 可端到端验收）→ 下一阶段 P3 — 项目与协作功能（P8.5 随 P3 补齐）。`
2. 第 2.6 节：更新现状描述为 Vite 入口 / TanStack Router & Query / Tailwind + shadcn 基础组件 / 认证与任务页面已落地；保留 P8.5 协作界面待 P3 说明。
3. 第 4 节阶段表：P8 状态改为 `部分完成`，执行时机改为 `P8.1–P8.4 已完成（MVP 闭环），P8.5 随 P3`；P3 执行时机改为 `**下一步**`；表下说明与第 4 节末尾说明同步为 P2 与 P8.1–P8.4 已完成、下一步从 P3.1 开始，不再重复实施 P8.1–P8.4。
4. 第 15 节：P8.1–P8.4 所有子项改为 `[x]`（并在 P8.1 补充 Vite / Tailwind / shadcn / 路由 / 环境变量校验已落地，P8.2 补充守卫与登录失败本地化提示，P8.3 补充筛选分页 URL 同步与状态切换仅展示合法选项，P8.4 补充骨架屏 / 空态 / 错误重试 / 防重复提交 / 响应式）；P8.5 保持 `[ ]` 并注明随 P3 实现；`执行时机` 说明改为 `P8.1–P8.4 已完成；P8.5 随 P3 实现`。
5. 第 23 节：`已完成` 追加 P8.1–P8.4 前端 MVP 闭环条目；当前阶段改为 `## 当前阶段：P8.1–P8.4 已完成，准备进入 P3`；原 P2.1 勾选条目保留在已完成，补充 P8 完成项；「接下来的执行顺序」移除前端闭环步骤，改为从 P3 项目与协作开始重新编号，随后 P4 → P5 → P6 → P9 → P10，P7 贯穿，最后更新路线图。
6. 第 24 节：第三步改为 `第三步：建立最小可用前端闭环（P8.1–P8.4），端到端验收 MVP（已完成）。`；第四步改为 `第四步：根据业务需求增加项目协作（P3，下一步）。`。

- [ ] **Step 5: 格式化文档并最终检查**

Run:
`pnpm exec biome check --write PROJECT_SPEC.md docs/superpowers/plans/2026-12-19-p8-frontend-mvp.md && pnpm lint`
Expected: 格式化成功，`pnpm lint` 0 error。

再检查：`grep -n "P8.*待开始\|前端应用.*待开始" PROJECT_SPEC.md`
Expected: 无残留的 P8 待开始状态（P8 为部分完成，P8.5 保持未完成说明）。

- [ ] **Step 6: Commit（等待用户确认后再执行）**

```bash
git add PROJECT_SPEC.md docs/superpowers/plans/2026-12-19-p8-frontend-mvp.md
git commit -m "docs: 完成 P8 前端 MVP 闭环并同步开发进度"
```
