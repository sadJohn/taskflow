# 任务描述 Markdown 支持 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 任务描述支持 Markdown 语法：任务表单提供「编辑 / 预览」切换，任务详情页按 Markdown 渲染描述，并兼容存量纯文本描述。

**Architecture:** 在 `apps/web` 引入 `react-markdown` + `remark-gfm` + `remark-breaks`，配合 `@tailwindcss/typography` 的 `prose` 样式，新增通用只读组件 `MarkdownContent` 与任务专用字段组件 `TaskDescriptionField`（编辑/预览 Tab）；任务表单通过 react-hook-form `Controller` 接入该字段，任务详情页替换原纯文本 `<p>`。数据库 `task.description`（`text`，5000 字符上限）与后端接口、搜索逻辑均不变。

**Tech Stack:** React 19、react-markdown 10、remark-gfm 4、remark-breaks 4、@tailwindcss/typography 0.5、Tailwind CSS v4、react-hook-form、Vitest（jsdom）、Biome。

**Spec:** 本次用户需求（任务描述支持 Markdown，含编辑/预览），以及 `AGENTS.md` 的 Markdown 渲染白名单（非流式/静态内容使用 `react-markdown` + `remark-gfm`）。

## Global Constraints

- 仅允许新增依赖：`react-markdown@10.1.0`、`remark-gfm@4.0.1`、`remark-breaks@4.0.0`、`@tailwindcss/typography@0.5.20`，统一用 `pnpm --filter @repo/web add` 安装；禁止引入 Markdown 编辑器（`@uiw/react-md-editor`、milkdown 等）或其它渲染库（如复用 `streamdown`、`marked`）。
- TypeScript `strict: true`，禁止 `any`；遵循 Biome 格式化（单引号、无分号、2 空格、行宽 100）。
- 不改后端、数据库 Schema、迁移、共享 Schema、搜索逻辑；描述上限仍为 `TASK_DESCRIPTION_MAX_LENGTH = 5000`。
- 不手改 `apps/web/src/routeTree.gen.ts`。
- Markdown 渲染不得执行原始 HTML 或 `javascript:` 链接；链接统一 `target="_blank" rel="noopener noreferrer"`，外部图片 `loading="lazy"` + `referrerPolicy="no-referrer"`。
- 保留存量纯文本的单换行：必须启用 `remark-breaks`，不依赖 `whitespace-pre-wrap`。
- i18n 新增 Key 必须同时更新 `zh-CN.json` 与 `en-US.json`（`test/i18n/locales.test.ts` 会校验 Key 一致）。
- 每个任务完成后运行对应测试、`pnpm --filter @repo/web typecheck`、`pnpm --filter @repo/web lint`、`pnpm format:check`；**先展示改动，待用户审核确认后再执行 Commit**（沿用仓库既有计划约定）。

## Review Focus

- 存量纯文本多行描述（单个换行、没有空行）：详情页与预览必须保留换行，而不是折叠成一段。
- 描述中的 `<script>alert(1)</script>`、`<img src=x onerror=...>`、`[x](javascript:alert(1))`：不得输出可执行标签或危险协议。
- 超长无空格字符串、宽表格、长代码行：必须换行或横向滚动，不能撑破详情卡片/预览框。
- 在「预览」Tab 下直接提交表单：描述仍应随表单提交且内容不丢；描述超长校验错误在预览态仍可见。
- 空字符串或纯空白描述：预览显示空占位，详情页显示「暂无描述」，提交时保存为 `null`。

---

## 文件结构总览

**`apps/web`**

