# 前端微交互动效 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在不改变现有业务语义和接口的前提下，为前端补充克制的微交互动效：通知到达图标与数字变化、按钮点击反馈与图标按钮悬浮反馈、列表卡片与动态条目的出现/消失动效。

**Architecture:** 在 `apps/web` 引入 `motion`，通过 `MotionConfig reducedMotion="user"` 统一尊重系统「减少动态效果」偏好；`lib/motion.ts` 提供统一缓动与列表项 variants，列表通过 `AnimatePresence` + `motion` 包装卡片与条目；通知铃铛通过 `notification-realtime` 新增的到达信号触发器与 `AnimatedNumber` 实现图标抖动和数字滚动；按钮反馈用 `buttonVariants` 的 `motion-safe:` CSS transform 统一覆盖 `Button` 与样式化成按钮的 `Link`（普通按钮仅点击/按压反馈，图标按钮额外有悬浮反馈）。

**Tech Stack:** React 19、`motion`（`motion/react`）、Tailwind CSS v4、TanStack Query/Router、Vitest、Biome。

**Spec:** `PROJECT_SPEC.md` 的 P8.6 已完成范围 + 本次用户需求（P9 之前的前端动效增强）

## Global Constraints

- 只允许新增白名单依赖 `motion`，通过 `pnpm --filter @repo/web add motion` 安装；禁止引入其它动画库。
- TypeScript `strict: true`，禁止 `any`。
- 本次不改后端接口、数据库、认证与 P9 部署配置；仅修改 `apps/web` 与对应前端测试。
- 必须尊重 `prefers-reduced-motion: reduce`：motion 动画由 `MotionConfig reducedMotion="user"` 降级；按钮 CSS 反馈使用 `motion-safe:` 变体；通知铃铛的 `controls.start` 在 `useReducedMotion()` 为 true 时跳过。
- 动效保持克制：列表项位移动画最多 `8px`，时长 `140–220ms`；普通按钮仅在点击/按压时缩放 `0.97`，不在悬浮时缩放；图标按钮额外在悬浮时缩放 `1.05`；不使用大幅旋转、弹跳或长时延。
- 不改变现有 DOM 语义、可访问名称、表单提交逻辑、测试 id 与布局尺寸；不允许加载态/空态/错误态因动效发生布局偏移。
- 每个任务完成后运行对应前端测试与 `pnpm --filter @repo/web typecheck`、`pnpm lint`、`pnpm format:check`；**先展示改动，待用户审核确认后再执行 Commit**（不自行提交）。
- 不手改 `apps/web/src/routeTree.gen.ts`。

## Review Focus

- 系统开启「减少动态效果」时：通知铃铛不应抖动，数字/卡片位移应被禁用或退化为静态透明度变化，按钮与图标按钮的 hover/active 均不应缩放。
- 普通按钮（含样式化为按钮的 `Link`）悬浮时不应缩放，仅在点击/按压时缩放；图标按钮（主题、语言、通知铃铛、移除成员、弹窗关闭等）悬浮时应缩放到 `1.05`。
- 通知铃铛在首次加载、标记已读导致未读数减少时不应误触发到达抖动；只有收到新的 `notification:new` 或未读数增加时触发。
- 快速连续切换筛选/分页或连续新增/删除时，`AnimatePresence` 中的卡片必须正常完成退出且不卡住、不重复、不造成明显列表高度跳动。
- 列表首次加载和 `keepPreviousData` 刷新期间，进出场动画不应遮挡点击、破坏 `space-y` 间距或引入滚动条跳动。
- 深色模式与 `Button` 样式化 `Link` 上，按钮缩放与卡片动效不得影响可读性、对比度与对齐。

---

## 文件结构总览

**`apps/web`**

