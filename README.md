# TaskFlow

一个基于 TypeScript Monorepo 的全栈任务协作应用：任务与项目管理、评论、通知、定时任务，并内置 AI 助手与知识库问答。

## 技术栈

- **工程化**：pnpm Workspace + Turborepo + Biome + TypeScript（`strict`）
- **前端** `apps/web`：Vite + React 19 + TanStack Router / Query + Tailwind CSS + shadcn/ui + Better Auth + Vercel AI SDK
- **后端** `apps/server`：NestJS（NodeAdapter）+ zod + Better Auth + BullMQ + ioredis + pino + S3 预签名上传
- **数据** `packages/db`：Drizzle ORM + PostgreSQL（pgvector）+ Redis
- **共享契约** `packages/shared`：响应结构、错误码、zod Schema 与分页工具

## 目录结构

```text
taskflow/
├── apps/
│   ├── server/      # NestJS 后端，@/* -> src/*
│   └── web/         # Vite + React 前端，@/* -> src/*
├── packages/
│   ├── db/          # Drizzle Schema、连接实例与迁移
│   └── shared/      # 前后端共享契约
├── docker/          # 初始化脚本与容器配置
├── docs/            # 部署运维等文档
├── docker-compose.dev.yml
├── docker-compose.prod.yml
└── AGENTS.md        # 开发规范与选型白名单
```

## 快速开始

需要 Node.js >= 24、pnpm 与 Docker。

```bash
pnpm install
cp .env.example .env
docker compose -f docker-compose.dev.yml up -d
pnpm dev
```

- 前端：http://localhost:5173
- 后端：http://localhost:3000/api

## 常用脚本

| 命令             | 说明               |
| ---------------- | ------------------ |
| `pnpm dev`       | 并行启动各应用开发 |
| `pnpm build`     | 按依赖顺序构建     |
| `pnpm typecheck` | 全量类型检查       |
| `pnpm test`      | 全量测试           |
| `pnpm lint`      | Biome 检查         |
| `pnpm format`    | Biome 格式化       |

## 更多

- 开发规范与接口约定见 [AGENTS.md](./AGENTS.md)
- 生产部署见 [docs/deployment.md](./docs/deployment.md)