- 修改 `package.json`、`pnpm-lock.yaml`：新增 Markdown 渲染与 typography 依赖。
- 修改 `src/styles/index.css`：引入 `@tailwindcss/typography` 插件。
- 新增 `src/components/markdown-content.tsx`：通用只读 Markdown 渲染组件（GFM、换行保留、链接/图片/表格定制）。
- 修改 `src/features/tasks/task-format.ts`：新增 `hasDescription` 判定函数。
- 新增 `src/features/tasks/components/task-description-field.tsx`：任务描述字段（编辑/预览 Tab）。
- 修改 `src/i18n/locales/zh-CN.json`、`src/i18n/locales/en-US.json`：编辑/预览/空占位与 placeholder 文案。
- 修改 `src/features/tasks/components/task-form-dialog.tsx`：描述字段接入 `Controller` + `TaskDescriptionField`。
- 修改 `src/routes/_auth/tasks/$taskId.tsx`：详情页描述改为 `MarkdownContent` 渲染。
- 测试：新增 `test/components/markdown-content.test.tsx`、`test/features/tasks/task-description-field.test.tsx`；修改 `test/features/tasks/task-format.test.ts`、`test/features/tasks/task-form.test.ts`。

---

### Task 1: Markdown 渲染基础设施与 `MarkdownContent`

**Files:**

- Modify: `apps/web/package.json`、`pnpm-lock.yaml`、`apps/web/src/styles/index.css`
- Create: `apps/web/src/components/markdown-content.tsx`
- Test: `apps/web/test/components/markdown-content.test.tsx`

**Interfaces:**

- Produces: `MarkdownContent(props: { children: string; className?: string }): ReactNode`（`@/components/markdown-content`）
- Consumes: 无

- [ ] **Step 1: 安装依赖并启用 typography 插件**

Run: `pnpm --filter @repo/web add react-markdown remark-gfm remark-breaks && pnpm --filter @repo/web add -D @tailwindcss/typography`

在 `apps/web/src/styles/index.css` 的 `@import "tailwindcss";` 之后一行添加：

```css
@plugin "@tailwindcss/typography";
```

Expected: 仅 `apps/web/package.json`、`pnpm-lock.yaml`、`apps/web/src/styles/index.css` 变化。

- [ ] **Step 2: 编写失败测试**

`apps/web/test/components/markdown-content.test.tsx`：

