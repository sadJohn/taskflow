# TaskFlow 开发路线图

> 一个用于实践现代后端工程、数据库设计、分布式系统与全栈开发的任务管理项目。
>
> 开发策略：先完成可运行的 MVP，再逐步完善工程质量、系统可靠性与高级功能。
>
> 当前阶段：P9 部署与生产环境已完成 → 下一阶段 P10 — 高级功能与性能优化（P7 贯穿所有阶段）。
>
> 最后更新：2027-01-02

---

## 目录

- [1. 项目目标](#1-项目目标)
- [2. 技术栈](#2-技术栈)
- [3. 开发原则](#3-开发原则)
- [4. 阶段总览](#4-阶段总览)
- [5. P0：项目初始化与基础设施](#5-p0项目初始化与基础设施)
- [6. P1.1：数据库基础设施](#6-p11数据库基础设施)
- [7. P1.2：身份认证](#7-p12身份认证)
- [8. P1.3：请求上下文与接口基础设施](#8-p13请求上下文与接口基础设施)
- [9. P2：任务管理核心功能](#9-p2任务管理核心功能)
- [10. P3：项目与协作功能](#10-p3项目与协作功能)
- [11. P4：Redis 与缓存](#11-p4redis-与缓存)
- [12. P5：异步任务与消息处理](#12-p5异步任务与消息处理)
- [12.5 P5.5：通知中心（P6 前置）](#125-p55通知中心p6-前置)
- [13. P6：可靠性与并发控制](#13-p6可靠性与并发控制)
- [14. P7：测试与质量保障](#14-p7测试与质量保障)
- [15. P8：前端应用](#15-p8前端应用)
- [15.5 P8.6：用户设置、第三方登录与深色模式](#155-p86用户设置第三方登录与深色模式)
- [16. P9：部署与生产环境](#16-p9部署与生产环境)
- [17. P10：高级功能与性能优化](#17-p10高级功能与性能优化)
- [18. 数据库设计规划](#18-数据库设计规划)
- [19. API 设计约定](#19-api-设计约定)
- [20. GitHub Labels 规划](#20-github-labels-规划)
- [21. 开发与提交规范](#21-开发与提交规范)
- [22. 项目完成标准](#22-项目完成标准)
- [23. 当前开发进度与下一步](#23-当前开发进度与下一步)
- [24. 最终开发策略](#24-最终开发策略)

---

# 1. 项目目标

## 1.1 项目定位

TaskFlow 是一个以任务管理为核心的全栈应用，同时作为现代后端工程的实践项目。

开发过程中不只关注功能能否运行，还需要逐步掌握：

- 模块化后端架构。
- 数据库建模与 SQL 查询。
- 事务与并发控制。
- 身份认证与权限管理。
- API 设计与输入验证。
- 缓存设计与缓存一致性。
- 异步任务与消息处理。
- 幂等性、重试与故障恢复。
- 自动化测试。
- 日志、监控与可观测性。
- 容器化部署与生产环境运维。

项目应尽量避免为了学习某个技术而孤立地添加功能。每项技术都应该解决项目中真实存在的问题。

## 1.2 第一阶段：MVP

MVP（最小可行产品）需要支持以下核心流程：

1. 用户注册和登录。
2. 用户管理自己的任务。
3. 创建、查看、修改和删除任务。
4. 为任务设置状态、优先级和截止时间。
5. 按状态、优先级和关键词筛选任务。
6. 对任务列表进行分页和排序。
7. 用户只能访问自己有权访问的资源。
8. 前端能够通过后端 API 完成上述操作。
9. 应用能够通过自动化测试验证核心业务逻辑。
10. 应用能够在开发环境和部署环境中正常运行。

## 1.3 第二阶段：协作功能

在 MVP 稳定后，再引入：

- 项目管理。
- 项目成员。
- 任务分配。
- 评论与活动记录。
- 任务通知。
- 后台异步任务。

## 1.4 第三阶段：工程进阶

在核心功能稳定后，逐步引入：

- Redis 缓存。
- 幂等性控制。
- 并发更新控制。
- 后台任务重试。
- 定时任务。
- 限流。
- 可观测性。
- 数据库性能优化。
- 故障恢复机制。

不要求一次完成所有高级功能。每个阶段都应该形成一个可以独立运行、测试和验收的版本。

---

# 2. 技术栈

## 2.1 项目基础设施

- [x] pnpm Workspace
- [x] Turborepo
- [x] TypeScript
- [x] Monorepo 基础结构
- [x] 完整的 CI 工作流（见 P9.4）
- [x] 统一的测试与代码质量检查（Biome + TypeScript + Vitest 脚本统一在根目录；已接入 GitHub Actions CI）

## 2.2 后端

- [x] NestJS 项目基础结构
- [x] Zod 请求验证（`ZodValidationPipe` + `@repo/shared` Schema）
- [x] 统一错误处理（全局异常过滤器 + `BusinessException` + i18n）
- [x] 请求日志（Request ID / 访问日志 / 安全响应头中间件）
- [x] API 基础规范收尾（见 P1.3.4 与 19.5–19.7；暂不做 URL 版本化）
- [x] 核心业务模块（任务、项目、成员、评论与活动记录 API，含访问控制与状态流转）

## 2.3 数据库

- [x] PostgreSQL 连接管理（`@repo/db` 提供 `createDatabase`，应用侧单例导出 `db` / `pool`）
- [x] Drizzle ORM
- [x] Drizzle Kit
- [x] 数据库 Schema 管理（`src/schema` 统一导出）
- [x] 数据库迁移（迁移文件已生成并提交）
- [x] 事务与约束设计（P2 / P6）
- [x] 数据库测试（独立测试库 + 基础能力 / 迁移测试）

## 2.4 身份认证与安全

- [x] Better Auth（邮箱密码登录，Drizzle Adapter）
- [x] 会话管理（`/api/me`、`AuthGuard`、`@CurrentUser`）
- [x] 受保护的 API（`AuthGuard` 已在 `/api/me` 生效）
- [x] 资源访问权限检查（任务归属与项目成员可见性在 Service 与 SQL 条件中统一校验，无权限与不存在统一 404）
- [x] 基础安全配置（安全响应头 / CORS / 500 隐藏堆栈 / `trustedOrigins` / Cookie 安全属性）
- [x] GitHub 第三方登录（Better Auth `socialProviders.github`，见 P8.6）

## 2.5 缓存与异步处理

- [x] Redis
- [x] ioredis
- [x] 缓存策略
- [x] BullMQ
- [x] 后台 Worker
- [x] 失败任务处理

## 2.6 前端

前端技术栈已在 `AGENTS.md` 中指定：Vite + React + TanStack Router + TanStack Query + Tailwind CSS + shadcn 风格基础组件 + ky + react-hook-form + i18next + zustand（主题偏好等纯客户端 UI 状态）。

当前 `apps/web` 已落地 Vite 入口、TanStack Router 文件式路由与登录守卫、TanStack Query 数据层、认证与任务页面（列表筛选搜索排序分页、创建/编辑弹窗、详情、状态切换、删除确认）、项目与协作界面（项目列表 / 详情、成员管理、任务项目归属与负责人、评论与活动记录）、加载/空/错误态与中英文切换。

需要支持：

- 用户登录与注册。
- 任务列表。
- 任务详情。
- 任务创建与编辑。
- 项目管理。
- API 请求状态处理。
- 表单验证与错误提示。

P8.6 已完成：新增用户设置页面（头像、昵称、密码、账号注销）、全局头像展示与深色模式（黑暗模式）。

## 2.7 存储与媒体

- [x] S3 兼容对象存储（头像上传采用预签名 URL 前端直传；本地 MinIO，生产可切换 R2 / S3 / OSS，见 P8.6）

---

# 3. 开发原则

## 3.1 按实际需求引入复杂度

- 不为了使用设计模式而使用设计模式。
- 不为所有服务强制引入依赖注入。
- 不提前拆分微服务。
- 不提前引入分布式事务。
- 不在没有明确需求时增加抽象层。
- 不因为某项技术值得学习，就立即将其加入核心业务链路。

例如：

数据库连接可以在数据库包中统一创建并导出 `db` 和 `pool`。

在当前规模下，如果直接导入 `db` 就能清楚地表达依赖关系，没有必要仅仅为了依赖注入而将所有数据库访问改造成工厂模式。

当测试隔离、运行时切换或多数据源等真实需求出现时，再考虑相应的抽象。

## 3.2 优先保证正确性

开发顺序应优先考虑：

1. 功能正确。
2. 数据一致。
3. 权限正确。
4. 错误可处理。
5. 故障可恢复。
6. 性能足够。
7. 进一步优化性能。

不能因为接口返回了 HTTP 200，就认为功能已经完成。

需要检查实际数据、错误场景、权限边界和并发行为。

## 3.3 重要操作必须考虑失败

对于每个重要业务流程，都要考虑：

- 数据库操作失败怎么办？
- 请求重复提交怎么办？
- 客户端超时后重试怎么办？
- 服务在处理中途退出怎么办？
- 两个请求同时修改同一条数据怎么办？
- 外部服务暂时不可用怎么办？

但不是每个操作都需要事务、锁或幂等键。

应该根据业务不变量和实际风险选择解决方案。

## 3.4 每次只推进一个明确目标

每个任务应当具备：

- 明确的问题。
- 明确的修改范围。
- 明确的验收标准。
- 可执行的验证方法。
- 独立的 Git 提交。

完成一个任务后，检查实际代码和运行结果，再决定下一步。

---

# 4. 阶段总览

| 阶段 | 名称                           | 优先级 | 状态   | 执行时机说明                                                          |
| ---- | ------------------------------ | ------ | ------ | --------------------------------------------------------------------- |
| P0   | 项目初始化与基础设施           | P0     | 已完成 | —                                                                     |
| P1.1 | 数据库基础设施                 | P0     | 已完成 | —                                                                     |
| P1.2 | 身份认证                       | P0     | 已完成 | —                                                                     |
| P1.3 | 请求上下文与接口基础设施       | P0     | 已完成 | —                                                                     |
| P2   | 任务管理核心功能               | P0     | 已完成 | —                                                                     |
| P7   | 测试与质量保障                 | P0     | 已起步 | 贯穿所有阶段，随 P2 起补集成测试与 E2E                                |
| P8   | 前端应用                       | P1     | 已完成 | P8.1–P8.5 全部完成                                                    |
| P8.6 | 用户设置、第三方登录与深色模式 | P1     | 已完成 | P8 之后、P9 之前                                                      |
| P3   | 项目与协作功能                 | P1     | 已完成 | —                                                                     |
| P4   | Redis 与缓存                   | P1     | 已完成 | —                                                                     |
| P5   | 异步任务与消息处理             | P1     | 已完成 | P4 之后                                                               |
| P5.5 | 通知中心                       | P1     | 已完成 | P5 之后、P6 之前                                                      |
| P6   | 可靠性与并发控制               | P1     | 已完成 | P5.5 之后、P9 之前                                                    |
| P9   | 部署与生产环境                 | P1     | 已完成 | 容器化、生产编排、迁移、健康检查、日志、备份恢复、CI 与运维手册已落地 |
| P10  | 高级功能与性能优化             | P2     | 待开始 | 最后，按实际需求驱动                                                  |

说明：

- **P0**：当前阶段必须完成的基础能力。
- **P1**：MVP 后续及生产化需要的重要能力。
- **P2**：增强功能、优化与拓展。

这里的优先级描述重要程度，不代表必须按照优先级数字从小到大完成所有工作。

**实际执行顺序（与阶段编号无关）：** P2 → P8 最小前端闭环（已完成 MVP）→ P3 与 P8.5（已完成）→ P4（已完成）→ P5（已完成）→ P5.5（已完成）→ P6（已完成）→ 通知中心 SSE 实时推送（已完成）→ P8.6（已完成）→ P9（已完成）→ P10（下一步）；P7 贯穿所有阶段。

P1.1 / P1.2 / P1.3、P2、P3、P4、P5、P5.5、P6、通知中心 SSE 实时推送、P8.1–P8.5、P8.6 与 P9 已完成，下一步从 P10 开始，不再重复实施上述阶段工作。

---

# 5. P0：项目初始化与基础设施

**目标：建立可持续开发的 Monorepo 基础。**

**当前状态：已完成。**

## P0.1 Monorepo 初始化

- [x] 创建 TaskFlow 项目。
- [x] 建立 pnpm Workspace。
- [x] 配置 Turborepo。
- [x] 建立应用与共享包的基本结构。
- [x] 配置 TypeScript。
- [x] 配置基础开发脚本。
- [x] 验证工作区依赖关系。

### 验收标准

- 根目录命令能够正常执行。
- 应用可以独立启动。
- 工作区包可以被正确引用。
- TypeScript 检查正常。
- 不存在明显的循环依赖。

## P0.2 后端基础结构

- [x] 初始化 NestJS 应用。
- [x] 配置基本模块。
- [x] 验证应用启动流程。
- [x] 验证基础 HTTP 请求。

### 验收标准

- 应用能够启动。
- 基础接口能够正常响应。
- 启动失败时能够输出明确错误。

## P0.3 环境配置

- [x] 建立环境变量配置。
- [x] 区分应用配置与环境变量。
- [x] 验证必要配置。
- [x] 处理本地开发环境中的环境变量加载问题。

### 验收标准

- 缺少必要环境变量时能够明确失败。
- 不会在缺少数据库连接配置时静默启动一个实际上不可用的应用。
- 敏感配置不会被提交到 Git。

---

# 6. P1.1：数据库基础设施

**目标：建立稳定、可迁移、可验证的数据库访问层。**

**优先级：P0。**

## P1.1.1 PostgreSQL 连接管理

- [x] 确认 PostgreSQL 本地开发环境。
- [x] 配置数据库连接字符串。
- [x] 在数据库包中提供统一的连接创建函数（`createDatabase`）。
- [x] 使用 Drizzle ORM 创建数据库实例。
- [x] 导出共享的 `db` 和 `pool` 单例（`apps/server/src/modules/database/database.client.ts`）。
- [x] 明确连接池的生命周期。
- [x] 在应用关闭时正确释放连接池（`DatabaseModule.onModuleDestroy` 调用 `pool.end()`）。
- [x] 验证连接失败时的错误行为（健康检查捕获异常并返回 503）。

### 实现原则

当前采用「数据库包提供工厂 + 应用侧模块级单例」的方案：

- `@repo/db` 导出 `createDatabase(connectionString)`，不读取环境变量，保持包内零配置依赖。
- `apps/server` 用已校验的 `env.DATABASE_URL` 创建唯一实例并导出 `db` / `pool`。
- 连接生命周期由 `DatabaseModule` 管理，应用退出时关闭连接池。

不要求将数据库访问统一改造成依赖注入。

需要保证的是：

- 数据库实例不会被无意中重复创建。
- 连接池能够正常关闭。
- 数据库连接失败时错误清晰。
- 应用模块之间的职责明确。

### 验收标准

- 数据库包能够成功建立连接。
- 应用能够执行一条真实 SQL 查询。
- 应用退出时连接池能够正常关闭。
- 数据库不可用时能够定位问题。

## P1.1.2 Drizzle Schema

- [x] 建立 Schema 目录（`packages/db/src/schema`）。
- [x] 明确 Schema 的导出方式（`schema/index.ts` 统一 re-export）。
- [x] 配置 Drizzle Kit（drizzle-kit v1 rc，迁移目录 `drizzle/<timestamp>_<name>/`）。
- [x] 验证 Schema 文件能够被正确加载。
- [x] 明确数据库 Schema 与 TypeScript 类型的关系（由 Drizzle 表定义推导）。

> 待办：`drizzle.config.ts` 的 `schema` 入口当前仅指向 `./src/schema/auth.ts`，P2 新增任务表时必须改为 schema 入口 / glob，否则新表不会进入迁移。

### 验收标准

- Drizzle Kit 能够读取当前 Schema。
- 应用可以通过 `db` 访问 Schema。
- Schema 导出路径清晰。
- 不需要在多个位置重复维护同一份数据库结构定义。

## P1.1.3 Better Auth 数据库结构

- [x] 生成 Better Auth 所需的数据库 Schema。
- [x] 将认证相关 Schema 放入数据库包。
- [x] 通过统一的 Schema 入口导出认证表。
- [x] 检查生成的表结构。
- [x] 检查主键、索引和必要约束。
- [x] 生成数据库迁移文件。
- [x] 在开发数据库中执行迁移。
- [x] 验证认证相关表已经创建。

> 备注：Better Auth 生成的四张表（`user` / `session` / `account` / `verification`）使用其默认的 `timestamp`（无时区）字段；业务表的时间字段约定在 P1.3.4 中统一，推荐使用 `timestamp with time zone`。

### 验收标准

- Better Auth 所需的表结构完整。
- Schema 与迁移文件保持一致。
- 数据库迁移可以成功执行。
- 数据库包可以正确导出认证 Schema。

## P1.1.4 数据库迁移流程

- [x] 建立迁移生成命令（`db:generate`）。
- [x] 建立迁移执行命令（`db:migrate`，另提供 `db:studio`）。
- [x] 建立迁移状态检查方式（`pnpm --filter @repo/db db:migrate:status`）。
- [x] 验证全新数据库初始化。
- [x] 验证已有数据库的增量迁移。
- [x] 明确迁移文件的提交规范。

> 迁移状态通过 `pnpm --filter @repo/db db:migrate:status` 检查（识别 pending / missing / drifted）；全新库初始化由 `packages/db/test/global-setup.ts` 重建并迁移测试库验证；增量迁移与重复迁移幂等由 `packages/db/test/database.test.ts` 覆盖。

### 重要约定

Schema 发生变化时：

1. 修改 Schema。
2. 生成迁移文件。
3. 检查迁移内容。
4. 在开发数据库执行迁移。
5. 验证实际表结构。
6. 提交 Schema 与迁移文件。

生产环境不应通过随意执行 Schema 同步来代替经过审查的迁移流程。

### 验收标准

能够从一个空数据库开始，通过项目中的迁移文件初始化完整的数据库结构。

## P1.1.5 数据库基础测试

- [x] 验证数据库连接。
- [x] 验证基础查询。
- [x] 验证数据插入。
- [x] 验证唯一约束。
- [x] 验证数据库错误能够正确传播。
- [x] 验证事务的基本行为。

> 测试位于 `packages/db/test/database.test.ts`，使用 `TEST_DATABASE_URL`（数据库名必须以 `_test` 结尾），由 globalSetup 重建测试库并清理测试数据；禁止操作开发 / 生产库。

### 阶段完成条件

- 数据库连接管理稳定。
- Drizzle Schema 正常工作。
- Better Auth 所需的表结构已经建立。
- 数据库迁移流程完整。
- 基础数据库操作通过验证。

P1.1 已完成：数据库连接、Schema、迁移流程与基础测试均已验证。

---

# 7. P1.2：身份认证

**目标：使用 Better Auth 完成可靠的身份认证。**

**优先级：P0。**

## P1.2.1 Better Auth 初始化

- [x] 安装并配置 Better Auth。
- [x] 建立认证配置文件（`apps/server/src/modules/auth/auth.ts`）。
- [x] 直接在认证配置中导入数据库实例。
- [x] 配置 Drizzle Adapter。
- [x] 配置认证所需的环境变量（`BETTER_AUTH_SECRET` / `BETTER_AUTH_URL`）。
- [x] 配置可信来源与前端访问来源（`trustedOrigins = resolveTrustedOrigins(BETTER_AUTH_URL, CORS_ORIGINS)`，规范化为唯一 origin 列表）。
- [x] 验证认证服务能够初始化。

### 实现原则

认证配置集中在 `auth.ts` 中。

当前阶段不为了形式上的分层，将简单的认证配置强制改造成复杂的依赖注入结构。

NestJS 负责应用生命周期和 HTTP 入口。

Better Auth 负责其自身的认证流程。

## P1.2.2 Better Auth HTTP 接口

- [x] 将 Better Auth Handler 接入 NestJS。
- [x] 确认 GET 请求能够正确转发。
- [x] 确认 POST 请求能够正确转发。
- [x] 确认请求体能够被正确解析（先挂载 `/api/auth` 处理器，再注册 JSON / urlencoded 解析中间件）。
- [x] 确认 Cookie 能够正确设置。
- [x] 确认 Cookie 能够正确传递。
- [x] 确认错误响应能够正常返回。

> 已解决：全局中间件通过 `registerGlobalMiddleware` 注册到适配器层，`/api/auth/*` 与业务路由同样经过 RequestId / SecurityHeaders / AccessLog；访问日志在入口快照完整 URL。

## P1.2.3 注册与登录

- [x] 实现邮箱注册。
- [x] 实现邮箱登录。
- [x] 实现退出登录。
- [x] 验证错误密码处理。
- [x] 验证重复邮箱处理。
- [x] 验证无效请求处理。
- [x] 验证会话创建。
- [x] 验证会话失效。

> 以上已人工验证；自动化 E2E 测试待 P7.4 补充。

### 验收标准

能够完成完整的注册、登录和退出流程。

错误凭证不会创建有效会话。

## P1.2.4 会话管理

- [x] 验证登录后的会话读取。
- [x] 验证未登录时的会话状态。
- [x] 验证会话过期行为。
- [x] 验证退出登录后的会话失效。
- [x] 明确 Cookie 与跨域配置（`CORS_ORIGINS` 校验并规范化为 origin，同时用于 CORS 与 `trustedOrigins`；Cookie 统一 `httpOnly: true`、`sameSite: 'lax'`、`secure` 跟随 `BETTER_AUTH_URL` 是否 HTTPS）。
- [x] 检查会话数据中不应暴露的字段（`SessionUser` 仅返回 `id` / `email`）。

### 验收标准

会话状态符合 Better Auth 的实际配置。

客户端不能通过伪造普通请求参数来获得有效身份。

## P1.2.5 认证与授权的边界

- [x] 明确认证与授权的区别。
- [x] 明确如何获取当前用户身份（`AuthService.getSession` → `AuthGuard` 写入 `request.user` → `@CurrentUser()` 读取）。
- [x] 明确如何在业务接口中验证登录状态（`@UseGuards(AuthGuard)`，已在 `/api/me` 使用）。
- [x] 明确如何验证用户是否有权访问某项资源（约定见 19.7）。
- [x] 为后续任务接口制定权限检查约定（见 19.7）。

### 设计原则

认证回答：

> 当前请求对应哪个用户？

授权回答：

> 这个用户是否有权执行当前操作？

登录成功不代表用户可以访问任意任务或项目。

### 阶段完成条件

- Better Auth 能够正常工作。
- 注册、登录和退出流程通过验证。
- 会话状态正确。
- NestJS 能够正确接入认证请求。
- 后续业务接口可以可靠地获取当前用户身份。

P1.2 已完成，认证与授权边界约定见 19.7。

---

# 8. P1.3：请求上下文与接口基础设施

**目标：建立一致的 API 输入验证、错误处理和请求日志机制。**

**优先级：P0。**

## P1.3.1 请求验证

- [x] 确定 Zod 的使用约定。
- [x] 验证请求参数。
- [x] 验证 Query 参数（`paginationQuerySchema` 等使用 `z.coerce` 处理字符串转数字）。
- [x] 验证 JSON 请求体。
- [x] 统一处理验证错误（`ValidationException` → 全局过滤器 → `VALIDATION_ERROR` + `data.issues`）。
- [x] 避免重复维护相同的验证规则（前后端共享 `@repo/shared` Schema）。

> 已通过 `ZodValidationPipe` 单测验证，随 P2 业务接口正式投入使用。

### 设计原则

优先使用 Zod 定义请求数据结构。

DTO 或请求验证适配层应尽量复用 Schema，而不是在不同层重复编写规则。

对于查询参数，需要注意 HTTP Query 参数通常以字符串形式传入，应明确处理数字、布尔值和数组的转换。

## P1.3.2 错误处理

- [x] 定义业务错误分类（`@repo/shared` 的 `ErrorCode` / `MessageKey`：`SUCCESS` / `VALIDATION_ERROR` / `UNAUTHORIZED` / `FORBIDDEN` / `NOT_FOUND` / `SERVICE_UNAVAILABLE` / `INTERNAL_ERROR`；`409` / `429` 按需在后续阶段补充）。
- [x] 统一验证错误响应。
- [x] 统一未认证错误响应。
- [x] 统一无权限错误响应。
- [x] 统一资源不存在错误响应。
- [x] 统一未预期错误处理（500 隐藏堆栈，记录结构化日志）。
- [x] 避免将内部异常和敏感信息直接返回给客户端。

### 设计原则

不要将所有错误都转换成 HTTP 200。

客户端应能通过 HTTP 状态码和稳定的错误结构判断请求结果。

## P1.3.3 请求日志

- [x] 记录请求方法。
- [x] 记录请求路径。
- [x] 记录响应状态码。
- [x] 记录请求耗时。
- [x] 记录未预期的服务端异常（由全局异常过滤器记录堆栈，并带 `requestId` 串联）。
- [x] 避免记录密码、Cookie、访问令牌等敏感数据（访问日志仅记录 method / url / status / durationMs，不记录 headers 与 body）。

> 已解决：全局中间件已提升到适配器层，`/api/auth/*` 请求同样生成 `X-Request-Id`、安全响应头并写入访问日志。

## P1.3.4 API 基础约定

- [x] 明确 URL 命名规范（见 19.5：`/api` 前缀、复数资源名、kebab-case、不用动词、嵌套不超过两层）。
- [x] 明确 JSON 请求和响应规范（`ApiResponse` 统一包装，业务数据放 `data`；字段 camelCase，数据库列 snake_case）。
- [x] 明确分页参数（`paginationQuerySchema` + `Paginated<T>`；排序字段用 `z.enum` 白名单）。
- [x] 明确错误响应格式（`code` / `messageKey` / `message` / `data.issues`）。
- [x] 明确时间字段格式（见 19.5：业务表 `timestamptz`，API 为 ISO 8601 UTC 字符串；Better Auth 表沿用默认 `timestamp`）。
- [x] 明确空值与缺失字段的区别（见 19.6：PATCH 字段缺失 = 不修改，显式 `null` = 清空可空字段，非空字段传 `null` 返回校验错误）。

> 约定已落定，详见 19.5–19.7。

### 阶段完成条件

后续业务接口可以使用统一的验证、错误处理和日志机制。

P1.3 已完成，后续业务接口可按上述约定实现。

---

# 9. P2：任务管理核心功能

**目标：完成 TaskFlow 的核心业务闭环。**

**优先级：P0。**

这是整个项目最重要的业务阶段。

**执行时机：P2 已完成（2026-12-19），随后已完成 P8 最小前端闭环与 P3 项目协作。**

## P2.1 任务数据模型

> 实际模型（`packages/db/src/schema/task.ts`）：`id` 为 UUIDv7 文本主键；`user_id` 外键关联 `user.id` 并 `ON DELETE CASCADE`；`status` / `priority` 使用 PostgreSQL 枚举 `task_status` / `task_priority`（默认 `todo` / `medium`）；`title` / `description` 为文本，`title` 带 CHECK 非空约束；`due_at` / `created_at` / `updated_at` 均为 `timestamptz`；建立 `(user_id, created_at)`、`(user_id, status)`、`(user_id, priority)` 三个索引。

- [x] 设计任务表。
- [x] 确定任务主键。
- [x] 确定任务标题与描述。
- [x] 确定任务状态。
- [x] 确定任务优先级。
- [x] 确定截止时间。
- [x] 确定创建者。
- [x] 确定创建时间与更新时间。
- [x] 建立必要索引。
- [x] 建立用户与任务之间的关联。

### 建议的初始字段

| 字段        | 含义       |
| ----------- | ---------- |
| id          | 任务 ID    |
| title       | 任务标题   |
| description | 任务描述   |
| status      | 任务状态   |
| priority    | 任务优先级 |
| due_at      | 截止时间   |
| user_id     | 所属用户   |
| created_at  | 创建时间   |
| updated_at  | 更新时间   |

具体字段应结合实际 Schema 调整。

### 设计要求

- 使用数据库约束保证重要的数据不变量。
- 不能只依赖前端验证。
- 根据查询方式设计索引。
- 避免在尚无需求时引入复杂的通用任务引擎。

## P2.2 创建任务

- [x] 实现创建任务 API。
- [x] 验证请求体。
- [x] 从可信的认证上下文获取用户 ID。
- [x] 保存任务。
- [x] 返回创建后的任务。
- [x] 验证数据库错误处理。

### 验收标准

任务创建成功后，数据库中存在对应记录。

任务所属用户由服务端认证上下文确定，而不是信任客户端传入的 `user_id`。

## P2.3 查询任务列表

> 默认排序为 `createdAt desc`，并追加 `id asc` 作为次级排序，保证分页稳定；`dueAt` 为空的任务始终排在最后。

- [x] 查询当前用户的任务。
- [x] 支持分页。
- [x] 支持状态筛选。
- [x] 支持优先级筛选。
- [x] 支持关键词搜索。
- [x] 支持排序。
- [x] 明确默认排序。
- [x] 验证跨用户隔离。

### 验收标准

用户只能查询自己有权访问的任务。

分页和排序结果稳定。

查询参数无效时返回明确的验证错误。

## P2.4 查询任务详情

- [x] 根据任务 ID 查询任务。
- [x] 验证资源访问权限。
- [x] 处理不存在的任务。
- [x] 处理其他用户的任务。
- [x] 验证响应字段。

### 验收标准

用户不能通过修改任务 ID 来访问其他用户的私人任务。

是否将无权限和资源不存在统一返回 404，应根据安全策略统一确定。

## P2.5 更新任务

- [x] 实现任务修改 API。
- [x] 验证可修改字段。
- [x] 处理部分更新。
- [x] 区分未传字段与显式传入的 `null`。
- [x] 验证任务所有权。
- [x] 更新 `updated_at`。
- [x] 验证并发修改场景。

### 验收标准

- 只修改允许更新的字段。
- 不允许通过修改请求体转移任务所有权。
- 不存在的任务得到正确处理。
- 更新失败时不会产生错误的成功响应。

## P2.6 删除任务

- [x] 实现删除任务 API。
- [x] 验证任务所有权。
- [x] 明确删除行为。
- [x] 验证重复删除。
- [x] 验证删除后查询结果。

### 设计原则

初期可以使用物理删除。

只有在恢复需求、审计需求或业务约束明确时，才引入软删除。

## P2.7 任务状态流转

> 允许的状态转换：`todo → todo | in_progress | completed`；`in_progress → in_progress | completed`；`completed → completed | in_progress`。`in_progress → todo` 与 `completed → todo` 返回 409（`INVALID_TASK_STATUS_TRANSITION`），重复更新为相同状态成功。

- [x] 定义允许的任务状态。
- [x] 定义允许的状态转换。
- [x] 验证非法状态。
- [x] 验证重复状态更新。
- [x] 设计状态变更的业务规则。

初期可以使用：

- `todo`
- `in_progress`
- `completed`

不要在没有明确需求时提前设计复杂的工作流引擎。

## P2.8 任务模块整理

> 分层已落地：Controller 仅负责路由、`AuthGuard`、`@CurrentUser()`、`ZodValidationPipe` 与调用 Service；Service 负责归属传递、404 构造、状态流转校验与 DTO 映射；Repository 只做数据访问且所有查询均带 `userId` 条件；`TaskModule` 注册 Provider 并由 `AppModule` 导入。

- [x] 明确 Controller 职责。
- [x] 明确业务逻辑的组织位置。
- [x] 避免将全部业务逻辑堆在 Controller 中。
- [x] 避免无意义的多层转发。
- [x] 统一验证与错误处理。
- [x] 检查权限逻辑是否集中且一致。

### 阶段完成条件

能够通过 API 完整完成任务的创建、查询、更新和删除。

不同用户之间的数据隔离正确。

核心业务逻辑具备基本测试。

---

# 10. P3：项目与协作功能

**目标：将个人任务管理扩展为多人协作系统。**

**优先级：P1。**

**执行时机：MVP（P2 任务管理 + P8 最小前端闭环）稳定后再开始，不提前于 MVP。**

## P3.1 项目模型

- [x] 设计项目表。
- [x] 设计项目创建者。
- [x] 设计项目名称和描述。
- [x] 设计项目状态。
- [x] 设计创建与更新时间。
- [x] 建立必要索引。

## P3.2 项目成员

- [x] 设计项目成员关联表。
- [x] 定义成员角色。
- [x] 实现添加成员。
- [x] 实现移除成员。
- [x] 实现成员列表查询。
- [x] 验证重复添加。
- [x] 验证成员权限。

### 建议的初始角色

- `owner`
- `member`

初期可以只实现必要角色，不必立即引入复杂的 RBAC 权限系统。

## P3.3 项目任务关联

- [x] 为任务增加项目关联。
- [x] 定义项目任务的访问规则。
- [x] 验证项目成员权限。
- [x] 验证任务与项目之间的数据一致性。
- [x] 处理删除项目时的关联数据。

### 重要约束

项目成员权限和任务权限必须保持一致。

不能仅仅因为用户知道任务 ID，就允许其访问项目内的任务。

## P3.4 任务分配

- [x] 支持为任务指定负责人。
- [x] 验证负责人是否属于项目。
- [x] 支持修改负责人。
- [x] 支持取消分配。
- [x] 验证负责人离开项目时的处理规则。

## P3.5 评论与活动记录

- [x] 设计任务评论表。
- [x] 支持发表评论。
- [x] 支持查询评论。
- [x] 验证评论访问权限。
- [x] 记录关键任务变更。
- [x] 设计活动记录的数据结构。

### 阶段完成条件

项目、成员和任务之间的关系明确。

所有关键操作都有一致的权限检查。

---

# 11. P4：Redis 与缓存

**目标：掌握缓存设计，并在有明确收益的地方使用 Redis。**

**优先级：P1。**

## P4.1 Redis 基础设施

- [x] 配置 Redis 连接。
- [x] 使用 ioredis。
- [x] 统一 Redis 客户端的创建方式。
- [x] 管理客户端生命周期。
- [x] 处理连接失败。
- [x] 处理应用关闭。
- [x] 验证 Redis 不可用时的系统行为。

## P4.2 Redis 基础操作

- [x] 实现字符串读写。
- [x] 实现过期时间。
- [x] 实现删除操作。
- [x] 理解 Redis 原子命令。
- [x] 理解 Lua 脚本的执行语义。
- [x] 验证关键操作的返回值。

## P4.3 缓存策略

- [x] 识别适合缓存的数据。
- [x] 实现 Cache-Aside。
- [x] 设计缓存 Key。
- [x] 设置合理的 TTL。
- [x] 设计缓存失效策略。
- [x] 处理缓存穿透。
- [x] 处理缓存击穿。
- [x] 根据需要处理缓存雪崩。

### 设计原则

不要一开始就缓存所有任务数据。

先识别真实的重复查询和性能瓶颈，再引入缓存。

对于用户任务列表，需要重点考虑数据更新后的缓存失效问题。

## P4.4 缓存一致性

- [x] 明确数据库与缓存的权威关系。
- [x] 在数据更新后处理缓存失效。
- [x] 验证并发读写场景。
- [x] 验证缓存失效失败时的行为。
- [x] 防止过期查询结果覆盖新缓存。
- [x] 明确允许的数据陈旧程度。

### 实现说明

- **连接与降级**：`REDIS_URL` 为可选配置，未配置时不建立连接（`RedisService.enabled = false`），缓存读写全部降级回源；`createRedisClient` 采用快速失败配置（`connectTimeout: 1000`、`maxRetriesPerRequest: 1`、`enableOfflineQueue: false`、重连指数退避 `200ms` 起封顶 `2s`），并监听 `error` 事件记录 warn，避免 Redis 不可用时阻塞请求或导致进程崩溃；模块销毁时优雅 `quit` / 强制断开。
- **缓存能力**：`CacheService` 封装字符串 / JSON 读写、TTL、删除、`INCR` 版本、`SET NX` 锁与 Lua 令牌校验释放锁，所有命令异常均捕获告警并降级；`getOrSetJson` 使用 `SET NX` + Lua 释放锁实现回源保护（锁 TTL 3s、等待 4 次 × 50ms、未获锁且等待无结果时直接回源但不写缓存，防缓存击穿）。`TaskCacheService` 负责任务列表与详情的版本化缓存读写。
- **缓存范围**：仅缓存任务列表与任务详情。项目 / 成员 / 权限查询数据量小、写多读少且直接决定访问控制，缓存收益低而失效面大，因此不缓存；数据库始终是权威数据源。
- **Key 与 TTL**：版本键 `taskflow:taskver:{userId}`；详情键 `taskflow:tasks:u:{userId}:v:{version}:detail:{taskId}`；列表键 `taskflow:tasks:u:{userId}:v:{version}:list:{hash}`（对固定顺序的查询条件做 SHA-256 取前 16 位，同条件稳定映射同一键）。TTL 为列表 30s、详情 60s、不可见 / 不存在结果写入 `null` 负缓存 5s，统一叠加 ±20% 抖动（下限 1s）防止缓存雪崩，同时用负缓存防穿透。
- **失效与一致性**：写路径不按 key 枚举删除，而是对受影响用户执行版本号 `INCR`，读取时使用新版本键自然隔离旧缓存（避免 `SCAN` 阻塞 Redis 或误删并发新值）。任务创建 / 更新（含跨项目迁移）/ 删除递增操作者、任务归属人及涉及项目全部成员版本；项目新增成员、移除成员（被移除者与剩余成员）、删除项目（删除前读取全部成员）同样递增受影响用户版本。慢读回填写入旧版本键，不会覆盖新版本缓存。
- **降级语义与允许陈旧上限**：缓存读写或失效失败只记录 warn 日志，不阻断写操作；失效失败或 Redis 不可用期间允许数据短暂陈旧，上限为对应 TTL 抖动后的最大值（列表 ≤ 36s、详情 ≤ 72s、负缓存 ≤ 6s），Redis 恢复后通过新版本键立即恢复一致。

### 阶段完成条件

Redis 能够稳定使用。

缓存策略有明确的业务依据。

数据库仍然是核心业务数据的权威来源。

---

# 12. P5：异步任务与消息处理

**目标：建立可靠的后台任务执行机制。**

**优先级：P1。**

## P5.1 BullMQ 基础设施

- [x] 配置 BullMQ。
- [x] 配置 Redis 连接。
- [x] 建立 Queue。
- [x] 建立 Worker。
- [x] 验证任务入队。
- [x] 验证任务执行。
- [x] 验证任务执行失败。
- [x] 管理 Worker 生命周期。

## P5.2 后台任务

优先选择具有实际业务意义的任务：

- [x] 异步通知（`task_assigned` / `task_commented` / `task_due_soon` / `task_overdue` / `daily_summary`）。
- [x] 到期任务检查。
- [x] 任务摘要生成。
- [ ] 后台数据处理（当前项目尚无明确业务场景，按需引入，避免无意义任务）。

具体实现顺序根据项目需求确定。

## P5.3 失败与重试

- [x] 配置合理的重试次数。
- [x] 配置退避策略。
- [x] 区分可重试错误和不可重试错误。
- [x] 验证 Worker 中断后的任务处理。
- [x] 验证重复执行。
- [x] 验证失败任务的排查方式。
- [x] 明确任务超时策略。

### 设计原则

队列能够提供任务调度和重试机制，但不能自动保证业务操作只执行一次。

Worker 可能在业务操作完成后、任务确认前中断。

因此，涉及外部副作用或重要数据变更的任务，需要考虑幂等性。

## P5.4 定时任务

- [x] 设计定时任务的触发方式。
- [x] 实现到期任务扫描。
- [x] 避免重复创建相同的定时任务。
- [x] 处理任务延迟。
- [x] 处理服务重启。
- [x] 验证多实例运行时的重复执行问题。

### 阶段完成条件

后台任务可以正常执行。

失败任务能够重试。

重复执行不会造成不可接受的业务副作用。

### 实现说明

- 采用 `bullmq` + `@nestjs/bullmq`。`modules/jobs` 仅保留全局根连接、`parseBullConnection`、`withJobTimeout` 与默认作业配置；`modules/notifications` 内聚通知持久化、通知队列常量 / Schema / 生产者 / `NotificationProcessor` / 任务状态相关性查询；`modules/schedules` 内聚到期扫描、每日摘要、`ScheduleProcessor` 与 `JobSchedulerService`。
- 连接隔离：Worker 与调度依赖阻塞命令，使用 `parseBullConnection`（`maxRetriesPerRequest: null`）独立连接；业务请求触发的入队使用 `parseBullProducerConnection` 快速失败连接（`enableOfflineQueue: false`、`maxRetriesPerRequest: 1`、`connectTimeout: 1000`），Redis 不可用时 HTTP 正常返回且仅记录入队 warn，不挂起请求。`REDIS_URL` 缺省时 `JobsModule` 不注册 BullMQ 根配置，通知队列仅提供空操作入队器，日程模块不注册队列与调度器，业务完全不受影响。
- 队列与处理器：通知队列 `taskflow-notifications` + `NotificationProcessor`（`send-notification`）；调度队列 `taskflow-schedules` + `ScheduleProcessor`（`due-task-scan` / `daily-summary`）。
- 通知幂等：通知表 `notification` 使用 `(user_id, dedupe_key)` 唯一约束与 `ON CONFLICT DO NOTHING` 抵御重复投递；处理前通过 `NotificationJobRepository` 做任务状态相关性校验，任务已失效 / 负载非法 / 未知作业名抛 `UnrecoverableError` 立即失败。
- 失败处理：瞬态错误重试 3 次并采用指数退避；通知作业超时 30s、定时作业超时 60s（`withJobTimeout` 触发重试）；完成作业保留 1 小时 / 1000 条，失败作业保留 7 天 / 5000 条供排查。
- 定时任务：`JobSchedulerService` 通过 `upsertJobScheduler` 以固定 id 幂等注册 `due-task-scan-scheduler`（每 5 分钟、24h 逾期回看 + 1h 即将到期窗口、批次上限 500）与 `daily-summary-scheduler`（UTC 02:00，日期取自 `job.timestamp` 的 UTC 日期），重复启动 / 多实例不会产生重复调度器；服务重启或延迟后由 24h 回看窗口与通知幂等键补偿。
- 范围取舍：本期实现「异步通知 / 到期任务检查 / 任务摘要生成」三项业务任务；「后台数据处理」因当前无明确业务场景未实现；通知查询 API 与前端展示不在本期范围，故未读状态与通知列表留待后续阶段。
- 已知权衡：任务分配与评论事件在数据库写入成功后尽力入队，入队失败仅告警；消息丢失风险与 Outbox 方案留待 P6.5 评估。

---

# 12.5 P5.5：通知中心（P6 前置）

**目标：让 P5 写入的通知在用户侧可见、可读、可操作。**

**优先级：P1。**

## P5.5.1 通知查询与已读 API

- [x] `notification` 表新增 `readAt` 字段迁移。
- [x] `GET /api/notifications` 分页列表（支持 `unreadOnly`，仅返回当前用户通知）。
- [x] `GET /api/notifications/unread-count` 未读数统计。
- [x] `PATCH /api/notifications/:id/read` 标记单条已读（幂等、越权返回 404）。
- [x] `POST /api/notifications/read-all` 全部标记已读。
- [x] 共享 DTO / Query Schema、错误文案与自动化测试。

## P5.5.2 前端通知中心

- [x] 顶部导航铃铛入口与未读数角标（SSE 实时推送，连接失败 / 断线保留 TanStack Query 30s 轮询降级）。
- [x] `/notifications` 通知列表页（全部 / 未读筛选、分页、加载 / 空 / 错误态）。
- [x] 单条标记已读、全部已读与点击跳转关联任务。
- [x] 通知类型文案、时间展示与中英文语言包。
- [x] 退出登录清理通知私有缓存，避免切换用户后残留。

> 已实现（P6 之后）：通知中心已由轮询替换为 SSE 实时推送（后端 `RealtimeModule` + `NotificationRealtimeController` / `NotificationRealtimeService`，前端 `EventSource` 订阅 `GET /api/notifications/stream`），复用现有通知查询 API 与 TanStack Query 缓存，并保留 30s 轮询作为连接失败 / 断线时的降级方案。

实现说明：`readAt` 列迁移、通知查询 / 未读数 / 单条已读 / 全部已读 API 与用户隔离、前端 `features/notifications`、AppHeader 铃铛与 `/notifications` 页面、退出登录私有缓存清理、测试覆盖；实时推送方面包含后端全局 `RealtimeModule` 与 `NotificationRealtimeService` / `NotificationRealtimeController`（`GET /api/notifications/stream` 复用 Better Auth 会话 Cookie 鉴权、未认证返回 401、按用户维护 SSE 连接集合与 20s 心跳保活、通知落库后写入 `notification:new` 事件、单连接写入失败仅告警并移除该连接、`onModuleDestroy` 关闭全部连接配合优雅退出）、共享事件常量 `NOTIFICATION_REALTIME_EVENT` 与 `NotificationDto` 负载校验、前端单例 `EventSource` 订阅（`withCredentials: true`，收到事件 invalidate 通知列表 / 未读数查询、`open` 停止 30s 轮询、`error` 恢复轮询、重连成功后重新拉取补齐断线事件）、窗口聚焦刷新保留；当前连接表位于单实例内存，多实例广播需引入 Redis pub/sub（留待 P10 评估）。

### 阶段完成条件

用户可在前端查看通知、区分未读并标记已读。

通知查询与已读状态具有权限隔离与自动化测试。

---

# 13. P6：可靠性与并发控制

**目标：将核心功能从基本可用提升到具备可靠性保障。**

**优先级：P1。**

## P6.1 数据库事务

- [x] 明确需要保持原子性的业务操作。
- [x] 使用 Drizzle 实现事务。
- [x] 验证事务提交。
- [x] 验证事务回滚。
- [x] 验证事务中的异常处理。
- [x] 避免在事务中执行不必要的外部网络请求。

### 重点

事务用于保证一组数据库操作满足原子性要求。

不要因为某个函数包含多个 SQL 语句，就不加区分地将所有操作放入事务。

## P6.2 并发更新

- [x] 识别可能发生并发写入的数据。
- [x] 理解 PostgreSQL 的事务隔离级别。
- [x] 理解丢失更新问题。
- [x] 根据业务需求选择并发控制方式。
- [x] 验证两个请求同时修改同一条记录。
- [x] 明确冲突时的响应行为。

可以根据具体场景选择：

- 条件更新。
- 乐观锁。
- 行级锁。
- 更严格的事务隔离级别。

不要求所有更新操作都使用 `SERIALIZABLE`。

## P6.3 幂等性

- [x] 识别需要幂等的业务操作。
- [x] 设计幂等键。
- [x] 设计幂等记录的存储方式。
- [x] 使用数据库唯一约束保护关键不变量。
- [x] 明确相同幂等键对应的请求语义。
- [x] 处理重复请求。
- [x] 处理并发提交。
- [x] 处理业务执行成功但响应丢失的场景。

### 适用场景

根据需求选择：

- 重要创建操作。
- 支付类操作（如果未来引入）。
- 外部通知。
- 后台任务。
- 需要安全重试的业务请求。

普通任务更新并不一定需要独立的幂等键。

## P6.4 限流

- [x] 识别需要限制的接口。
- [x] 设计限流维度。
- [x] 区分用户级和 IP 级限制。
- [x] 配置登录接口限流。
- [x] 配置敏感操作限流。
- [x] 明确限流触发后的响应。

多实例共享限流状态的需求出现后，`RateLimitGuard` 的计数已迁移到 Redis 令牌桶（Lua 原子执行，Redis 不可用时降级为单实例本地令牌桶），见 19.9。

## P6.5 外部副作用与一致性

- [x] 识别数据库操作与外部副作用之间的一致性问题。
- [x] 明确失败后的补偿策略。
- [x] 验证通知发送失败。
- [x] 验证任务入队失败。
- [x] 评估 Outbox Pattern 是否有必要。

Outbox 不应成为项目最开始的必选架构。

当出现数据库提交成功但消息发送失败等可靠性问题，并且业务不能接受丢失事件时，再根据需要引入。

### 实现说明

- **事务边界与原子写路径**：`@repo/db` 导出 `DbExecutor` / `DbTransaction`，`DatabaseTransactionService.run()` 作为 Service 层统一事务入口；任务创建 / 更新 / 删除、评论创建、项目创建与成员移除在同一数据库事务内完成业务行、活动记录与 Outbox 事件写入，缓存版本失效与通知发布严格放在事务提交之后，事务内不执行 Redis / 队列等外部网络请求。
- **任务并发更新与冲突响应**：保持 PostgreSQL 默认 `READ COMMITTED`，任务更新在事务内先 `SELECT ... FOR UPDATE` 锁定任务行，基于锁后最新行重新校验归属、项目成员资格、负责人资格与状态机流转；并发请求被串行化，非法状态流转返回 409 `INVALID_TASK_STATUS_TRANSITION`、负责人非项目成员返回 400 `INVALID_TASK_ASSIGNEE`、任务不可见 / 已删除返回 404；成员移除与任务分配并发时同样在事务内锁定项目内任务行以保证不变量。通知已读使用 `WHERE read_at IS NULL` 条件更新，加入项目成员依赖复合主键 `ON CONFLICT DO NOTHING`，通知写入依赖 `(user_id, dedupe_key)` 唯一约束。
- **幂等键**：`POST /api/tasks` 与 `POST /api/projects` 支持可选请求头 `Idempotency-Key`（1–128 位可见 ASCII 非空白字符），通过 `idempotency_key` 表 `(user_id, scope, key)` 唯一索引与「幂等行 + 业务写入同事务」实现：同键同请求体重放首次结果且不重复产生业务数据与后置副作用；同键不同请求体返回 409 `IDEMPOTENCY_KEY_CONFLICT`；并发同键由唯一索引阻塞串行化，仅执行一次；业务失败事务回滚后同键可重试。幂等记录由每日 `idempotency-cleanup` 定时任务清理 7 天前数据。
- **限流**：认证接口由 Better Auth 进程内存限流按 IP 维度限制（登录 5 次 / 分钟、注册 3 次 / 分钟，超限返回 429）；敏感业务操作由 `RateLimitGuard` 按客户端 IP 维度做 Redis 令牌桶限流（`limit` 为桶容量即突发上限，每 `windowMs` 匀速补满 `limit` 个令牌；经 Caddy 反代时通过 NodeAdapter `trustProxy` 解析 `X-Forwarded-For` 得到真实客户端 IP），Lua 脚本基于 Redis `TIME` 原子完成补充与消费，多实例共享计数；Redis 未配置 / 未就绪 / 命令失败时降级为单实例进程内令牌桶并记录告警日志。超限返回标准 `ApiResponse`（`code: "TOO_MANY_REQUESTS"`、`messageKey: "common.too_many_requests"`）并携带 `Retry-After` 响应头（距下一个令牌可用的秒数，至少 1 秒），不同 IP 桶互不影响。
- **通知 Outbox 与评估结论**：任务分配 / 评论事件属于「数据库提交成功后必须送达通知」的业务事件，Redis 不可用或进程在提交与入队之间崩溃会导致事件静默丢失，当前业务不接受该丢失，因此引入 `notification_outbox` 表。事件在业务事务内写入 Outbox（`payload` 为 `NotificationJobPayload`），提交后立即尝试发布入队；入队失败仅记录 `attempts` / `last_error` 并保留 pending，由每 10s 运行的 `outbox-relay` 定时任务兜底补发；结合通知 `(user_id, dedupe_key)` 唯一约束与投递前相关性校验实现 at-least-once 投递、业务效果幂等。到期扫描与每日摘要仍由可重复调度任务直接入队（下次扫描 / 回看窗口可补偿），本期不迁移到 Outbox。

### 阶段完成条件

核心业务的重要失败场景有明确处理方式。

并发更新不会悄悄破坏重要业务不变量。

重试机制不会无意中造成重复业务副作用。

---

# 14. P7：测试与质量保障

**目标：建立持续验证项目正确性的能力。**

**优先级：P0，贯穿所有阶段。**

**执行时机：贯穿所有阶段。当前已配置 Vitest：`apps/server` 与 `@repo/shared` 为单元测试，`@repo/db` 具备独立测试库集成测试（连接、约束、事务、迁移）；E2E 随 P2 / P8 补齐。**

## P7.1 基础测试

- [x] 建立测试运行命令（根目录 `pnpm test`，`apps/server`、`packages/shared`、`packages/db` 均提供 `vitest run`）。
- [x] 验证测试环境配置（`vitest.config.ts` 中为 `@repo/shared` 配置源码别名）。
- [x] 区分单元测试与集成测试（`apps/server` / `@repo/shared` 单元测试；`packages/db` 独立测试库集成测试）。
- [x] 确认测试不会意外操作生产数据库（强制读取 `TEST_DATABASE_URL`，数据库名必须以 `_test` 结尾，否则启动即失败）。
- [x] 确认测试数据能够被清理（globalSetup 重建测试库，用例间 TRUNCATE，增量测试临时库用后 DROP）。

## P7.2 单元测试

优先测试：

- [x] 输入验证（shared Schema 与 `ZodValidationPipe` 已有单测）。
- [x] 任务状态转换（`canTransitionTaskStatus` 单测 + `TaskService.update` 状态流转单测）。
- [x] 业务规则（任务创建 / 列表 / 更新映射与 404 单测）。
- [x] 权限判断（`AuthGuard` 单测 + 任务归属 404 单测与集成测试）。
- [ ] 复杂的数据转换。
- [ ] 幂等性判断（P6）。

不需要为每个简单的属性访问器编写测试。

## P7.3 集成测试

> `packages/db/test/database.test.ts` 已建立独立测试库集成测试；任务相关集成测试位于 `apps/server/test/integration/tasks.test.ts`（独立库 `taskflow_tasks_test`）与 `packages/db/test/task.test.ts`。

- [x] 测试数据库访问。
- [x] 测试任务创建。
- [x] 测试任务查询。
- [x] 测试任务更新。
- [x] 测试任务删除。
- [ ] 测试认证集成。
- [x] 测试权限隔离。
- [ ] 测试事务行为。

## P7.4 端到端测试

- [ ] 测试注册与登录。
- [ ] 测试创建任务。
- [ ] 测试任务列表。
- [ ] 测试任务修改。
- [ ] 测试任务删除。
- [ ] 测试未认证请求。
- [ ] 测试跨用户访问。
- [ ] 测试无效输入。

## P7.5 并发与故障测试

- [ ] 测试并发修改。
- [ ] 测试重复提交。
- [ ] 测试数据库连接失败。
- [x] 测试 Redis 连接失败（由 `redis.client.test.ts` / `cache.service.test.ts` / `task-cache.test.ts` 覆盖）。
- [x] 测试后台任务重试（由 `jobs.test.ts` / `notifications.test.ts` / `scheduled-jobs.test.ts` 覆盖）。
- [x] 测试重复执行（由 `notifications.test.ts` / `scheduled-jobs.test.ts` 覆盖）。
- [ ] 测试关键操作的恢复行为。

### 阶段完成条件

核心业务具有足够的自动化测试。

关键权限边界和错误场景能够被重复验证。

测试可以在本地及 CI 环境中执行。

当前进展：单元测试基础设施与首批单测已建立；集成测试、E2E、并发与故障测试待后续阶段补齐。

---

# 15. P8：前端应用

**目标：为已经稳定的后端 API 建立可用的用户界面。**

**优先级：P1。**

**执行时机：P8.1–P8.5 均已完成。**

前端技术栈已在 `AGENTS.md` 指定，不再延后确定：Vite + React + TanStack Router + Tailwind CSS + shadcn 风格基础组件 + lucide-react + sonner + TanStack Query + ky + react-hook-form + i18next（按需引入，未使用 zustand 等暂不需要的依赖）。

当前 `apps/web` 已完成 P8.1–P8.5 的全部页面与交互：认证、任务列表（筛选 / 搜索 / 排序 / 分页）、任务创建 / 编辑 / 详情 / 删除、状态切换、项目列表 / 详情、成员管理、任务项目归属与负责人、评论与活动记录、加载 / 空 / 错误态、中英文切换与响应式布局。

## P8.1 基础结构

- [x] 确定前端应用结构（Vite 入口、`index.html`、`vite.config.ts`、`@/` 路径别名、Tailwind CSS v4）。
- [x] 配置路由（TanStack Router 文件式路由、守卫布局与路由树自动生成）。
- [x] 配置 API 客户端（`apps/web/src/lib/api-client.ts` + `ApiError` + TanStack Query）。
- [x] 配置环境变量（`VITE_API_BASE_URL` 经 zod 校验并配套 `.env.example`）。
- [x] 建立通用布局（应用头部、导航、语言切换、用户菜单）。
- [x] 建立基础 UI 组件（shadcn 风格 `Button` / `Input` / `Textarea` / `Select` / `Label` / `Card` / `Dialog` / `Badge` / `Skeleton`）。

## P8.2 身份认证页面

- [x] 注册页面。
- [x] 登录页面。
- [x] 退出登录。
- [x] 登录状态处理。
- [x] 未登录页面访问控制（`_auth` 路由守卫，前端校验不替代后端权限检查）。
- [x] 登录失败提示（Better Auth 错误转 `ApiError`，按当前语言 toast 展示本地化文案）。

前端的访问控制主要改善用户体验，不能替代后端权限检查。

## P8.3 任务管理页面

- [x] 任务列表。
- [x] 创建任务表单（弹窗表单，字段校验与提交失败提示）。
- [x] 编辑任务表单（回填任务字段，状态下拉仅展示合法流转项）。
- [x] 任务详情。
- [x] 删除确认。
- [x] 状态切换（仅展示合法选项，409 等并发错误本地化 toast 且状态保持不变）。
- [x] 优先级展示。
- [x] 截止时间展示（`datetime-local` 与 UTC ISO 双向转换，清空提交 `null`）。
- [x] 筛选与搜索（筛选条件同步到 URL 查询参数，刷新后保留，非法参数回退默认值）。
- [x] 分页与排序（页码、每页条数、排序字段与方向均同步 URL）。

## P8.4 用户体验

- [x] 加载状态（列表与详情骨架屏、提交按钮 `Loader2` 与禁用）。
- [x] 空数据状态（空列表引导新建任务，筛选无结果可一键重置）。
- [x] 错误状态（列表 / 详情错误态与重试，404 专属提示）。
- [x] 表单验证（`react-hook-form` + `zodResolver`，错误文案本地化）。
- [x] 请求失败提示（统一 `sonner` toast）。
- [x] 重复提交防护（请求 pending 期间禁用提交按钮）。
- [x] 适当的响应式布局（移动端堆叠与换行，避免横向溢出）。

## P8.5 协作功能界面

已随 P3 完成：

- [x] 项目列表。
- [x] 项目详情。
- [x] 成员管理。
- [x] 任务分配。
- [x] 评论与活动记录。

### 阶段完成条件

用户可以通过前端完整使用核心任务管理功能。

前后端的验证规则和权限边界保持一致。

---

# 15.5 P8.6：用户设置、第三方登录与深色模式

**目标：补齐用户中心能力与登录方式，并在全站统一展示用户身份与主题体验。**

**优先级：P1。**

**执行时机：P8 之后、P9 之前（已完成）。**

## 关键设计约定

- **头像存储**：采用 S3 兼容对象存储 + 预签名 URL 前端直传。本地开发通过 MinIO 提供（加入 `docker-compose.dev.yml`），生产环境可无缝切换 Cloudflare R2 / AWS S3 / 阿里云 OSS，代码只依赖 S3 协议。
- **数据库**：继续复用 Better Auth 的 `user` 表，`user.image` 存对象 key（如 `avatars/{userId}/{id}.webp`），不存完整 URL，也无需新增表或迁移；API 统一返回由 `S3_PUBLIC_URL` 拼接后的 `imageUrl`。
- **上传流程**：前端选图后在浏览器内居中裁剪并压缩为 512×512 WebP → 调后端获取预签名 PUT URL → 直传对象存储 → 提交 objectKey 给后端；后端校验 key 归属当前用户，并用 `HeadObject` 校验对象存在性、类型与大小后写入 `user.image`，再尽力删除旧对象（删除失败仅记录 warn 日志）。
- **Bucket 访问**：Bucket 设为公共读（头像需在多处列表渲染，避免每次签名 GET），本地 MinIO 通过初始化脚本配置公共读策略与 CORS。
- **用户显示**：右上角统一展示头像与昵称；项目成员、评论作者、活动操作人、任务负责人等所有展示用户的位置统一使用头像组件；无头像时显示昵称首字母兜底。

## P8.6.1 头像存储基础设施

- [x] `docker-compose.dev.yml` 新增 MinIO 服务与初始化容器（创建 bucket、公共读策略、CORS）。
- [x] 新增环境变量 `S3_ENDPOINT` / `S3_REGION` / `S3_BUCKET` / `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` / `S3_FORCE_PATH_STYLE` / `S3_PUBLIC_URL`，纳入 zod 启动校验并更新 `.env.example`。
- [x] 后端新增 `@aws-sdk/client-s3`、`@aws-sdk/s3-request-presigner`；前端新增 `@radix-ui/react-dropdown-menu`（用户菜单悬浮框）。
- [x] 新增全局 `StorageModule`：封装 S3Client，提供预签名 PUT、`HeadObject` 校验、删除对象、对象 key 归属校验与公共 URL 拼接。
- [x] 对象存储不可用、对象缺失、类型或大小不合法时返回明确错误码与本地化文案，并补充测试。

## P8.6.2 用户资料与头像 API

- [x] `packages/shared` 新增用户与头像契约：`sessionUserSchema`（`id` / `email` / `name` / `imageUrl`）、头像预签名请求与响应、确认上传请求、允许的图片类型与大小上限常量。
- [x] `GET /api/me` 返回当前用户完整资料（含 `name`、`imageUrl`）。
- [x] `POST /api/me/avatar/upload-url`：鉴权后返回预签名 PUT URL 与 `objectKey`。
- [x] `PUT /api/me/avatar`：校验 key 归属当前用户、`HeadObject` 校验类型/大小/存在性，更新 `user.image` 并尽力清理旧对象。
- [x] 项目成员、评论作者、活动操作人的 DTO 增加 `imageUrl` 字段，对应 repository 联表查询 `user.image` 并由 service/mapper 拼出完整 URL。
- [x] 补充共享错误码、后端中英文文案、单元测试与集成测试。

## P8.6.3 昵称与密码修改

- [x] `PATCH /api/me` 修改昵称（`trim`、非空、长度上限，复用共享 schema），返回最新资料。
- [x] 密码修改复用 Better Auth `changePassword`（`POST /api/auth/change-password`）：校验当前密码、新密码规则，可选是否吊销其他会话，并按敏感操作纳入限流。
- [x] 仅通过 GitHub 登录、尚未设置密码的账号调用改密码时返回明确业务错误（不暴露内部异常）。
- [x] 前端表单校验（`react-hook-form` + zod）、提交中禁用防重复提交、成功与失败 toast。

## P8.6.4 用户注销（删除账号）

- [x] `DELETE /api/me`：服务端要求明确确认信息（不接受无条件删除），并纳入敏感操作限流（3 次 / 分钟）。
- [x] 注销语义已按组织场景调整（完整语义见 18.13）：组织 owner 与拥有组织项目的用户被拦截并提示先转让或解散；其余用户在同一事务内先删除其个人任务（`project_id IS NULL`）再删除用户行，个人项目随 `project.owner_id` 级联清理，组织内项目、任务、评论与活动记录保留并将创建者引用置空，随后使当前会话失效、清理 Cookie 并尽力删除头像对象（失败仅告警）。
- [x] 设置页提供危险区域与二次确认弹窗，明确告知注销的影响范围（个人任务与个人项目会被删除，组织内内容保留，评论与活动的作者显示为「已注销用户」）；组织 owner 或组织项目 owner 注销被拦截时展示对应错误提示；成功后清理前端私有查询缓存并跳转登录页。
- [x] 验证并测试注销结果（组织感知阻断、个人数据清理、组织内容保留且创建者置空）、会话失效与重复注销行为。

## P8.6.5 GitHub 登录

- [x] Better Auth 启用 `socialProviders.github`，新增 `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` 配置与 `.env.example` 说明；未配置时禁用 GitHub 登录入口，不阻断应用启动。
- [x] 登录页与注册页增加「使用 GitHub 登录」按钮，调用 `authClient.signIn.social` 并透传安全的站内 `redirect` 参数（复用 `getSafeRedirect`）。
- [x] 明确同邮箱已有账号的处理策略，避免账号被静默接管；回调失败或用户取消时给出本地化提示。
- [x] 配置与回调流程的测试与人工验证。

## P8.6.6 前端用户菜单、头像展示与设置页

- [x] 重做 `UserMenu`：右上角展示头像与昵称，鼠标悬浮或点击展开悬浮框，包含「用户设置」入口与「退出登录」；支持键盘操作与移动端点击。
- [x] 新增 `UserAvatar` 组件：有头像显示图片，无头像或加载失败显示昵称首字母；在项目成员列表、任务评论、活动记录、任务负责人等展示用户的位置统一使用。
- [x] 新增 `_auth/settings` 设置页与 `features/settings`：头像上传（选图、居中裁剪压缩、预览、保存）、昵称修改、密码修改、注销账号危险区。
- [x] `fetchSession` 改走 `GET /api/me`，`SessionUser` 增加 `name` 与 `imageUrl`；头像等资料变更后刷新会话缓存并失效成员/评论/活动相关查询缓存。
- [x] 补充中英文文案、加载 / 错误态与前端测试。

## P8.6.7 深色模式（黑暗模式）

- [x] Tailwind v4 使用 class 策略切换深色模式（`@custom-variant dark`），定义深色主题 CSS 变量（背景、卡片、边框、输入、主色、危险色等）。
- [x] 主题状态支持「浅色 / 深色 / 跟随系统」三态并持久化到 `localStorage`，监听 `prefers-color-scheme` 变化；如引入客户端状态库优先使用白名单中的 `zustand`。
- [x] 首屏渲染前应用主题，避免刷新闪烁；同步 `color-scheme` 与页面背景色。
- [x] 顶部提供主题切换入口，检查 Dialog / Toast / Skeleton / 表单等组件在深色下的对比度与可读性，并补充测试。

### 阶段完成条件

- 用户可以在设置页修改头像、昵称、密码并注销账号，全站展示用户头像。
- 用户可以通过 GitHub 登录，回调失败等异常有明确提示。
- 支持浅色 / 深色 / 跟随系统主题切换，刷新无闪烁。
- 头像上传、注销账号、密码修改等接口具备权限校验、限流与自动化测试。

### 实现说明

- **MinIO 初始化**：`minio-init` 容器在 MinIO 健康后创建 `taskflow-media` bucket、设置公共读（`mc anonymous set download`）并通过 `docker/minio/cors.xml` 配置允许前端源 `http://localhost:5173` 的 GET / HEAD / PUT 跨域直传。
- **注销级联范围**（已按组织能力调整，完整语义见 18.13）：删除前校验确认邮箱；组织 owner 或拥有组织项目的用户被 `409` 拦截（`ORGANIZATION_OWNER_CANNOT_LEAVE` / `ORGANIZATION_MEMBER_OWNS_PROJECTS`）；其余用户在同一事务内先删除其个人任务、再删除用户行，个人项目及其任务随 `project.owner_id` 级联清理，通知、会话、账号、组织 / 项目成员关系随外键级联清理，组织内项目、任务、评论、活动与附件保留且创建者引用 `SET NULL`；删除成功后过期会话 Cookie，并尽力删除 S3 头像对象（失败仅记录 warn 日志）。
- **GitHub 账号关联**：开启 Better Auth `accountLinking` 对可信提供者的同邮箱自动关联并关闭 `requireLocalEmailVerified`，避免 `account_not_linked` 阻塞登录；OAuth 回调后的头像 URL 为外部完整地址时原样返回，不拼接对象存储前缀。
- **主题存储**：主题偏好持久化到 `localStorage` 的 `taskflow.theme`（取值 `light` / `dark` / `system`，非法或读取异常回退 `system`），由 `index.html` 内联脚本在首屏渲染前应用，避免刷新闪烁。

---

# 16. P9：部署与生产环境

**目标：让应用能够稳定部署、运行和维护。**

**优先级：P1。**

## P9.1 容器化

- [x] 为后端建立 Dockerfile。
- [x] 优化构建过程。
- [x] 区分构建环境与运行环境。
- [x] 使用非 root 用户运行应用。
- [x] 配置运行时环境变量。
- [x] 验证容器启动。
- [x] 验证容器退出。

## P9.2 开发环境编排

- [x] 使用 Docker Compose 管理本地依赖。
- [x] 配置 PostgreSQL。
- [x] 配置 Redis。
- [x] 配置健康检查。
- [x] 配置数据持久化。
- [x] 验证服务启动顺序。

## P9.3 数据库部署

- [x] 明确迁移执行方式。
- [x] 验证新环境初始化。
- [x] 验证增量迁移。
- [x] 设计数据库备份。
- [x] 设计恢复流程。
- [x] 明确数据库连接池配置。

## P9.4 CI

- [x] 配置依赖安装。
- [x] 配置格式检查。
- [x] 配置 TypeScript 检查。
- [x] 配置自动化测试。
- [x] 配置应用构建。
- [ ] 验证 PR 检查流程。

## P9.5 可观测性

- [x] 统一日志格式（生产环境使用 pino + nestjs-pino 输出 JSON 结构化日志）。
- [x] 记录请求耗时（访问日志中间件）。
- [x] 记录错误（全局异常过滤器记录堆栈与上下文）。
- [x] 增加基础健康检查（`GET /api/health/live` 与 `GET /api/health/ready` 双探针）。
- [x] 检查数据库连接状态（就绪探针执行 `SELECT 1`，失败返回 503）。
- [x] 检查 Redis 连接状态（就绪探针执行 Redis `PING`，失败返回 503；未配置 Redis 时视为就绪）。
- [ ] 根据需求增加指标采集。

## P9.6 生产安全

- [x] 检查环境变量（zod 启动校验，敏感配置不入库）。
- [x] 检查 Cookie 安全属性（`httpOnly: true`、`sameSite: 'lax'`，`secure` 跟随 `BETTER_AUTH_URL` 的 HTTPS 协议）。
- [x] 检查跨域策略（`CORS_ORIGINS` 在环境变量校验阶段规范化去重，同时用于 CORS 与 Better Auth `trustedOrigins`）。
- [x] 检查认证接口限流（P6.4）。
- [x] 检查敏感信息日志（5xx 隐藏堆栈；访问日志不记录 headers / body；认证路由已接入访问日志）。
- [ ] 检查依赖安全更新。
- [x] 明确备份与恢复策略。

### 阶段完成条件

应用能够通过明确的流程部署。

部署失败能够定位原因。

数据库迁移、备份与恢复有可执行的操作流程。

---

# 17. P10：高级功能与性能优化

**目标：在实际需求驱动下提升系统能力。**

**优先级：P2。**

这一阶段没有固定的全部完成要求。

## P10.1 搜索优化

- [ ] 分析任务搜索的实际查询计划。
- [ ] 检查索引使用情况。
- [ ] 根据需要优化关键词搜索。
- [ ] 根据数据规模评估 PostgreSQL 全文搜索。
- [ ] 只有在需求明确时才引入独立搜索服务。

## P10.2 数据库性能

- [ ] 分析慢查询。
- [ ] 使用 `EXPLAIN ANALYZE`。
- [ ] 检查索引设计。
- [ ] 检查连接池配置。
- [ ] 检查分页查询性能。
- [ ] 避免 N+1 查询。
- [ ] 根据实际负载评估优化收益。

## P10.3 缓存优化

- [ ] 识别高频读取。
- [ ] 评估缓存命中率。
- [ ] 优化缓存失效策略。
- [ ] 检查缓存一致性。
- [ ] 验证 Redis 故障时的系统行为。

## P10.4 高级可靠性

- [ ] 根据需求引入 Outbox Pattern。
- [ ] 根据需求完善死信处理。
- [ ] 根据需求增加任务去重。
- [ ] 根据需求完善重试与退避。
- [ ] 根据需求增加分布式锁。
- [ ] 评估操作审计。
- [ ] 评估数据恢复能力。

## P10.5 扩展性

- [ ] 评估多实例部署。
- [ ] 评估数据库读写压力。
- [ ] 评估后台任务吞吐量。
- [ ] 评估是否需要独立 Worker 部署。
- [ ] 评估是否需要进一步拆分模块。

不提前为未经验证的规模设计复杂架构。

## P10.6 首页仪表盘

**目标：让登录后的首页成为任务工作台，直观呈现任务概况与近期进度。**

- [x] `task.completed_at` 字段与迁移（历史已完成任务以 `updated_at` 近似回填，进入已完成写当前时间，重新打开清空，仅状态实际变化时维护）。
- [x] 仪表盘查询按区块拆分为 4 个接口：`GET /api/dashboard/summary`（汇总指标 + 状态/优先级分布，单次 `GROUPING SETS` 扫描同时产出）、`GET /api/dashboard/trends`（近 N 天新建与完成趋势）、`GET /api/dashboard/projects`（项目总数/活跃数与 Top 5）、`GET /api/dashboard/upcoming`（即将到期 Top 6）；前端并行请求、先到的先展示。
- [x] 统计口径与任务列表一致（个人任务 + 所在项目全部任务），复用统一任务可见性条件；`timezone` 参数决定自然日边界，`trendDays` 支持 7–30 天（默认 7）。
- [x] 仪表盘各分区使用 Redis 短缓存（30s + TTL 抖动，按用户版本键失效），任务 / 项目 / 成员写操作会递增相关用户版本号；`packages/shared` 新增 Dashboard 契约，服务端新增 `DashboardModule` 与 `DashboardCacheService`。
- [x] 前端 `/` 登录后展示仪表盘（未登录仍为欢迎页），包含 KPI 卡片、趋势面积图（7/14/30 天切换）、状态环形图、优先级与项目条形图、即将到期列表；各区块独立加载/失败重试；图表配色使用 CSS 变量适配深色模式；默认登录后跳转 `/`。
- [x] 共享契约、服务端单测与独立测试库集成测试、前端 API / 格式化 / 私有缓存键测试。

---

# 18. 数据库设计规划

以下是后续可能需要的主要数据实体。

具体 Schema 应当在对应功能开始时设计，不需要现在一次性全部创建。

## 18.1 认证相关表

由 Better Auth 的实际配置与 Schema 决定。

通常涉及：

- 用户。
- 会话。
- 账号。
- 验证信息。

需要根据启用的认证方式确认实际所需的表和字段。

> P8.6 约定：用户资料继续复用 Better Auth `user` 表（`name` 存昵称、`image` 存头像对象 key）；GitHub 登录复用 `account` 表（`providerId = 'github'`），不新增表。注销账号已随组织能力改为「组织 owner / 组织项目 owner 拦截 + 事务内先删个人任务再删用户 + 组织内容保留并置空创建者」，见 18.13。

## 18.2 任务表

核心实体：

- 任务 ID。
- 标题。
- 描述。
- 状态。
- 优先级。
- 截止时间。
- 创建者。
- 项目 ID。
- 负责人。
- 创建时间。
- 更新时间。

其中项目 ID、负责人等字段可以在相应阶段再加入。

> 实际模型已随组织能力演进（`packages/db/src/schema/task.ts`）：`user_id` 改为可空并 `ON DELETE SET NULL`，个人任务由 `CHECK task_personal_requires_creator (project_id IS NOT NULL OR user_id IS NOT NULL)` 兜底；`assignee_id` 同样 `ON DELETE SET NULL`；`completed_at` 记录最近一次进入已完成状态的时间（P10.6），详见 18.13。

## 18.3 项目表

- 项目 ID。
- 名称。
- 描述。
- 创建者。
- 状态。
- 创建时间。
- 更新时间。

> 实际模型（`packages/db/src/schema/project.ts`）：`id` 为 UUIDv7 文本主键；`owner_id` 外键关联 `user.id` 并 `ON DELETE CASCADE`（个人项目随所有者注销删除）；`org_id` 为可空外键关联 `organization.id` 且 `ON DELETE RESTRICT`——为空即个人项目，非空为组织项目（创建后不可变更，组织下仍有项目时禁止删除组织）；`status` 为 `project_status` 枚举（`active` / `archived`，默认 `active`）；`name` 带 `CHECK project_name_non_empty`；索引 `project_owner_id_idx` 与 `project_org_id_created_at_idx (org_id, created_at)`。

## 18.4 项目成员表

- 项目 ID。
- 用户 ID。
- 角色。
- 加入时间。

实际模型（`packages/db/src/schema/project.ts`）：复合主键 `(project_id, user_id)` 防止同一用户重复加入同一项目（含并发场景）；部分唯一索引 `project_member_one_owner_uidx (project_id) WHERE role = 'owner'` 保证每个项目只有一个 owner（含并发转让，与组织成员表 18.11 同构）；`project_member_user_id_idx` 支撑按用户查询所属项目。

## 18.5 评论表

- 评论 ID。
- 任务 ID。
- 作者 ID。
- 内容。
- 创建时间。
- 更新时间。

## 18.6 活动记录表

- 活动 ID。
- 项目或任务关联。
- 操作者。
- 活动类型。
- 活动数据。
- 创建时间。

活动数据应避免保存不必要的敏感信息。

## 18.7 通知表

已随 P5 异步通知功能引入 `notification` 表，实际字段为：

- `id`：通知 ID（UUIDv7 文本主键）。
- `userId`：接收者（外键关联 `user.id`，用户删除时级联清理）。
- `type`：通知类型（`notification_type` 枚举，取值来自 `@repo/shared`）。
- `taskId`：关联任务（可选，任务删除时置空以保留历史通知）。
- `data`：通知负载（JSONB，保存标题、操作者、摘要等展示数据）。
- `readAt`：已读时间（`NULL` 表示未读）。
- `dedupeKey`：业务幂等键（与 `userId` 组成唯一索引，抵御队列重复投递）。
- `createdAt`：创建时间。

已读状态已随 P5.5 通知中心引入 `readAt` 字段（`NULL` 表示未读），标记已读时写入且不覆盖历史已读时间。

## 18.8 幂等键表

已随 P6.3 幂等性引入 `idempotency_key` 表，用于保存幂等创建请求的首次执行结果：

- `id`：记录 ID（UUIDv7 文本主键）。
- `userId`：请求用户（外键关联 `user.id`，用户删除时级联清理）。
- `scope`：业务作用域（`task.create` / `project.create`）。
- `key`：客户端传入的 `Idempotency-Key`。
- `requestHash`：请求体规范化后的 SHA-256 哈希，用于识别同键不同请求。
- `responseData`：首次成功响应数据（JSONB，可空），重放请求时原样返回。
- `createdAt`：创建时间（索引支撑按时间清理过期记录，默认保留 7 天）。

唯一索引 `idempotency_key_user_scope_key_uidx (user_id, scope, key)` 保证同一用户同一作用域同一幂等键只允许一条记录，并发提交由唯一索引串行化；幂等记录与业务写入处于同一事务，业务失败回滚后同一 key 可重新执行。

## 18.9 通知 Outbox 表

已随 P6.5 引入 `notification_outbox` 表，用于在业务事务内可靠暂存待发布的通知事件：

- `id`：事件 ID（UUIDv7 文本主键）。
- `payload`：通知队列负载（JSONB，`NotificationJobPayload`：`recipientId` / `type` / `taskId` / `dedupeKey` / `data`）。
- `attempts`：发布失败次数（默认 0）。
- `lastError`：最近一次发布失败原因（截断保存，便于排查）。
- `publishedAt`：成功入队时间（`NULL` 表示 pending，等待 `outbox-relay` 补发）。
- `createdAt`：创建时间。

索引 `notification_outbox_pending_idx (published_at, created_at)` 支撑按创建顺序扫描 pending 事件；重复发布由通知 `(user_id, dedupe_key)` 唯一约束与投递前相关性校验消化，接受 at-least-once 投递。

## 18.10 组织表

已随组织（前端展示为「团体」）功能引入 `organization` 表：

- `id`：组织 ID（UUIDv7 文本主键）。
- `name`：组织名称（非空，`CHECK organization_name_non_empty` 兜底空白名称）。
- `description`：组织描述（可空）。
- `createdAt` / `updatedAt`：创建 / 更新时间（`timestamptz`）。

## 18.11 组织成员表

`organization_member` 表记录用户与组织的关系：

- `orgId`：组织 ID（外键关联 `organization.id`，`ON DELETE CASCADE`，组织解散时清理）。
- `userId`：用户 ID（外键关联 `user.id`，`ON DELETE CASCADE`，用户注销时清理）。
- `role`：组织角色（`organization_role` 枚举 `owner` / `member`，默认 `member`）。
- `joinedAt`：加入时间（`timestamptz`）。

复合主键 `(org_id, user_id)` 防止同一用户重复加入同一组织；部分唯一索引 `organization_member_one_owner_uidx (org_id) WHERE role = 'owner'` 保证每个组织只有一个 owner（含并发转让）；`organization_member_user_id_idx` 支撑按用户查询所属组织。v1 不提供 `admin` 角色。

## 18.12 组织邀请表

`organization_invitation` 表保存一次性邀请链接：

- `id`：邀请 ID（UUIDv7 文本主键）。
- `orgId`：组织 ID（外键关联 `organization.id`，`ON DELETE CASCADE`）。
- `inviterId`：邀请人（外键关联 `user.id`，`ON DELETE CASCADE`，邀请人注销时清理其发出的邀请）。
- `token`：邀请令牌（全局唯一，32 字节随机数的 base64url 编码）。
- `expiresAt`：过期时间（创建后 7 天，`ORGANIZATION_INVITATION_TTL_MS`）。
- `acceptedAt` / `acceptedByUserId`：接受时间与接受者（接受者注销时 `ON DELETE SET NULL`，保留邀请历史）。
- `revokedAt`：撤销时间（可空）。
- `createdAt`：创建时间。

索引 `organization_invitation_org_id_created_at_idx (org_id, created_at)` 支撑按组织列出邀请并按创建时间排序；邀请状态不单独存列，由 `acceptedAt` / `revokedAt` / `expiresAt` 推导为 `pending` / `accepted` / `revoked` / `expired`。

## 18.13 创建者引用与账号注销

迁移 `20270102070527_durable_creator_refs` 将协作内容的创建者引用改为「可空 + `ON DELETE SET NULL`」，使组织内历史内容不随成员注销丢失：

- `task.user_id`：可空，`ON DELETE SET NULL`；`CHECK task_personal_requires_creator (project_id IS NOT NULL OR user_id IS NOT NULL)` 保证个人任务必须有创建者，项目任务允许创建者为空。
- `comment.author_id`、`activity.actor_id`、`task_attachment.uploader_id`：可空，`ON DELETE SET NULL`。
- `task.assignee_id`：不在本次迁移内，早已是可空 `ON DELETE SET NULL`（负责人随成员退出 / 被移除 / 注销置空）。
- 其余引用保持原行为：`project.owner_id`、`organization_invitation.inviter_id`、`organization_member.user_id` 为 `ON DELETE CASCADE`，`organization_invitation.accepted_by_user_id` 为 `ON DELETE SET NULL`。

账号注销（`DELETE /api/me`）语义：

- 前置拦截：当前用户是任一组织 owner 时返回 `409 ORGANIZATION_OWNER_CANNOT_LEAVE`；拥有任一组织项目（`project.org_id IS NOT NULL` 且 `owner_id = 当前用户`）时返回 `409 ORGANIZATION_MEMBER_OWNS_PROJECTS`；两类情况都需先转让所有权（组织 owner 转让组织所有权或解散组织，组织项目 owner 转让项目所有权）。
- 删除过程在单个事务内完成：先删除该用户的个人任务（`project_id IS NULL`；否则删除用户置空 `user_id` 会触发 `task_personal_requires_creator`），再删除 `user` 行；个人项目及其任务随 `project.owner_id` 级联删除，通知、会话、账号、组织 / 项目成员关系随外键级联清理。
- 组织内容保留：组织内项目、任务、评论、活动与附件不随成员注销删除，创建者 / 作者 / 操作者 / 上传者引用置空；API 对可空创建者字段（`task.userId`、`comment.authorId` / `authorName` / `authorImageUrl`、`activity.actorId` / `actorName`、`taskAttachment.uploaderId`）返回 `null`，前端仅在评论与活动记录中将空作者展示为「已注销用户」（任务不展示创建者）。
- 事务提交后尽力删除头像对象（失败仅告警），并递增共同项目成员的缓存版本。

## 18.14 数据库设计约定

- 优先使用数据库约束保证数据正确性。
- 为真实查询路径设计索引。
- 明确外键和删除行为。
- 统一时间字段的语义。
- 根据业务需求选择软删除或物理删除。
- 通过迁移管理结构变更。
- 不要仅为了类型方便而忽略数据库约束。

---

# 19. API 设计约定

以下约定用于后续业务 API。

具体路由可以根据项目当前结构调整。

## 19.1 任务 API

| 方法   | 路径             | 用途         |
| ------ | ---------------- | ------------ |
| POST   | `/api/tasks`     | 创建任务     |
| GET    | `/api/tasks`     | 查询任务列表 |
| GET    | `/api/tasks/:id` | 查询任务详情 |
| PATCH  | `/api/tasks/:id` | 更新任务     |
| DELETE | `/api/tasks/:id` | 删除任务     |

## 19.2 项目 API

| 方法   | 路径                                   | 用途                         |
| ------ | -------------------------------------- | ---------------------------- |
| POST   | `/api/projects`                        | 创建项目（`orgId` 可空）     |
| GET    | `/api/projects`                        | 查询项目列表（`orgId` 筛选） |
| GET    | `/api/projects/:id`                    | 查询项目详情                 |
| PATCH  | `/api/projects/:id`                    | 更新项目（不含 `orgId`）     |
| DELETE | `/api/projects/:id`                    | 删除项目                     |
| GET    | `/api/projects/:id/members`            | 查询项目成员                 |
| POST   | `/api/projects/:id/members`            | 按邮箱添加项目成员           |
| DELETE | `/api/projects/:id/members/:userId`    | 移除项目成员                 |
| POST   | `/api/projects/:id/transfer-ownership` | 转让项目所有权               |
| GET    | `/api/projects/:id/activities`         | 查询项目活动记录（游标分页） |

- 项目任务通过 `POST /api/tasks` 的 `projectId` 归属项目（为空即个人任务），评论、附件等嵌套接口沿 `/api/tasks/:id/...`。
- 创建项目时 `orgId` 缺省 / `null` 为个人项目；传组织 ID 要求调用者是该组织成员（否则 `404 ORGANIZATION_NOT_FOUND`）。`orgId` 仅创建时写入，PATCH 不可修改（不支持组织间迁移）。
- 项目列表 `orgId` 查询参数：缺省返回全部可见项目；`personal` 只返回个人项目（`org_id IS NULL`）；传组织 ID 要求调用者为该组织成员（否则 `404 ORGANIZATION_NOT_FOUND`）并只返回该组织项目。
- 添加项目成员：目标邮箱须对应已注册用户（否则 `404`）；组织项目要求目标同时是组织成员（否则 `400 PROJECT_MEMBER_MUST_BE_ORG_MEMBER`）；重复添加返回 `409 PROJECT_MEMBER_EXISTS`；该接口纳入按 IP 限流（10 次 / 分钟）。
- 移除项目成员：仅项目 owner 可操作，不能移除项目 owner（`409 PROJECT_OWNER_CANNOT_BE_REMOVED`）、不能移除非成员（`404 NOT_FOUND`，`project.error.member_not_found`）；移除与转让所有权都先锁项目行并在锁内重新校验调用者仍是 owner，避免并发下出现两个 owner 或归属指向非成员。
- 转让项目所有权：`POST /api/projects/:id/transfer-ownership`（body `{ userId }`），目标必须是项目成员（否则 `404 NOT_FOUND`，`project.error.member_not_found`），原 owner 降为 `member`、目标成为 `owner`；自转让直接返回当前项目。

## 19.3 HTTP 状态码

根据实际语义使用：

- `200 OK`：请求成功。
- `201 Created`：资源创建成功。
- `204 No Content`：请求成功且不需要响应体。
- `400 Bad Request`：请求格式或参数不合法。
- `401 Unauthorized`：未通过身份认证。
- `403 Forbidden`：已认证，但无权执行操作。
- `404 Not Found`：资源不存在，或根据安全策略不向调用者暴露其存在。
- `409 Conflict`：发生业务冲突。
- `422 Unprocessable Content`：请求格式正确，但内容无法通过相应的语义验证时可以使用。
- `429 Too Many Requests`：触发限流。
- `500 Internal Server Error`：未预期的服务端错误。

项目应统一错误处理规则，避免同类问题在不同接口中返回完全不同的响应格式。

## 19.4 分页

初期可以使用基于页码的分页：

- `page`
- `pageSize`

需要验证：

- 页码是否合法。
- 每页数量是否在允许范围内。
- 排序字段是否在允许范围内。
- 排序方向是否有效。

当数据规模和查询需求发生变化时，再评估游标分页。

## 19.5 命名与时间约定

- URL：统一 `/api` 前缀；资源集合使用复数名词（`/api/tasks`、`/api/projects`）；路径使用小写 kebab-case；资源标识使用 `:id`；不使用动词表达操作，优先使用 HTTP 方法语义；嵌套资源只表达从属关系（如 `/api/tasks/:id/comments`），层级不超过两层。
- JSON 字段：请求体与响应体统一 camelCase；数据库列名统一 snake_case；同一概念在 API 与数据库中保持语义一致。
- 时间字段：业务表统一使用 `timestamp(..., { withTimezone: true })`（PostgreSQL `timestamptz`）；API 请求与响应统一使用 ISO 8601 UTC 字符串（如 `2026-12-19T12:00:00.000Z`）；入参允许带时区偏移的 ISO 8601 字符串，由服务端转换为 UTC 存储。Better Auth 生成的四张表保持其默认 `timestamp` 结构，不改为 `timestamptz`。

## 19.6 空值与缺失字段

- 响应体始终返回全部字段；无值的可空字段返回 `null`，不使用省略字段或 `undefined`。
- 创建接口中，可空且可选的字段省略与传 `null` 等价，均存为 `null`；非空字段必须提供且不能为 `null`。
- 更新接口（PATCH）采用部分更新：未出现的字段表示不修改；显式传入 `null` 表示清空该可空字段；向非空字段传 `null` 返回校验错误（`400 VALIDATION_ERROR`）。

## 19.7 资源权限约定

- 认证只回答“当前请求是谁”（`AuthGuard` + `@CurrentUser()`）；授权由业务 Service 层基于可信的 `user.id` 完成。
- 客户端传入的 `user_id` / `ownerId` 等归属字段一律不可信，创建时由服务端写入当前用户。
- 单资源读写、更新、删除必须带所有权或成员资格条件查询；资源不存在与无权访问统一返回 `404`（`ErrorCode.NotFound`），不暴露资源是否存在。
- 列表查询必须限定在当前用户可见范围内，禁止先全表查询再在应用层过滤。

## 19.8 幂等键约定

- `POST /api/tasks` 与 `POST /api/projects` 支持可选请求头 `Idempotency-Key`（1–128 位可见 ASCII 非空白字符），缺省时行为与普通请求一致（仍走事务，不落幂等记录）。
- 幂等作用域按「用户 + 业务动作（`task.create` / `project.create`）+ key」隔离；同键同请求体重放首次成功响应，不重复创建资源、不重复触发缓存失效与通知发布等后置副作用。
- 同键不同请求体返回 `409`，`code: "IDEMPOTENCY_KEY_CONFLICT"`、`messageKey: "idempotency.error.key_conflict"`；并发同键请求由 `idempotency_key` 唯一索引串行化，仅实际执行一次；首次请求失败回滚后同一 key 可重试。

## 19.9 限流约定

- 认证接口（`POST /api/auth/sign-in/email` 5 次 / 分钟、`POST /api/auth/sign-up/email` 3 次 / 分钟）由 Better Auth 按 IP 维度内存限流，超限返回 `429`（使用 Better Auth 自身错误响应格式）。
- 敏感业务操作由 `RateLimitGuard` 按客户端 IP 维度做 Redis 令牌桶限流（如 `POST /api/projects/:id/members` 10 次 / 分钟）：桶容量为 `limit`（允许的突发请求数），每 `windowMs` 匀速补满 `limit` 个令牌；Redis 中按 `rate-limit:{name}:{ip}` 存储令牌数与上次补充时间，键 TTL 为 `windowMs`，Lua 脚本通过 ioredis `defineCommand` 注册为自定义命令 `tfRateLimitConsume` 在 Redis 服务端原子执行并用 Redis `TIME` 计时（每连接首次发送脚本体，之后仅发送 SHA1 走 `EVALSHA`，遇 `NOSCRIPT` 自动回退并重新缓存），多实例共享同一令牌桶。
- 限流接口响应统一携带 `RateLimit-Limit`（桶容量）、`RateLimit-Remaining`（消费后剩余整令牌数）、`RateLimit-Reset`（按剩余令牌补满所需时间向上取整的秒数）响应头（CORS 已暴露给浏览器）；超限返回标准 `ApiResponse`：`code: "TOO_MANY_REQUESTS"`、`messageKey: "common.too_many_requests"`，并额外在响应头携带以秒为单位的 `Retry-After`（距补出下一个令牌的时间向上取整，最小 1 秒）。
- 不同 IP 的令牌桶互相隔离；Redis 未配置、未就绪或命令失败时降级为单实例进程内令牌桶（仍按 IP 限流并返回 `Retry-After`），多实例部署需保证 `REDIS_URL` 可用以获得全局限流。

## 19.10 用户资料与账号 API

| 方法   | 路径                        | 用途                                  |
| ------ | --------------------------- | ------------------------------------- |
| GET    | `/api/me`                   | 查询当前用户完整资料（含 `imageUrl`） |
| PATCH  | `/api/me`                   | 修改昵称                              |
| POST   | `/api/me/avatar/upload-url` | 获取头像预签名上传地址与 `objectKey`  |
| PUT    | `/api/me/avatar`            | 提交已上传的 `objectKey` 并更新头像   |
| DELETE | `/api/me`                   | 注销当前账号（需明确确认信息）        |

- 密码修改与 GitHub 登录复用 Better Auth 接口：`POST /api/auth/change-password`、`POST /api/auth/sign-in/social`。
- 头像对象 key 格式为 `avatars/{userId}/{id}.{ext}`，服务端必须校验 key 归属当前用户后再更新 `user.image`。
- 注销账号成功后清理当前会话与 Cookie，前端清空私有查询缓存并跳转登录页；组织 owner 或组织项目 owner 注销会被 `409` 拦截，完整语义见 18.13。

## 19.11 组织 API

| 方法   | 路径                                           | 用途                                          | 权限     |
| ------ | ---------------------------------------------- | --------------------------------------------- | -------- |
| POST   | `/api/organizations`                           | 创建组织（创建者成为 `owner`）                | 登录用户 |
| GET    | `/api/organizations`                           | 查询当前用户所属组织列表                      | 登录用户 |
| GET    | `/api/organizations/:id`                       | 查询组织详情                                  | 组织成员 |
| PATCH  | `/api/organizations/:id`                       | 修改组织名称 / 描述                           | owner    |
| DELETE | `/api/organizations/:id`                       | 解散组织（要求组织下无项目）                  | owner    |
| GET    | `/api/organizations/:id/members`               | 查询组织成员列表                              | 组织成员 |
| DELETE | `/api/organizations/:id/members/:userId`       | 移除组织成员                                  | owner    |
| POST   | `/api/organizations/:id/leave`                 | 主动退出组织                                  | 组织成员 |
| POST   | `/api/organizations/:id/transfer-ownership`    | 转让组织所有权                                | owner    |
| POST   | `/api/organizations/:id/invitations`           | 创建邀请链接                                  | owner    |
| GET    | `/api/organizations/:id/invitations`           | 查询待接受邀请列表                            | owner    |
| GET    | `/api/organizations/invitations/:token`        | 预览邀请（组织名 / 邀请人 / 状态 / 过期时间） | 登录用户 |
| POST   | `/api/organizations/invitations/:token/accept` | 接受邀请加入组织                              | 登录用户 |
| DELETE | `/api/organizations/invitations/:id`           | 撤销尚未接受的邀请                            | owner    |

- **访问公式**：用户可见项目 = `project_member`（当前用户是项目成员）`AND`（`project.org_id IS NULL` 或当前用户是 `organization_member`）。组织成员身份本身不授予组织内任何项目的访问权，组织 owner 也不例外；无权限与不存在统一 `404`。同一条件（`projectOrganizationGate`）复用于项目列表 / 详情、任务可见性、项目活动与仪表盘统计。
- **组织角色与权限**：仅 `owner` / `member` 两种角色；组织级写操作（修改、解散、移除成员、转让、邀请管理）仅 owner 可执行，非 owner 调用返回 `403 FORBIDDEN`，非成员访问一律 `404 ORGANIZATION_NOT_FOUND`。
- **创建限制与限流**：每个用户最多拥有 10 个组织（`ORGANIZATION_MAX_OWNED_PER_USER`），超出返回 `409 ORGANIZATION_LIMIT_REACHED`；`POST /api/organizations`（10 次 / 分钟）、创建 / 接受邀请（各 20 次 / 分钟）、`POST /api/projects/:id/members`（10 次 / 分钟）与 `DELETE /api/me`（3 次 / 分钟）按客户端 IP 限流（见 19.9）。
- **邀请生命周期**：owner 生成 7 天有效的一次性链接（令牌全局唯一，前端拼接为 `/invite/<token>`）；受邀者登录后可预览状态并接受成为 `member`。接受在事务内对邀请行加锁，同一邀请只允许一人接受，同一用户重复接受幂等返回其组织，已被他人接受 / 撤销 / 过期的邀请返回 `404 ORGANIZATION_INVITATION_INVALID`（预览仍返回对应 `accepted` / `revoked` / `expired` 状态）；owner 只能撤销尚未接受的邀请；组织解散或邀请人注销时邀请随之清理。
- **退出 / 移除成员**：owner 不能退出组织、也不能被移除（`409 ORGANIZATION_OWNER_CANNOT_LEAVE`），需先转让所有权；拥有组织内项目的成员退出或被移除时返回 `409 ORGANIZATION_MEMBER_OWNS_PROJECTS`，需先转交项目；退出 / 移除在同一事务内清理其组织成员行、在所属组织项目中的 `project_member` 行，并置空其在那些项目任务上的负责人（先锁任务行以与任务分配串行化），随后递增受影响成员缓存版本；被移除者立即失去组织项目与任务可见性。
- **转让组织所有权**：目标必须是组织成员（否则 `404 ORGANIZATION_MEMBER_NOT_FOUND`），原 owner 降为 `member`、目标成为 `owner`（自转让直接返回当前组织）；转让组织所有权不改动任何项目的 `owner_id`。
- **解散组织**：仅 owner 可执行；组织下仍有项目时返回 `409 ORGANIZATION_HAS_PROJECTS`，需先删除该组织下全部项目（项目不支持移出组织）；解散后成员与邀请随外键级联清理，组织记录物理删除。
- **错误码与 HTTP 状态**：`ORGANIZATION_NOT_FOUND`（404）、`ORGANIZATION_MEMBER_NOT_FOUND`（404）、`ORGANIZATION_INVITATION_INVALID`（404）、`ORGANIZATION_OWNER_CANNOT_LEAVE`（409）、`ORGANIZATION_MEMBER_OWNS_PROJECTS`（409）、`ORGANIZATION_HAS_PROJECTS`（409）、`ORGANIZATION_LIMIT_REACHED`（409）、`PROJECT_MEMBER_MUST_BE_ORG_MEMBER`（400）；提示文案由服务端语言包按 `MessageKey` 返回，前端在 `/organizations`（导航文案「团体」）、`/organizations/:id` 与 `/invite/<token>` 落地页展示。

## 19.12 组织功能已知限制（v1）

- **组织 owner 不代管非成员项目**：项目权限只由 `project_member` 决定，组织 owner 对未加入的项目既不可见也不可管理，不能代为移除项目成员或转让项目；需由项目 owner 操作，或由 owner 先被加入该项目。
- **不支持组织间项目迁移 / 移出组织**：`project.org_id` 仅创建时写入，PATCH 不可修改，个人项目与组织项目之间也不能互转。
- **无组织级通知**：邀请、成员加入 / 移除、所有权转让与组织解散均不发送站内通知或邮件，仅通过页面与接口返回体现。
- **无组织头像、归档与 `admin` 角色**：组织仅有 `owner` / `member` 两种角色，不支持组织头像与归档，解散即物理删除；每个用户最多拥有 10 个组织。

---

# 20. GitHub Labels 规划(暂无)

# 21. 开发与提交规范

## 21.1 开发流程

每项任务按照以下流程执行：

1. 确认当前代码状态。
2. 明确本次任务的目标。
3. 检查相关代码和依赖。
4. 实施最小必要修改。
5. 执行针对性验证。
6. 检查是否引入额外复杂度。
7. 检查错误处理和边界条件。
8. 提交 Git。
9. 根据实际结果更新路线图。
10. 再进入下一项任务。

## 21.2 提交信息

推荐采用 Conventional Commits 风格。

提交信息应描述本次实际完成的改动，不要将多个无关任务混在同一个提交中。

## 21.3 代码审查

每次提交前检查：

- 是否正确处理失败情况。
- 是否存在不必要的抽象。
- 是否存在重复逻辑。
- 是否正确处理权限。
- 是否正确处理数据库约束。
- 是否有必要的测试。
- 是否泄露敏感信息。
- 是否影响其他工作区包。
- 是否需要更新迁移文件。

## 21.4 技术决策

对于重要的架构选择，应记录：

- 要解决的问题。
- 候选方案。
- 选择的方案。
- 选择原因。
- 已知限制。
- 未来可能需要重新评估的条件。

不需要为每个简单实现编写正式的架构决策记录。

---

# 22. 项目完成标准

## 22.1 MVP 完成标准

- [ ] 用户能够注册和登录。
- [ ] 用户能够退出登录。
- [ ] 会话管理正常。
- [ ] 用户能够创建任务。
- [ ] 用户能够查询任务。
- [ ] 用户能够更新任务。
- [ ] 用户能够删除任务。
- [ ] 任务列表支持分页与筛选。
- [ ] 任务访问权限正确。
- [ ] 数据库迁移流程完整。
- [ ] API 错误处理统一。
- [ ] 核心业务测试通过。
- [ ] 前端能够完成核心业务操作。
- [ ] 项目能够在开发环境中稳定运行。

## 22.2 工程质量标准

- [ ] TypeScript 检查通过。
- [ ] 代码质量检查通过。
- [ ] 自动化测试能够执行。
- [ ] 环境变量有明确的管理方式。
- [ ] 数据库连接生命周期正确。
- [ ] 数据库迁移可重复执行或明确记录迁移状态。
- [ ] 权限检查位于可信的服务端边界。
- [ ] 敏感信息不会出现在普通日志中。
- [ ] 关键错误可以定位。
- [ ] 项目具有基本的部署说明。

## 22.3 生产化标准

- [ ] 应用能够容器化部署。
- [ ] CI 能够验证关键质量指标。
- [ ] 数据库备份和恢复流程明确。
- [ ] 有基本的健康检查。
- [ ] 有明确的日志与错误排查方式。
- [ ] 核心接口具备合理的安全保护。
- [ ] 重要业务操作考虑幂等性与并发。
- [ ] 后台任务能够处理失败与重试。
- [ ] 系统在关键依赖暂时不可用时具有明确的失败行为。

---

# 23. 当前开发进度与下一步

根据目前的开发记录（截至最新提交）：

## 已完成

- [x] P0：项目初始化与基础设施。
- [x] P1.1 主体：`@repo/db` 连接工厂、应用侧 `db` / `pool` 单例与生命周期管理、Drizzle Schema 与 Drizzle Kit 配置、Better Auth 四张表 Schema 与迁移文件并已在开发库执行。
- [x] P1.2 主体：Better Auth 初始化与 Drizzle Adapter、`/api/auth/*` 挂载（GET / POST、请求体解析、Cookie 与错误响应已验证）、邮箱密码注册 / 登录 / 退出人工验证、`/api/me`、`AuthGuard`、`@CurrentUser`。
- [x] P1.3 主体：`ZodValidationPipe`、统一响应拦截器、全局异常过滤器、错误码与 i18n 翻译、Request ID / 安全响应头 / 访问日志中间件、CORS 与优雅关闭。
- [x] 工程化：Biome、TypeScript、Vitest 脚本统一；`apps/server` 与 `@repo/shared` 单元测试 + `@repo/db` 独立测试库集成测试；本地 Docker Compose（Postgres + Redis）与健康检查。
- [x] P1 收尾：独立测试库与数据库基础测试、迁移状态检查与初始化 / 幂等 / 增量验证、Better Auth `trustedOrigins` 与 Cookie 安全配置、认证路由接入全局中间件、P1.3.4 URL / 时间 / 空值 / 权限约定（19.5–19.7）。
- [x] P2 任务管理核心功能：任务表模型与迁移（UUIDv7 文本主键、枚举、CHECK 非空标题、级联外键、三个用户维度索引）、创建 / 列表 / 详情 / 更新 / 删除 API、状态流转规则（非法转换 409）、任务模块分层与权限隔离，配套 shared 单测、服务端单测与独立测试库集成测试。
- [x] P2.1：调整 `drizzle.config.ts` 的 `schema` 入口，设计任务表并生成、审查、执行迁移（业务表时间字段使用 `timestamptz`）。
- [x] `apps/web` 骨架：i18n 语言包、`useLanguage`、ky `api-client` 与 `ApiError`。
- [x] P8.1–P8.4 前端 MVP 闭环：Vite + Tailwind + shadcn 风格基础组件与 TanStack Router 路由骨架、Better Auth 登录注册与 `_auth` 路由守卫、任务列表（筛选 / 搜索 / 排序 / 分页与 URL 同步）、任务创建与编辑弹窗、任务详情（状态切换仅展示合法流转、删除确认）、加载骨架屏 / 空态 / 错误重试 / 防重复提交 / 响应式布局与中英文切换；端到端冒烟（注册登录、任务 CRUD、状态流转、筛选分页、权限隔离与 404）通过。
- [x] P3 项目与协作：项目模型与 owner/member 成员角色、项目任务关联与访问控制、任务分配与成员移除联动、任务评论与活动记录 API，配套 shared 单测、服务端单测与独立测试库集成测试。
- [x] P8.5 协作界面：项目列表 / 详情、成员管理、任务项目归属与负责人、评论与活动记录展示及实时刷新。
- [x] P4 Redis 与缓存：Redis 基础设施（`RedisService` / `createRedisClient` 快速失败与重连退避、优雅关闭）、基础缓存操作（`CacheService` 字符串 / JSON / TTL / `INCR` / `SET NX` 锁与 Lua 释放）、任务列表与详情缓存（`TaskCacheService`、版本化 key、TTL 抖动与负缓存）、写路径版本化失效与跨模块一致性（任务与项目成员 / 项目删除联动失效、失败降级），配套单元测试与真实 Redis 集成测试。
- [x] P5 异步任务与消息处理：BullMQ 基础设施（全局核心配置 + 业务队列内聚、`taskflow-notifications` / `taskflow-schedules` 队列、Worker 阻塞连接与生产者快速失败连接、优雅关闭）、异步通知（`task_assigned` / `task_commented` / 到期提醒 / 每日摘要，`notification` 表唯一约束幂等与相关性校验）、到期扫描与每日摘要（`upsertJobScheduler` 固定 id 幂等注册、UTC 02:00 摘要与 24h 回看延迟补偿）、失败重试（3 次指数退避、`UnrecoverableError`、30s / 60s 超时、failed 保留排查），配套单元测试与真实 Redis 集成测试。
- [x] P5.5 通知中心：`notification.readAt` 迁移、通知查询 / 未读数 / 单条已读 / 全部已读 API 与用户隔离、前端 `features/notifications`、AppHeader 铃铛与 `/notifications` 页面、TanStack Query 30s 轮询与窗口聚焦刷新、退出登录私有缓存清理，配套共享契约与前后端测试。
- [x] P6 可靠性与并发控制：任务 / 评论 / 项目写入纳入数据库事务并禁止事务内执行外部网络请求、任务更新行锁与事务内状态机 / 成员校验（成员移除联动加锁）、`Idempotency-Key` 幂等键与 `idempotency_key` 表及每日清理、认证 IP 限流（Better Auth）与敏感操作用户级内存限流（`RateLimitGuard` + `Retry-After`）、`notification_outbox` 表与即时发布 + 每 10s `outbox-relay` 兜底补发，配套 shared / db / server 单测与集成测试及端到端冒烟验证。
- [x] 通知中心 SSE 实时推送：后端全局 `RealtimeModule` 与 `NotificationRealtimeController` / `NotificationRealtimeService`（会话 Cookie 鉴权、未认证 401、按用户维护 SSE 连接、通知落库后推送 `notification:new`、心跳保活与断开清理、推送失败仅告警不影响作业、销毁时关闭连接配合优雅退出）、共享 `NOTIFICATION_REALTIME_EVENT` 与 `NotificationDto` 校验、前端单例 `EventSource` 订阅并 invalidate 现有通知查询（连接成功停止 30s 轮询、失败 / 断线恢复轮询、重连补齐断线事件）、单实例内存连接表（多实例广播留待 P10），配套服务单测、真实 HTTP SSE 集成测试、前端实时模块测试与端到端冒烟验证。
- [x] P8.6 用户设置、第三方登录与深色模式：MinIO 服务与初始化容器、`StorageModule`（预签名 PUT、`HeadObject` 校验、对象清理与公共 URL 拼接）、`GET/PATCH /api/me`、头像上传确认、昵称与密码修改（含仅 GitHub 账号无密码提示）、`DELETE /api/me` 确认邮箱 + 会话失效 + 级联清理 + 头像清理、项目成员 / 评论 / 活动 / 负责人头像展示、Better Auth GitHub 登录（同邮箱可信提供者自动关联、回调异常提示）、右上角用户菜单与 `/settings` 设置页（头像裁剪压缩上传、昵称、密码、危险区域）、浅色 / 深色 / 跟随系统主题切换（`taskflow.theme` 持久化与首屏防闪烁），配套共享契约、前后端测试与本地端到端冒烟验证。

- [x] P9 部署与生产环境：`packages/db/src/migrate.ts` 生产迁移入口（兼容 `pnpm deploy` 符号链接入口判断）与幂等迁移测试；`apps/server/Dockerfile` 多阶段非 root（`node`）镜像、`apps/web/Dockerfile` + `Caddyfile`（静态资源长期缓存、SPA 回退、`/api/*` 与 SSE 反代）；`docker-compose.prod.yml` 全栈编排（Postgres 19 + Redis 8 + 一次性 `migrate` + `server` + `web`，仅对外发布 Web 端口）；健康检查改为 `GET /api/health/live` / `GET /api/health/ready` 双探针并覆盖 Redis；生产结构化 JSON 日志（`pino` + `nestjs-pino`，关闭自动访问日志并脱敏敏感头）；`scripts/backup-db.sh` / `scripts/restore-db.sh`（`pg_dump -Fc` 归档校验、恢复前停服务与重建数据库、恢复后迁移与健康检查）；本机生产编排全流程演练（构建 → 迁移 → 启动 → 健康检查 → 备份 → 恢复 → 升级重启）；`.github/workflows/ci.yml`（`quality` + `docker` 冒烟两个 job）；`docs/deployment.md` 部署运维手册与 `PROJECT_SPEC.md` / `README.md` 同步。

- [x] P10.6 首页仪表盘：`task.completed_at` 迁移与回填、仪表盘 4 个拆分接口（汇总+状态/优先级同扫描、趋势、项目 Top、即将到期）、Redis 短缓存与写操作版本失效、前端 `/` 登录后仪表盘（KPI 卡片 + Recharts 图表 + 列表、7/14/30 天趋势切换、区块独立渐进加载、深色模式配色与默认登录跳转 `/`），配套 shared / server / db / web 测试。

## 当前阶段：P9 已完成，下一步 P10 高级功能与性能优化

- [x] P8.6：用户设置、第三方登录与深色模式（已完成）。
- [x] P9：部署与生产环境（已完成）。
- [x] P10.6：首页仪表盘（已完成）。
- [ ] P10：高级功能与性能优化（进行中，按实际需求推进其余项）。

## 接下来的执行顺序

1. 按 P10 高级功能与性能优化推进（P7 贯穿所有阶段；P9 中「根据需求增加指标采集」「检查依赖安全更新」保持未勾选，「验证 PR 检查流程」需推送 GitHub 后在 Actions 确认再勾选）。
2. 保持本路线图勾选状态与代码同步。

具体执行时，应先核对仓库的最新提交，跳过已经完成的工作，不重复实施已有功能。

---

# 24. 最终开发策略

TaskFlow 采用渐进式开发。

第一步：让数据库和身份认证稳定工作（P1 已完成）。

第二步：完成任务管理核心功能（P2 已完成，含测试与权限边界）。

第三步：建立最小可用前端闭环（P8.1–P8.4），端到端验收 MVP（已完成）。

第四步：根据业务需求增加项目协作（P3 与 P8.5 已完成）。

第五步：引入 Redis 和后台任务（P4 与 P5 已完成），并完成通知中心（P5.5 已完成）。

第六步：深入解决事务、并发、幂等性和故障恢复问题（P6 已完成，并完成通知中心 SSE 实时推送）。

第七步：完善用户设置、第三方登录与深色模式（P8.6 已完成）。

第八步：完善部署、CI 与可观测性（P9 已完成）。

第九步：根据实际运行情况优化性能和扩展能力（P10，下一步）。

**不以使用了多少技术作为项目成功标准，而以是否正确解决问题、是否能够验证结果、是否能够处理失败作为主要标准。**