- 新增 `src/lib/motion.ts`：统一缓动、列表项 variants。
- 新增 `src/components/animated-number.tsx`：数字变化滚动组件。
- 修改 `src/main.tsx`：包裹 `MotionConfig`。
- 修改 `src/components/ui/button.tsx`、`src/components/ui/dialog.tsx`：普通按钮点击反馈与图标按钮悬浮反馈。
- 修改 `src/features/notifications/notification-realtime.ts`：新增通知到达信号 store。
- 修改 `src/features/notifications/components/notification-bell.tsx`：铃铛抖动、徽标弹出与数字滚动。
- 修改 `src/features/tasks/components/task-card.tsx`、`src/features/projects/components/project-card.tsx`、`src/features/notifications/components/notification-list-item.tsx`：卡片进出场包装。
- 修改 `src/routes/_auth/tasks/index.tsx`、`src/routes/_auth/projects/index.tsx`、`src/routes/_auth/notifications.tsx`、`src/routes/_auth/projects/$projectId.tsx`：列表 `AnimatePresence`。
- 修改 `src/features/comments/components/task-comments.tsx`、`src/features/activities/components/activity-list.tsx`、`src/features/projects/components/project-members-panel.tsx`：详情页动态条目进出场。
- 测试：新增 `test/lib/motion.test.ts`、`test/components/button.test.ts`；修改 `test/features/notifications/notification-realtime.test.ts`。

---

### Task 1: 引入 motion 与全局动效基线

**Files:**

- Modify: `apps/web/package.json`、`pnpm-lock.yaml`、`apps/web/src/main.tsx`
- Create: `apps/web/src/lib/motion.ts`
- Test: `apps/web/test/lib/motion.test.ts`

**Interfaces:**

- Consumes: `motion/react` 的 `MotionConfig`、`Transition`、`Variants`。
- Produces:
  - `MOTION_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1]`
  - `listItemVariants: Variants`，包含 `hidden`（`opacity: 0, y: 8`）、`visible`（`opacity: 1, y: 0`，`duration: 0.18`）、`exit`（`opacity: 0, y: -8`，`duration: 0.14`）
  - `main.tsx` 在 `QueryClientProvider` 外层包裹 `<MotionConfig reducedMotion="user">`

- [ ] **Step 1: 安装 motion**

Run: `pnpm --filter @repo/web add motion`
Expected: 仅 `apps/web/package.json` 与 `pnpm-lock.yaml` 变化。

- [ ] **Step 2: 编写动效基线测试（先失败）**

`apps/web/test/lib/motion.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { listItemVariants, MOTION_EASE } from '@/lib/motion'

describe('motion presets', () => {
  it('列表项包含进入与退出状态且使用统一缓动', () => {
    expect(MOTION_EASE).toEqual([0.22, 1, 0.36, 1])
    expect(listItemVariants.hidden).toMatchObject({ opacity: 0, y: 8 })
    expect(listItemVariants.visible).toMatchObject({ opacity: 1, y: 0 })
    expect(listItemVariants.exit).toMatchObject({ opacity: 0, y: -8 })
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `pnpm --filter @repo/web test -- test/lib/motion.test.ts`
Expected: FAIL，提示找不到 `@/lib/motion`。

- [ ] **Step 4: 实现 `lib/motion.ts` 并在入口包裹 `MotionConfig`**

`apps/web/src/lib/motion.ts`：

```ts
import type { Transition, Variants } from 'motion/react'

export const MOTION_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1]

const listItemTransition: Transition = { duration: 0.18, ease: MOTION_EASE }
const listItemExitTransition: Transition = { duration: 0.14, ease: MOTION_EASE }

export const listItemVariants: Variants = {
  hidden: { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0, transition: listItemTransition },
  exit: { opacity: 0, y: -8, transition: listItemExitTransition },
}
```

`apps/web/src/main.tsx` 引入 `MotionConfig`，将现有 `<QueryClientProvider>` 整棵子树包在 `<MotionConfig reducedMotion="user">` 内。

- [ ] **Step 5: 运行测试与静态验证**

Run: `pnpm --filter @repo/web test -- test/lib/motion.test.ts && pnpm --filter @repo/web typecheck && pnpm lint && pnpm format:check`
Expected: PASS。

- [ ] **Step 6: 展示改动并等待审核后提交**

```bash
git add apps/web/package.json pnpm-lock.yaml apps/web/src/lib/motion.ts apps/web/src/main.tsx apps/web/test/lib/motion.test.ts
git commit -m "feat: 引入 motion 并建立前端动效基线"
```

---

### Task 2: 按钮点击反馈与图标按钮悬浮反馈

**Files:**

- Modify: `apps/web/src/components/ui/button.tsx`、`apps/web/src/components/ui/dialog.tsx`
- Test: `apps/web/test/components/button.test.ts`

**Interfaces:**

- Consumes: Task 1 的依赖安装。
- Produces:
  - `buttonVariants` 基类包含 `motion-safe:active:scale-[0.97]` 与 transform 过渡，普通按钮不包含悬浮缩放。
  - `buttonVariants({ size: 'icon' })` 额外包含 `motion-safe:hover:scale-105`。
  - 弹窗关闭图标按钮（`DialogPrimitive.Close`）补充 `motion-safe:hover:scale-105` 与 `motion-safe:active:scale-[0.97]`。
  - `Button` 与样式化为按钮的 `Link` 共用同一套反馈：普通按钮仅点击/按压，图标按钮悬浮 + 点击均有反馈。

- [ ] **Step 1: 编写按钮反馈测试（先失败）**

`apps/web/test/components/button.test.ts`：

```ts
import { describe, expect, it } from 'vitest'
import { buttonVariants } from '@/components/ui/button'