```tsx
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MarkdownContent } from '@/components/markdown-content'

function render(markdown: string): string {
  return renderToStaticMarkup(<MarkdownContent>{markdown}</MarkdownContent>)
}

describe('MarkdownContent', () => {
  it('支持 GFM 表格、任务列表，并保留单个换行', () => {
    const html = render('**加粗**\n第二行\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n- [x] 已完成')
    expect(html).toContain('<strong>加粗</strong>')
    expect(html).toContain('<br/>')
    expect(html).toContain('<table>')
    expect(html).toContain('type="checkbox"')
  })

  it('不执行原始 HTML 且过滤 javascript: 链接', () => {
    const html = render('<script>alert(1)</script>\n\n[x](javascript:alert(1))')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('href="javascript:')
  })

  it('链接新窗口安全打开，外部图片懒加载且不带 Referer', () => {
    const html = render('[文档](https://example.com) ![图](https://example.com/a.png)')
    expect(html).toContain('href="https://example.com"')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).toContain('alt="图"')
    expect(html).toContain('loading="lazy"')
    expect(html).toContain('referrerpolicy="no-referrer"')
  })

  it('表格包裹横向滚动容器', () => {
    const html = render('| A |\n| - |\n| 1 |')
    expect(html).toContain('overflow-x-auto')
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `pnpm --filter @repo/web test -- test/components/markdown-content.test.tsx`

Expected: FAIL，提示找不到模块 `@/components/markdown-content`。

- [ ] **Step 4: 实现 `MarkdownContent`**

`apps/web/src/components/markdown-content.tsx`：

```tsx
import type { ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import { cn } from '@/lib/utils'

interface MarkdownContentProps {
  children: string
  className?: string
}

const PROSE_CLASS =
  'prose prose-sm max-w-none break-words dark:prose-invert prose-p:leading-relaxed prose-a:text-primary prose-a:underline-offset-4 prose-pre:overflow-x-auto prose-pre:border prose-pre:bg-muted prose-pre:text-foreground prose-img:max-h-96 prose-img:rounded-md'

export function MarkdownContent({ children, className }: MarkdownContentProps): ReactNode {
  return (
    <div className={cn(PROSE_CLASS, className)}>
      <Markdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        components={{
          a: ({ children: linkChildren, href }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {linkChildren}
            </a>
          ),
          img: ({ alt, src }) => (
            <img alt={alt ?? ''} src={src} loading="lazy" referrerPolicy="no-referrer" />
          ),
          table: ({ children: tableChildren }) => (
            <div className="overflow-x-auto">
              <table>{tableChildren}</table>
            </div>
          ),
        }}
      >
        {children}
      </Markdown>
    </div>
  )
}
```

说明：`react-markdown` 默认不解析原始 HTML，默认 `urlTransform` 会移除 `javascript:` 协议，因此无需 `rehype-raw`。

- [ ] **Step 5: 运行测试与静态验证**

Run: `pnpm --filter @repo/web test -- test/components/markdown-content.test.tsx && pnpm --filter @repo/web typecheck && pnpm --filter @repo/web lint && pnpm format:check`

Expected: 4 个用例 PASS，typecheck / lint / format 全部通过。

- [ ] **Step 6: 展示改动并等待审核后提交**

```bash
git add apps/web/package.json pnpm-lock.yaml apps/web/src/styles/index.css apps/web/src/components/markdown-content.tsx apps/web/test/components/markdown-content.test.tsx
git commit -m "feat(web): 新增 Markdown 渲染组件与 typography 样式"
```

---

### Task 2: 描述字段的编辑/预览组件 `TaskDescriptionField`

**Files:**

- Modify: `apps/web/src/features/tasks/task-format.ts`、`apps/web/src/i18n/locales/zh-CN.json`、`apps/web/src/i18n/locales/en-US.json`
- Create: `apps/web/src/features/tasks/components/task-description-field.tsx`
- Test: `apps/web/test/features/tasks/task-description-field.test.tsx`、`apps/web/test/features/tasks/task-format.test.ts`

**Interfaces:**

- Consumes: Task 1 的 `MarkdownContent({ children: string; className?: string }): ReactNode`
- Produces:
  - `hasDescription(value: string | null | undefined): value is string`（`@/features/tasks/task-format`）
  - `TaskDescriptionField(props: TaskDescriptionFieldProps): ReactNode`（`@/features/tasks/components/task-description-field`），其中

    ```ts
    export interface TaskDescriptionFieldProps {
      id: string
      name?: string
      value: string
      onChange: (value: string) => void
      onBlur?: () => void
      ref?: Ref<HTMLTextAreaElement>
    }
    ```

- [ ] **Step 1: 编写失败测试（`hasDescription` 与字段组件）**

`apps/web/test/features/tasks/task-format.test.ts` 追加：

```ts
it('hasDescription 仅对含非空白字符的字符串返回 true', () => {
  expect(hasDescription(null)).toBe(false)
  expect(hasDescription(undefined)).toBe(false)
  expect(hasDescription('')).toBe(false)
  expect(hasDescription('  \n\t ')).toBe(false)
  expect(hasDescription('**内容**')).toBe(true)
})
```

`apps/web/test/features/tasks/task-description-field.test.tsx`：

```tsx
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TaskDescriptionField } from '@/features/tasks/components/task-description-field'
import { changeLanguage } from '@/i18n'

let container: HTMLDivElement
let root: Root

async function renderField(value: string) {
  const onChange = vi.fn()
  await act(async () => {
    root.render(<TaskDescriptionField id="desc" value={value} onChange={onChange} />)
  })
  return onChange
}

function getTab(label: string): HTMLButtonElement {
  const tab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
    (element) => element.textContent === label,
  )
  if (!tab) throw new Error(`tab not found: ${label}`)
  return tab
}

beforeEach(async () => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  await changeLanguage('zh-CN')
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => {
    root.unmount()
  })
  container.remove()
})