describe('buttonVariants', () => {
  it('普通按钮仅点击时缩放，图标按钮额外有悬浮反馈', () => {
    const classes = buttonVariants()
    expect(classes).not.toContain('hover:scale')
    expect(classes).toContain('motion-safe:active:scale-[0.97]')
    expect(classes).toContain('transition-[color,background-color,border-color,opacity,transform]')

    const iconClasses = buttonVariants({ size: 'icon' })
    expect(iconClasses).toContain('motion-safe:hover:scale-105')
    expect(iconClasses).toContain('motion-safe:active:scale-[0.97]')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/web test -- test/components/button.test.ts`
Expected: FAIL，缺失新增类名。

- [ ] **Step 3: 调整 `buttonVariants` 与弹窗关闭按钮**

`apps/web/src/components/ui/button.tsx` 基类：将 `transition-colors` 替换为明确 transition 属性列表，仅追加 active 缩放：

```ts
'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-[color,background-color,border-color,opacity,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 motion-safe:active:scale-[0.97]'
```

`size.icon` 改为追加 `motion-safe:hover:scale-105`：

```ts
icon: 'size-9 motion-safe:hover:scale-105',
```

`Button` 组件本身保持原生 `<button>`，不改动 props 与 `type` 默认值；`buttonVariants` 的样式化 `Link` 自动获得相同反馈（`size="icon"` 的 `Link` 同样具备悬浮反馈）。`apps/web/src/components/ui/dialog.tsx` 的关闭按钮在现有 className 中补充 `transform` 过渡（`transition-[opacity,transform] duration-150`）、`motion-safe:hover:scale-105`、`motion-safe:active:scale-[0.97]`，保留原有 `top-4 right-4` 定位与图标尺寸。

- [ ] **Step 4: 运行测试与静态验证**

Run: `pnpm --filter @repo/web test -- test/components/button.test.ts && pnpm --filter @repo/web typecheck && pnpm lint && pnpm format:check`
Expected: PASS。

- [ ] **Step 5: 展示改动并等待审核后提交**

```bash
git add apps/web/src/components/ui/button.tsx apps/web/src/components/ui/dialog.tsx apps/web/test/components/button.test.ts
git commit -m "feat: 按钮支持点击反馈与图标按钮悬浮反馈"
```

---

### Task 3: 通知到达图标抖动与未读数滚动

**Files:**

- Modify: `apps/web/src/features/notifications/notification-realtime.ts`
- Modify: `apps/web/src/features/notifications/components/notification-bell.tsx`
- Create: `apps/web/src/components/animated-number.tsx`
- Test: `apps/web/test/features/notifications/notification-realtime.test.ts`

**Interfaces:**

- Consumes: Task 1 的 `MOTION_EASE`、`MotionConfig`，Task 2 的 `buttonVariants` 图标按钮反馈；现有 `NOTIFICATION_REALTIME_EVENT` 与 `notificationDtoSchema`。
- Produces:
  - `getNotificationArrivalSnapshot(): number`
  - `subscribeNotificationArrival(listener: () => void): () => void`
  - `useNotificationArrivalVersion(): number`
  - `AnimatedNumber({ value: number | string, className?: string })`
  - 合法 `notification:new` 到达时：到达版本号 +1、铃铛图标抖动、徽标缩放反馈；未读数变化时数字垂直滚动。

- [ ] **Step 1: 编写到达信号测试（先失败）**

在 `apps/web/test/features/notifications/notification-realtime.test.ts` 补充导入 `getNotificationArrivalSnapshot`、`subscribeNotificationArrival`，并新增测试：

```ts
it('合法通知事件递增到达序号并通知订阅者，非法负载与清理后不触发', () => {
  const socket = sockets[0] ?? (ioMock() as (typeof sockets)[number])
  const queryClient = createQueryClient()
  const cleanup = attachNotificationRealtimeHandlers(
    socket as unknown as Parameters<typeof attachNotificationRealtimeHandlers>[0],
    queryClient,
    vi.fn(),
  )
  const before = getNotificationArrivalSnapshot()
  const listener = vi.fn()
  const unsubscribe = subscribeNotificationArrival(listener)

  socket.emitLocal('notification:new', validPayload)
  expect(getNotificationArrivalSnapshot()).toBe(before + 1)
  expect(listener).toHaveBeenCalledTimes(1)

  socket.emitLocal('notification:new', { id: 1 })
  expect(getNotificationArrivalSnapshot()).toBe(before + 1)
  expect(listener).toHaveBeenCalledTimes(1)

  unsubscribe()
  cleanup()
  socket.emitLocal('notification:new', validPayload)
  expect(getNotificationArrivalSnapshot()).toBe(before + 1)
  expect(listener).toHaveBeenCalledTimes(1)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/web test -- test/features/notifications/notification-realtime.test.ts`
Expected: FAIL，缺少 `getNotificationArrivalSnapshot` / `subscribeNotificationArrival` 导出。

- [ ] **Step 3: 实现到达信号 store**

在 `notification-realtime.ts` 增加模块级状态与导出：

```ts
let arrivalVersion = 0
const arrivalListeners = new Set<() => void>()

function publishNotificationArrival(): void {
  arrivalVersion += 1
  for (const listener of arrivalListeners) listener()
}

export function getNotificationArrivalSnapshot(): number {
  return arrivalVersion
}

export function subscribeNotificationArrival(listener: () => void): () => void {
  arrivalListeners.add(listener)
  return () => {
    arrivalListeners.delete(listener)
  }
}

export function useNotificationArrivalVersion(): number {
  return useSyncExternalStore(
    subscribeNotificationArrival,
    getNotificationArrivalSnapshot,
    () => 0,
  )
}
```

在 `attachNotificationRealtimeHandlers` 的 `handleNotification` 中，确认 `notificationDtoSchema.safeParse(payload).success` 后先调用 `publishNotificationArrival()`，再执行 `void invalidateNotificationQueries(queryClient)`。

- [ ] **Step 4: 实现 `AnimatedNumber`**

`apps/web/src/components/animated-number.tsx`：

```tsx
import { AnimatePresence, motion } from 'motion/react'
import { MOTION_EASE } from '@/lib/motion'
import { cn } from '@/lib/utils'

interface AnimatedNumberProps {
  value: number | string
  className?: string
}

export function AnimatedNumber({ value, className }: AnimatedNumberProps) {
  const display = String(value)
  return (
    <span className={cn('inline-flex overflow-hidden', className)}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={display}
          initial={{ y: 8, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -8, opacity: 0 }}
          transition={{ duration: 0.15, ease: MOTION_EASE }}
          className="inline-flex"
        >
          {display}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}
```

- [ ] **Step 5: 改造 `NotificationBell`**

`notification-bell.tsx` 使用 `useNotificationArrivalVersion()`、`useReducedMotion()` 与 `useAnimationControls()`：

- 用 ref 记录上次的 `arrivalVersion` 与 `count`；在 `useEffect` 中判断 `arrived = arrivalVersion !== prevArrival` 与 `increased = count > prevCount`。
- 首次渲染、未读数不变或减少时不触发；`shouldReduceMotion` 为 true 时直接返回。
- 触发时启动铃铛图标关键帧 `rotate: [0, -12, 10, -8, 6, 0]`（`duration: 0.55`）与徽标 `scale: [1, 1.25, 1]`（`duration: 0.3`）；仅未读数增加、未收到实时到达事件时使用更短的关键帧 `[0, -8, 8, 0]`。
- 通知铃铛作为图标按钮，链接 className 改为复用 `buttonVariants({ variant: 'ghost', size: 'icon' })` 并追加 `relative`，从而获得图标按钮的悬浮缩放与按压反馈；铃铛图标包裹 `<motion.span animate={bellControls} className="inline-flex">`。
- 徽标使用 `<AnimatePresence initial={false}>` 包裹 `count > 0` 的 `motion.span`，进入/退出 `scale` + `opacity`；数字部分使用 `<AnimatedNumber value={count > 99 ? '99+' : count} />`。

- [ ] **Step 6: 运行测试与静态验证**

Run: `pnpm --filter @repo/web test -- test/features/notifications/notification-realtime.test.ts && pnpm --filter @repo/web typecheck && pnpm lint && pnpm format:check`
Expected: PASS。

- [ ] **Step 7: 展示改动并等待审核后提交**

```bash
git add apps/web/src/features/notifications/notification-realtime.ts apps/web/src/features/notifications/components/notification-bell.tsx apps/web/src/components/animated-number.tsx apps/web/test/features/notifications/notification-realtime.test.ts
git commit -m "feat: 通知到达图标与未读数动效"
```

---

### Task 4: 列表卡片进出场动效

**Files:**

- Modify: `apps/web/src/features/tasks/components/task-card.tsx`
- Modify: `apps/web/src/features/projects/components/project-card.tsx`
- Modify: `apps/web/src/features/notifications/components/notification-list-item.tsx`
- Modify: `apps/web/src/routes/_auth/tasks/index.tsx`
- Modify: `apps/web/src/routes/_auth/projects/index.tsx`
- Modify: `apps/web/src/routes/_auth/notifications.tsx`
- Modify: `apps/web/src/routes/_auth/projects/$projectId.tsx`

**Interfaces:**

- Consumes: Task 1 的 `listItemVariants`、`AnimatePresence`、`motion`。
- Produces: `TaskCard`、`ProjectCard`、`NotificationListItem` 根节点为带 `layout="position"` 的 `motion.div`；各列表渲染使用 `AnimatePresence mode="popLayout"`，列表项新增、筛选/分页切换、删除或标记已读隐藏时具备淡入上移与淡出上移动效。

- [ ] **Step 1: 包装卡片根节点**

三个卡片组件分别引入 `motion` 与 `listItemVariants`，根节点改为：

```tsx
<motion.div
  layout="position"
  variants={listItemVariants}
  initial="hidden"
  animate="visible"
  exit="exit"
>
  <Card ...>...</Card>
</motion.div>
```

- `TaskCard`：包裹现有 `<Card>`。
- `ProjectCard`：包裹现有 `<Card>`。
- `NotificationListItem`：包裹现有 `<Card className="p-0">`。

- [ ] **Step 2: 在列表处接入 `AnimatePresence`**

在以下映射外层加入 `<AnimatePresence mode="popLayout">...</AnimatePresence>`，保留原有容器 `className` 与 `key`：

- `routes/_auth/tasks/index.tsx`：`items.map((task) => <TaskCard key={task.id} task={task} />)`
- `routes/_auth/projects/index.tsx`：`items.map((project) => <ProjectCard key={project.id} project={project} />)`
- `routes/_auth/notifications.tsx`：`items.map((notification) => <NotificationListItem key={notification.id} ... />)`
- `routes/_auth/projects/$projectId.tsx`：项目详情内的 `tasks.map((task) => <TaskCard key={task.id} task={task} />)`

容器 `space-y-3`、`isFetching && 'opacity-60 transition-opacity'` 保持不变；不改变列表项顺序、分页与查询逻辑。

- [ ] **Step 3: 类型检查与静态验证**

Run: `pnpm --filter @repo/web typecheck && pnpm --filter @repo/web test && pnpm lint && pnpm format:check`
Expected: PASS。

- [ ] **Step 4: 展示改动并等待审核后提交**

```bash
git add apps/web/src/features/tasks/components/task-card.tsx apps/web/src/features/projects/components/project-card.tsx apps/web/src/features/notifications/components/notification-list-item.tsx apps/web/src/routes/_auth/tasks/index.tsx apps/web/src/routes/_auth/projects/index.tsx apps/web/src/routes/_auth/notifications.tsx 'apps/web/src/routes/_auth/projects/$projectId.tsx'
git commit -m "feat: 列表卡片支持进出场动效"
```

---

### Task 5: 详情页动态条目进出场动效

**Files:**

- Modify: `apps/web/src/features/comments/components/task-comments.tsx`
- Modify: `apps/web/src/features/activities/components/activity-list.tsx`
- Modify: `apps/web/src/features/projects/components/project-members-panel.tsx`

**Interfaces:**

- Consumes: Task 1 的 `listItemVariants`、`AnimatePresence`、`motion`。
- Produces:
  - 评论 `<li>`、活动 `<li>`、项目成员 `<li>` 改为 `motion.li`，使用 `layout="position"` 与 `listItemVariants`。
  - 三个 `<ul>` 内部子项由 `<AnimatePresence mode="popLayout">` 包裹；新评论/新活动/新成员出现与成员移除时具备进出场动效。

- [ ] **Step 1: 评论列表接入动效**

`task-comments.tsx` 引入 `AnimatePresence`、`motion`、`listItemVariants`；`<ul className="space-y-3">` 内映射的 `<li>` 改为 `<motion.li key={comment.id} layout="position" variants={listItemVariants} initial="hidden" animate="visible" exit="exit" ...>`，并用 `<AnimatePresence mode="popLayout">` 包裹映射结果。分页、提交、刷新逻辑不变。

- [ ] **Step 2: 活动列表接入动效**

`activity-list.tsx` 引入 `AnimatePresence`、`motion`、`listItemVariants`；`<ul className="space-y-3">` 内改为：

```tsx
<AnimatePresence mode="popLayout">
  {activities.map((activity) => (
    <motion.li
      key={activity.id}
      layout="position"
      variants={listItemVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      className="flex flex-wrap items-start justify-between gap-2 text-sm"
    >
      ...
    </motion.li>
  ))}
</AnimatePresence>
```

- [ ] **Step 3: 项目成员列表接入动效**

`project-members-panel.tsx` 引入 `AnimatePresence`、`motion`、`listItemVariants`；`<ul className="divide-y rounded-md border">` 内的成员 `<li>` 改为 `motion.li`（保留 `key={member.userId}` 与原有 `className`），并用 `<AnimatePresence mode="popLayout">` 包裹映射结果。添加/移除成员与错误态逻辑不变。

- [ ] **Step 4: 类型检查与静态验证**

Run: `pnpm --filter @repo/web typecheck && pnpm --filter @repo/web test && pnpm lint && pnpm format:check`
Expected: PASS。

- [ ] **Step 5: 展示改动并等待审核后提交**

```bash
git add apps/web/src/features/comments/components/task-comments.tsx apps/web/src/features/activities/components/activity-list.tsx apps/web/src/features/projects/components/project-members-panel.tsx
git commit -m "feat: 详情页动态条目支持进出场动效"
```

---

### Task 6: 全量验收与浏览器冒烟

**Files:**

- Test: 全仓库命令 + 本地端到端冒烟

**Interfaces:**

- Consumes: Task 1–Task 5 全部产物。
- Produces: 动效验收结果与可提交状态；不新增接口或数据变更。

- [ ] **Step 1: 运行全量质量检查**

Run: `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build`
Expected: 全部 PASS。

- [ ] **Step 2: 本地浏览器冒烟**

启动或复用 `pnpm dev`，在浅色与深色主题下人工验证：

- 登录页、任务页、项目页、通知页、设置页的普通按钮（含样式化为按钮的 `Link`）悬浮时保持稳定、点击/按压时有缩放反馈；主题、语言、通知铃铛、移除成员、弹窗关闭等图标按钮悬浮与点击均有反馈，无布局抖动。
- 任务列表筛选/搜索/排序/分页切换时卡片淡出/淡入，`space-y-3` 间距与滚动位置正常。
- 使用两个账号触发任务分配或评论，通知到达时铃铛图标抖动、未读数徽标弹出且数字垂直滚动；标记已读使未读数减少时不误触发抖动。
- 通知页切换「仅未读」、全部已读时卡片退出正常；任务详情发表评论、项目详情添加/移除成员、活动记录新增时对应条目出现和消失动画正常。
- 浏览器开启「减少动态效果」（`prefers-reduced-motion: reduce`）后，按钮不缩放、铃铛不抖动、列表不位移，基本内容仍可正常使用。

- [ ] **Step 3: 展示验收结果**

无需提交额外代码；若冒烟发现问题，按性质修复后补充对应任务测试与提交。等待用户确认后再进入 P9。