describe('TaskDescriptionField', () => {
  it('默认编辑态，切到预览后渲染 Markdown 并隐藏输入框', async () => {
    await renderField('**加粗**\n第二行')
    expect(getTab('编辑').getAttribute('aria-selected')).toBe('true')
    expect(container.querySelector('textarea')).not.toBeNull()

    await act(async () => {
      getTab('预览').click()
    })

    expect(getTab('预览').getAttribute('aria-selected')).toBe('true')
    expect(container.querySelector('#desc-panel-edit')?.hasAttribute('hidden')).toBe(true)
    const previewPanel = container.querySelector('#desc-panel-preview')
    expect(previewPanel?.querySelector('strong')?.textContent).toBe('加粗')
    expect(previewPanel?.innerHTML).toContain('<br')
  })

  it('空内容或纯空白切到预览显示空占位', async () => {
    await renderField('  \n ')
    await act(async () => {
      getTab('预览').click()
    })
    expect(container.querySelector('#desc-panel-preview')?.textContent).toContain(
      '暂无可预览的内容',
    )
  })

  it('切回编辑后输入框重新可见', async () => {
    await renderField('内容')
    await act(async () => {
      getTab('预览').click()
    })
    await act(async () => {
      getTab('编辑').click()
    })
    expect(container.querySelector('#desc-panel-edit')?.hasAttribute('hidden')).toBe(false)
    expect(getTab('编辑').getAttribute('aria-selected')).toBe('true')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/web test -- test/features/tasks/task-description-field.test.tsx test/features/tasks/task-format.test.ts`

Expected: FAIL，提示找不到 `@/features/tasks/components/task-description-field`，且 `hasDescription` 未导出。

- [ ] **Step 3: 新增 i18n 文案**

`apps/web/src/i18n/locales/zh-CN.json` 的 `tasks.form` 内（替换现有 `descriptionPlaceholder` 并新增 3 个 Key）：

```json
"descriptionEdit": "编辑",
"descriptionPreview": "预览",
"descriptionPreviewEmpty": "暂无可预览的内容",
"descriptionPlaceholder": "输入任务描述（可选），支持 Markdown 语法"
```

`apps/web/src/i18n/locales/en-US.json` 的 `tasks.form` 内：

```json
"descriptionEdit": "Edit",
"descriptionPreview": "Preview",
"descriptionPreviewEmpty": "Nothing to preview",
"descriptionPlaceholder": "Enter task description (optional), Markdown supported"
```

- [ ] **Step 4: 实现 `hasDescription`**

`apps/web/src/features/tasks/task-format.ts` 追加：

```ts
export function hasDescription(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim() !== ''
}
```

- [ ] **Step 5: 实现 `TaskDescriptionField`**

`apps/web/src/features/tasks/components/task-description-field.tsx`：

```tsx
import { type ReactNode, type Ref, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MarkdownContent } from '@/components/markdown-content'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { TranslationKey } from '@/i18n'
import { cn } from '@/lib/utils'
import { hasDescription } from '../task-format'

type DescriptionMode = 'edit' | 'preview'

export interface TaskDescriptionFieldProps {
  id: string
  name?: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  ref?: Ref<HTMLTextAreaElement>
}

const MODE_TABS: readonly { mode: DescriptionMode; labelKey: TranslationKey }[] = [
  { mode: 'edit', labelKey: 'tasks.form.descriptionEdit' },
  { mode: 'preview', labelKey: 'tasks.form.descriptionPreview' },
]

export function TaskDescriptionField({
  id,
  name,
  value,
  onChange,
  onBlur,
  ref,
}: TaskDescriptionFieldProps): ReactNode {
  const { t } = useTranslation()
  const [mode, setMode] = useState<DescriptionMode>('edit')

  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{t('tasks.form.description')}</Label>
        <div
          role="tablist"
          aria-label={t('tasks.form.description')}
          className="inline-flex rounded-md bg-muted p-0.5"
        >
          {MODE_TABS.map((tab) => (
            <button
              key={tab.mode}
              type="button"
              role="tab"
              id={`${id}-tab-${tab.mode}`}
              aria-selected={mode === tab.mode}
              aria-controls={`${id}-panel-${tab.mode}`}
              onClick={() => setMode(tab.mode)}
              className={cn(
                'rounded-sm px-2 py-0.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                mode === tab.mode
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t(tab.labelKey)}
            </button>
          ))}
        </div>
      </div>

      <div
        id={`${id}-panel-edit`}
        role="tabpanel"
        aria-labelledby={`${id}-tab-edit`}
        hidden={mode !== 'edit'}
      >
        <Textarea
          ref={ref}
          id={id}
          name={name}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          rows={4}
          placeholder={t('tasks.form.descriptionPlaceholder')}
        />
      </div>

      {mode === 'preview' ? (
        <div
          id={`${id}-panel-preview`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-preview`}
          className="min-h-20 rounded-md border border-input bg-background px-3 py-2"
        >
          {hasDescription(value) ? (
            <MarkdownContent>{value}</MarkdownContent>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('tasks.form.descriptionPreviewEmpty')}
            </p>
          )}
        </div>
      ) : null}
    </div>
  )
}
```

说明：编辑面板使用 `hidden` 属性而不是卸载输入框，保证在预览态下 `textarea` 仍挂载在表单中；组件放在 `DialogContent` 内，弹窗关闭即卸载，重新打开时 Tab 自然回到「编辑」。

- [ ] **Step 6: 运行测试与静态验证**

Run: `pnpm --filter @repo/web test -- test/features/tasks/task-description-field.test.tsx test/features/tasks/task-format.test.ts test/i18n/locales.test.ts && pnpm --filter @repo/web typecheck && pnpm --filter @repo/web lint && pnpm format:check`

Expected: 全部 PASS，locale Key 一致性测试通过。

- [ ] **Step 7: 展示改动并等待审核后提交**

```bash
git add apps/web/src/features/tasks/task-format.ts apps/web/src/features/tasks/components/task-description-field.tsx apps/web/src/i18n/locales/zh-CN.json apps/web/src/i18n/locales/en-US.json apps/web/test/features/tasks/task-description-field.test.tsx apps/web/test/features/tasks/task-format.test.ts
git commit -m "feat(web): 任务描述字段支持编辑与 Markdown 预览"
```

---

### Task 3: 任务表单弹窗接入编辑/预览字段

**Files:**

- Modify: `apps/web/src/features/tasks/components/task-form-dialog.tsx:26`（移除 `Textarea` 引入，新增字段组件引入）、`apps/web/src/features/tasks/components/task-form-dialog.tsx:154-167`（描述字段）
- Test: `apps/web/test/features/tasks/task-form.test.ts`（追加描述原样提交的回归用例）

**Interfaces:**

- Consumes: Task 2 的 `TaskDescriptionField`（`id`、`name`、`value`、`onChange`、`onBlur`、`ref`）与 `TaskFormValues.description: string`
- Produces: 无对外新接口

- [ ] **Step 1: 追加回归测试**

`apps/web/test/features/tasks/task-form.test.ts` 追加：

```ts
it('描述原样保留 Markdown 语法与多行内容，空描述归一为 null', () => {
  const markdown = '## 步骤\n\n- [ ] 第一步\n- **注意** 缩进'
  expect(
    toCreateTaskInput({ ...emptyTaskFormValues, title: 'T', description: markdown }).description,
  ).toBe(markdown)
  expect(
    toCreateTaskInput({ ...emptyTaskFormValues, title: 'T', description: '  \n ' }).description,
  ).toBeNull()
})
```

Run: `pnpm --filter @repo/web test -- test/features/tasks/task-form.test.ts`

Expected: PASS（校验与归一化逻辑未改动，此用例用于防止接入时意外改写 Markdown）。

- [ ] **Step 2: 用 `Controller` + `TaskDescriptionField` 替换原描述字段**

`apps/web/src/features/tasks/components/task-form-dialog.tsx`：

1. 删除 `import { Textarea } from '@/components/ui/textarea'`；
2. 新增 `import { TaskDescriptionField } from './task-description-field'`；
3. 将原「描述」块（`Label` + `Textarea` + 错误文案）替换为：

```tsx
;<div className="grid gap-2">
  <Controller
    control={control}
    name="description"
    render={({ field }) => (
      <TaskDescriptionField
        id="task-form-description"
        name={field.name}
        value={field.value}
        onChange={field.onChange}
        onBlur={field.onBlur}
        ref={field.ref}
      />
    )}
  />
  {errors.description?.message ? (
    <p className="text-xs text-destructive" role="alert">
      {translateKey(errors.description.message)}
    </p>
  ) : null}
</div>
```

说明：错误提示保留在弹窗层、位于字段组件外部，因此处于「预览」Tab 时仍可见；`Textarea` 通过 `hidden` 面板保持挂载，RHF 的 `field.ref` 与值注册不受影响。

- [ ] **Step 3: 运行测试与静态验证**

Run: `pnpm --filter @repo/web test -- test/features/tasks/task-form.test.ts test/features/tasks/task-description-field.test.tsx && pnpm --filter @repo/web typecheck && pnpm --filter @repo/web lint && pnpm format:check`

Expected: 全部 PASS。

- [ ] **Step 4: 展示改动并等待审核后提交**

```bash
git add apps/web/src/features/tasks/components/task-form-dialog.tsx apps/web/test/features/tasks/task-form.test.ts
git commit -m "feat(web): 任务表单描述字段支持编辑与预览切换"
```

---

### Task 4: 任务详情页渲染 Markdown

**Files:**

- Modify: `apps/web/src/routes/_auth/tasks/$taskId.tsx:17`（`task-format` 引入增加 `hasDescription`）、`apps/web/src/routes/_auth/tasks/$taskId.tsx:113-120`（描述展示块）

**Interfaces:**

- Consumes: Task 1 的 `MarkdownContent`、Task 2 的 `hasDescription(value: string | null | undefined): value is string`

- [ ] **Step 1: 替换详情页描述展示**

`apps/web/src/routes/_auth/tasks/$taskId.tsx`：

1. 新增 `import { MarkdownContent } from '@/components/markdown-content'`；
2. 从 `@/features/tasks/task-format` 现有引入中追加 `hasDescription`；
3. 将描述块替换为：

```tsx
;<div className="space-y-2">
  <h2 className="text-sm font-medium text-muted-foreground">{t('tasks.detail.description')}</h2>
  {hasDescription(task.description) ? (
    <MarkdownContent className="text-sm">{task.description}</MarkdownContent>
  ) : (
    <p className="text-sm">{t('tasks.detail.noDescription')}</p>
  )}
</div>
```

- [ ] **Step 2: 全量验证与构建**

Run: `pnpm --filter @repo/web test && pnpm --filter @repo/web typecheck && pnpm --filter @repo/web lint && pnpm format:check && pnpm --filter @repo/web build`

Expected: 前端全部测试 PASS，typecheck / lint / format 通过，`vite build` 成功（验证 `@plugin "@tailwindcss/typography"` 可正常编译）。

- [ ] **Step 3: 手工冒烟（启动 `pnpm --filter @repo/web dev`）**

- 新建任务：描述输入 `## 标题`、`**加粗**`、`- [ ] 待办`、表格、代码块，切到「预览」渲染正确；保存后详情页与预览一致。
- 编辑一条存量纯文本多行描述（单换行），「预览」与详情页均保留换行。
- 描述留空或仅空白：预览显示「暂无可预览的内容」，保存后详情页显示「暂无描述」。
- 处于「预览」Tab 时直接点击保存：描述内容不丢失；输入超过 5000 字符保存时错误提示仍可见。
- 暗色模式下标题、链接、行内代码、代码块、表格可读；宽表格/长代码块不撑破卡片。

- [ ] **Step 4: 展示改动并等待审核后提交**

```bash
git add apps/web/src/routes/_auth/tasks/\$taskId.tsx
git commit -m "feat(web): 任务详情页以 Markdown 渲染描述"
```

---

## Self-Review 备注

- 需求覆盖：库选型（Task 1）、编辑/预览（Task 2/3）、详情页渲染（Task 4）、存量纯文本兼容（`remark-breaks` + `hasDescription`）、i18n 双语（Task 2）、测试覆盖（Task 1/2/3）。
- 未改动：后端与数据库、共享 Schema、AI 聊天现有的 `streamdown` 用法、`routeTree.gen.ts`。
