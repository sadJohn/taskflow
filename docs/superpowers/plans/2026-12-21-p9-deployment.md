# P9 部署与生产环境（本机完整演练）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 补齐生产容器镜像、`docker-compose.prod.yml` 全栈编排（Caddy + server + web + Postgres + Redis）、数据库迁移入口、Redis 健康检查、结构化 JSON 日志、备份/恢复脚本与 GitHub Actions CI，并在本机用生产编排完整演练「构建镜像 → 迁移 → 启动 → 健康检查 → 备份 → 恢复 → 升级重启」。

**Architecture:** 沿用 pnpm Workspace 结构，在仓库根作为 Docker build context 构建两个镜像：`apps/server/Dockerfile` 多阶段构建 NestJS 服务（含 `@repo/shared`、`@repo/db` 产物与迁移文件，生产阶段 `pnpm install --prod` 后以 `node` 非 root 用户运行）；`apps/web/Dockerfile` 用 Vite 构建静态资源后复制到 `caddy:2-alpine`，Caddy 同源提供 SPA 并反代 `/api/*` 到 `server:3000`（其中 `/api/notifications/stream` 为 SSE 长连接，单独 `flush_interval -1` 且不参与压缩）。`docker-compose.prod.yml` 通过 `migrate` 一次性服务（同一 server 镜像执行 `node packages/db/dist/migrate.js`）保证启动前完成迁移，`server` 仅暴露内部端口，`web` 对外发布 `${WEB_PORT:-8080}`。备份/恢复用仓库脚本调用容器内 `pg_dump -Fc` / `pg_restore`，CI 用 GitHub Actions 跑格式、类型、测试、构建与生产编排冒烟。

**Tech Stack:** Docker / Docker Compose、Caddy 2、Postgres 19、Redis 8、NestJS、Drizzle ORM（`drizzle-orm/node-postgres/migrator`）、nestjs-pino（pino + pino-http）、pnpm、GitHub Actions、bash。

**Spec:** `PROJECT_SPEC.md` 第 16 节 P9；本计划只做「零成本：本机完整演练」范围，不涉及云服务器与 MinIO 容器（对象存储保持可选，生产编排不启动 MinIO）。

## Global Constraints

- 包管理与命令一律使用 `pnpm`（`pnpm --filter` / `pnpm --filter ... add`），禁止 `npm` / `yarn`。
- 按需引入白名单：本计划仅允许新增 `nestjs-pino`、`pino`、`pino-http`（用于结构化日志）；其余能力用已有依赖、官方镜像与原生工具实现。
- TypeScript `strict: true`，禁止 `any`；只允许通过 `vi.mock` / `as unknown as` 在测试中构造桩对象。
- 不改动 `docker-compose.dev.yml`、现有业务接口语义与数据库 schema（本阶段无新增迁移）；不手改 `apps/web/src/routeTree.gen.ts`。
- 生产镜像要求：后端运行阶段使用非 root 用户 `node`（`id -un` 为 `node`），Web 运行阶段使用 `caddy` 用户；`server`、`postgres`、`redis` 不向宿主机发布端口，只发布 `web`。
- Node 版本对齐：Dockerfile 与 CI 使用 `node:24-alpine` / Node 24（`package.json` engines 为 `>=24`）；Postgres 用 `postgres:19-alpine`，Redis 用 `redis:8-alpine`。
- 禁止把真实密钥写入仓库：`.env.production` 不提交（`.gitignore` 已忽略 `.env.*`，仅放行 `.env.example` 与 `.env.production.example`）；备份目录 `backups/` 不提交。
- 现有开发/测试命令保持不变：`pnpm lint`、`pnpm format:check`、`pnpm typecheck`、`pnpm test`、`pnpm build`。
- 每个任务完成后先运行对应测试与 `pnpm lint`，**先展示改动，待用户审核确认后再执行 Commit**（不自行提交）。
- 生产演练统一使用命令前缀：`COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"`，脚本内部约定 `ENV_FILE` 默认 `.env.production`。
- 数据库连接池保持既有配置并在文档中明确：`max: 10`、`connectionTimeoutMillis: 5_000`、`idleTimeoutMillis: 30_000`，每个 server 容器一个连接池。

## Review Focus

- **Caddy 反代路径遗漏**：经 `http://localhost:8080` 访问 `/api/auth/*`、`/api/health/live`、`/api/health/ready` 或通知 SSE 端点 `/api/notifications/stream` 时，若未正确转发或被压缩/缓冲，注册/登录与通知实时推送不可用 —— 必须通过 Caddy 端口验证这些路径（Task 2 验证步骤）。
- **服务端口与运行用户泄漏**：`server` / `postgres` / `redis` 若发布到宿主机或被以 root 运行，生产安全检查不通过 —— 必须验证直连 `localhost:3000` 失败、`server` 内 `id -un` 为 `node`、`web` 内为 `caddy`（Task 2 验证步骤）。
- **前端 API 地址与 Cookie 源不一致**：`PUBLIC_ORIGIN`、`BETTER_AUTH_URL`、`CORS_ORIGINS` 与 Web 构建参数 `VITE_API_BASE_URL` 不一致时，浏览器会请求错误源或 Cookie 不生效 —— 必须通过 `http://localhost:8080` 完成注册/登录链路验证（Task 2 / Task 5 验证步骤）。
- **备份损坏与恢复中途失败**：`pg_dump` 失败留下半截文件、或恢复未先停服务/未 `--exit-on-error` 导致库半恢复 —— 脚本必须校验备份归档、恢复前停 `web`/`server` 并用标记数据验证恢复结果（Task 5 验证步骤）。
- **健康检查与迁移故障语义**：`/api/health/live` 若依赖数据库/Redis 则会在故障时误触发容器重启，`/api/health/ready` 在数据库或 Redis 故障时若不返回 503、Redis 未配置时未视为就绪、旧 `/api/health` 未移除，迁移失败时若 `server` 仍启动，都会掩盖故障 —— 控制器单测覆盖 live 不触依赖、ready 的 200/503 分支与旧端点 404，Redis 启停演练在 Task 3 验证，`migrate` 非零退出检查在 Task 2 验证。
- **日志重复或泄漏敏感头**：`pino-http` 自动访问日志与 `AccessLogMiddleware` 若同时开启会重复记录，且请求头可能带 `authorization`/`cookie` —— Task 4 单测断言 `autoLogging: false` 与 redact 规则，容器日志用 `jq` 验证为单行 JSON。

---

## 文件结构总览

**`packages/db`**

- 新增 `src/migrate.ts`：生产迁移执行入口（`runMigrations` + CLI）。
- 新增 `test/migrate.test.ts`：新库全量迁移、重复执行幂等与保留既有数据。

**`apps/server`**

- 新增 `Dockerfile`：多阶段构建，生产阶段非 root `node` 用户。
- 新增 `src/common/logging/pino.config.ts`：pino 配置纯函数。
- 修改 `src/app.module.ts`、`src/main.ts`：接入 `LoggerModule` 与 `nestjs-pino` Logger。
- 修改 `src/app.controller.ts`、`src/modules/redis/redis.service.ts`：健康检查改为 `/api/health/live`、`/api/health/ready` 双探针并覆盖数据库与 Redis。
- 新增 `test/common/logging/pino.config.test.ts`、`test/app.controller.test.ts`；修改 `test/modules/redis/redis.service.test.ts`。

**`apps/web`**

- 新增 `Dockerfile`、`Caddyfile`：构建静态资源并由 Caddy 提供 SPA 与反代。

**仓库根 / 运维**

- 新增 `docker-compose.prod.yml`、`.dockerignore`、`.env.production.example`。
- 新增 `scripts/backup-db.sh`、`scripts/restore-db.sh`。
- 修改 `.gitignore`：放行 `.env.production.example`，忽略 `backups/`。
- 新增 `.github/workflows/ci.yml`。
- 新增 `docs/deployment.md`；修改 `PROJECT_SPEC.md`、`README.md` 部署入口与进度。

---

### Task 1: 数据库迁移执行入口

**Files:**

- Create: `packages/db/src/migrate.ts`
- Test: `packages/db/test/migrate.test.ts`

**Interfaces:**

- Consumes: `createDatabase(connectionString)`（`packages/db/src/client.ts`）、`migrate`（`drizzle-orm/node-postgres/migrator`）。
- Produces:
  - `runMigrations(options: { connectionString: string; migrationsFolder: string }): Promise<void>`：创建连接池、执行迁移，`finally` 中关闭连接池。
  - CLI：`node packages/db/dist/migrate.js`；读取 `DATABASE_URL`（缺失抛错退出码 1）与可选 `MIGRATIONS_FOLDER`（缺省 `fileURLToPath(new URL('../drizzle', import.meta.url))`，构建后即 `/app/packages/db/drizzle`）；成功输出 `[migrate] 迁移完成: <migrationsFolder>`。
  - 模块被测试导入时不得自动执行 CLI（用 `process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href` 守卫，与 `src/migration-status.ts` 一致）。

- [ ] **Step 1: 编写迁移测试（先失败）**

`packages/db/test/migrate.test.ts` 使用独立库 `withDatabaseName(getTestDatabaseUrl(), 'taskflow_migrate_test')`（已在 `test/helpers/test-database.ts` 提供 `withDatabaseName` / `recreateTestDatabase` / `dropTestDatabase`），`migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url))`，`afterAll` 调用 `dropTestDatabase` 回收库：

```ts
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { sql } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { createDatabase } from '../src/client.js'
import { runMigrations } from '../src/migrate.js'
import {
  dropTestDatabase,
  recreateTestDatabase,
  withDatabaseName,
} from './helpers/test-database.js'
import { getTestDatabaseUrl } from './helpers/test-env.js'

const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url))
const migrateDbUrl = withDatabaseName(getTestDatabaseUrl(), 'taskflow_migrate_test')

async function countAppliedMigrations(): Promise<number> {
  const { db, pool } = createDatabase(migrateDbUrl)
  try {
    const result = await db.execute(
      sql`SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations`,
    )
    const parsed = Array.isArray(result) ? result[0] : result
    return Number((parsed as { rows: Array<{ count: number }> }).rows[0]?.count ?? 0)
  } finally {
    await pool.end()
  }
}

describe('runMigrations', () => {
  it('在新库执行全量迁移', async () => {
    await recreateTestDatabase(migrateDbUrl)
    await runMigrations({ connectionString: migrateDbUrl, migrationsFolder: migrationsFolder })

    const localCount = readdirSync(migrationsFolder, { withFileTypes: true }).filter((entry) =>
      entry.isDirectory(),
    ).length
    expect(await countAppliedMigrations()).toBe(localCount)

    const { db, pool } = createDatabase(migrateDbUrl)
    try {
      const result = await db.execute(sql`SELECT to_regclass('public."user"') AS table_name`)
      const parsed = Array.isArray(result) ? result[0] : result
      expect((parsed as { rows: Array<{ table_name: string | null }> }).rows[0]?.table_name).toBe(
        '"user"',
      )
    } finally {
      await pool.end()
    }
  })

  it('重复执行不报错且不重复应用，保留已有数据', async () => {
    const before = await countAppliedMigrations()
    const { db, pool } = createDatabase(migrateDbUrl)
    try {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS migration_marker (id integer PRIMARY KEY)`)
      await db.execute(sql`INSERT INTO migration_marker (id) VALUES (1) ON CONFLICT DO NOTHING`)
    } finally {
      await pool.end()
    }

    await runMigrations({ connectionString: migrateDbUrl, migrationsFolder: migrationsFolder })
    expect(await countAppliedMigrations()).toBe(before)

    const { db: verifyDb, pool: verifyPool } = createDatabase(migrateDbUrl)
    try {
      const result = await verifyDb.execute(
        sql`SELECT count(*)::int AS count FROM migration_marker`,
      )
      const parsed = Array.isArray(result) ? result[0] : result
      expect((parsed as { rows: Array<{ count: number }> }).rows[0]?.count).toBe(1)
    } finally {
      await verifyPool.end()
    }
  })
})

afterAll(async () => {
  await dropTestDatabase(migrateDbUrl)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/db test -- test/migrate.test.ts`
Expected: FAIL，提示找不到 `../src/migrate.js`。

- [ ] **Step 3: 实现 `runMigrations` 与 CLI 入口**

`packages/db/src/migrate.ts`：

```ts
import { fileURLToPath, pathToFileURL } from 'node:url'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { createDatabase } from './client.js'

export interface RunMigrationsOptions {
  connectionString: string
  migrationsFolder: string
}

export async function runMigrations(options: RunMigrationsOptions): Promise<void> {
  const { db, pool } = createDatabase(options.connectionString)
  try {
    await migrate(db, { migrationsFolder: options.migrationsFolder })
  } finally {
    await pool.end()
  }
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error('缺少 DATABASE_URL，无法执行数据库迁移')
  }
  const migrationsFolder =
    process.env.MIGRATIONS_FOLDER ?? fileURLToPath(new URL('../drizzle', import.meta.url))
  await runMigrations({ connectionString, migrationsFolder })
  process.stdout.write(`[migrate] 迁移完成: ${migrationsFolder}\n`)
}

const entry = process.argv[1]
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}
```

- [ ] **Step 4: 运行测试与静态验证**

Run: `pnpm --filter @repo/db test -- test/migrate.test.ts && pnpm --filter @repo/db build && pnpm --filter @repo/db typecheck && pnpm lint && pnpm format:check`
Expected: PASS；构建产物包含 `packages/db/dist/migrate.js`。

- [ ] **Step 5: 展示改动，等待用户审核后提交**

Commit 信息：`feat(db): 提供生产可用的数据库迁移入口`。

---

### Task 2: 生产镜像与 Compose 全栈编排

**Files:**

- Create: `apps/server/Dockerfile`
- Create: `apps/web/Dockerfile`、`apps/web/Caddyfile`
- Create: `docker-compose.prod.yml`、`.dockerignore`、`.env.production.example`
- Modify: `.gitignore`

**Interfaces:**

- Consumes: Task 1 的 `node packages/db/dist/migrate.js`；现有 `apps/server` 构建产物 `dist/main.js`；`apps/web` 环境变量 `VITE_API_BASE_URL`、`VITE_GITHUB_AUTH_ENABLED`。
- Produces（后续脚本、CI、文档依赖以下约定）：
  - Compose 服务名：`postgres`、`redis`、`migrate`、`server`、`web`；Compose 文件 `docker-compose.prod.yml`；环境文件 `.env.production`（模板 `.env.production.example`）。
  - `server` 镜像：`apps/server/Dockerfile`，工作目录 `/app`，入口 `node apps/server/dist/main.js`，内部端口 `3000`，非 root 用户 `node`；`migrate` 复用同一镜像执行 `node packages/db/dist/migrate.js`。
  - `web` 镜像：`apps/web/Dockerfile`，Caddy 监听 `8080`，静态目录 `/srv`，非 root 用户 `caddy`；仅 `web` 发布 `${WEB_PORT:-8080}:8080`。
  - 数据卷：`postgres-data`（挂载 `/var/lib/postgresql`，Postgres 18+ 要求）、`redis-data`（`/data`）。
  - `.env.production.example` 键：`WEB_PORT=8080`、`PUBLIC_ORIGIN=http://localhost:8080`、`POSTGRES_USER=taskflow`、`POSTGRES_PASSWORD=replace-with-strong-password`、`POSTGRES_DB=taskflow`、`BETTER_AUTH_SECRET=replace-with-at-least-32-characters-secret`、`GITHUB_CLIENT_ID=`、`GITHUB_CLIENT_SECRET=`、`VITE_GITHUB_AUTH_ENABLED=false`、`S3_ENDPOINT=`、`S3_REGION=us-east-1`、`S3_BUCKET=`、`S3_ACCESS_KEY_ID=`、`S3_SECRET_ACCESS_KEY=`、`S3_FORCE_PATH_STYLE=true`、`S3_PUBLIC_URL=`。

- [ ] **Step 1: 创建 `.dockerignore` 与 `.env.production.example`**

`.dockerignore` 至少忽略：`.git`、`node_modules`、`**/node_modules`、`**/dist`、`.turbo`、`.tanstack`、`coverage`、`.env*`、`backups`、`docs`、`.screenshots`、`*.tsbuildinfo`（不要忽略 `apps/web/Caddyfile`、`packages/db/drizzle`）。

`.env.production.example` 按 Interfaces 的键给出占位值并附注释：`DATABASE_URL` 与 `REDIS_URL` 由 Compose 内部拼接，无需在 env 文件配置；`PUBLIC_ORIGIN` 必须是浏览器访问的完整源（含协议与端口，末尾不带斜杠）；若密码含 URL 保留字符需做 URL 编码。

`.gitignore` 追加：

```gitignore
!.env.production.example
backups/
```

- [ ] **Step 2: 编写 `apps/server/Dockerfile`**

使用 `node:24-alpine` 与 `corepack enable`，四个阶段：

1. `base`：设置 `PNPM_HOME=/pnpm`、`PATH=$PNPM_HOME:$PATH`，`corepack enable`，`WORKDIR /app`。
2. `deps`：复制根 `package.json`、`pnpm-workspace.yaml`、`pnpm-lock.yaml` 及 `apps/server/package.json`、`apps/web/package.json`、`packages/shared/package.json`、`packages/db/package.json`（保证 workspace graph 完整），运行 `pnpm install --frozen-lockfile --filter @repo/server...`（使用 BuildKit cache mount 挂载 `/pnpm/store`）。
3. `builder`：基于 `deps`，复制 `tsconfig.base.json`、`packages/shared`、`packages/db`、`apps/server`，运行 `pnpm --filter @repo/server... build`。
4. `prod-deps`：基于 `base`，同样复制各 `package.json` 与 lockfile，运行 `pnpm install --frozen-lockfile --prod --filter @repo/server...`。
5. `runner`：基于 `base`，`ENV NODE_ENV=production`，复制 `prod-deps` 的 `/app/node_modules`、`apps/server/node_modules`、`packages/shared/node_modules`、`packages/db/node_modules`，复制各 `package.json`，再从 `builder` 复制 `packages/shared/dist`、`packages/db/dist`、`packages/db/drizzle`、`apps/server/dist`（文件统一 `--chown=node:node`）；`USER node`、`EXPOSE 3000`、`CMD ["node", "apps/server/dist/main.js"]`。

- [ ] **Step 3: 编写 `apps/web/Dockerfile` 与 `apps/web/Caddyfile`**

`apps/web/Dockerfile`：`node:24-alpine` builder 阶段（`corepack enable`、复制 workspace manifests、`pnpm install --frozen-lockfile --filter @repo/web...`、复制 `tsconfig.base.json`/`packages/shared`/`apps/web`、`ARG VITE_API_BASE_URL=http://localhost:8080` 与 `ARG VITE_GITHUB_AUTH_ENABLED=false` 通过 `ENV` 传给 `pnpm --filter @repo/web... build`）；运行阶段 `FROM caddy:2-alpine`，`ENV XDG_CONFIG_HOME=/config XDG_DATA_HOME=/data`，创建 `/srv /config /data` 并 `chown -R caddy:caddy`，`COPY --from=builder --chown=caddy:caddy /app/apps/web/dist /srv`，`COPY --chown=caddy:caddy apps/web/Caddyfile /etc/caddy/Caddyfile`，`USER caddy`，`EXPOSE 8080`。

`apps/web/Caddyfile`：

```caddyfile
:8080 {
	@not_sse {
		not path /api/notifications/stream
	}
	encode @not_sse zstd gzip

	handle /api/notifications/stream {
		reverse_proxy server:3000 {
			flush_interval -1
		}
	}

	handle /api/* {
		reverse_proxy server:3000
	}

	handle /assets/* {
		root * /srv
		header Cache-Control "public, max-age=31536000, immutable"
		file_server
	}

	handle {
		root * /srv
		try_files {path} /index.html
		header Cache-Control "no-cache"
		file_server
	}
}
```

- [ ] **Step 4: 编写 `docker-compose.prod.yml`**

服务定义与关键配置：

- `postgres`：`image: postgres:19-alpine`，`POSTGRES_USER=${POSTGRES_USER}`、`POSTGRES_PASSWORD=${POSTGRES_PASSWORD}`、`POSTGRES_DB=${POSTGRES_DB}`，卷 `postgres-data:/var/lib/postgresql`，healthcheck `["CMD-SHELL", "pg_isready -U \"$$POSTGRES_USER\" -d \"$$POSTGRES_DB\""]`，`interval: 5s`、`timeout: 5s`、`retries: 10`，`restart: unless-stopped`。
- `redis`：`image: redis:8-alpine`，`command: ["redis-server", "--appendonly", "yes"]`，卷 `redis-data:/data`，healthcheck `["CMD", "redis-cli", "ping"]`，`restart: unless-stopped`。
- `migrate`：`build: { context: ., dockerfile: apps/server/Dockerfile }`，`image: taskflow-server:local`，`command: ["node", "packages/db/dist/migrate.js"]`，`environment` 仅 `DATABASE_URL: postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB}`，`depends_on: { postgres: { condition: service_healthy } }`，`restart: "no"`。
- `server`：同 `build` 与 `image`（Compose 复用同一镜像构建），`environment`：`NODE_ENV=production`、`PORT=3000`、`DATABASE_URL`（同 migrate）、`REDIS_URL=redis://redis:6379`、`BETTER_AUTH_URL=${PUBLIC_ORIGIN}`、`BETTER_AUTH_SECRET=${BETTER_AUTH_SECRET}`、`CORS_ORIGINS=${PUBLIC_ORIGIN}`、`GITHUB_CLIENT_ID=${GITHUB_CLIENT_ID:-}`、`GITHUB_CLIENT_SECRET=${GITHUB_CLIENT_SECRET:-}` 及全部 `S3_*`（缺省空串/默认值）；`depends_on`：`postgres` 与 `redis` `service_healthy`、`migrate` `service_completed_successfully`；healthcheck `["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/api/health/ready').then((res) => process.exit(res.ok ? 0 : 1)).catch(() => process.exit(1))"]`，`interval: 5s`、`timeout: 5s`、`retries: 12`、`start_period: 10s`；`restart: unless-stopped`；`stop_grace_period: 15s`；**不配置 `ports`**。
- `web`：`build: { context: ., dockerfile: apps/web/Dockerfile, args: { VITE_API_BASE_URL: ${PUBLIC_ORIGIN:-http://localhost:8080}, VITE_GITHUB_AUTH_ENABLED: ${VITE_GITHUB_AUTH_ENABLED:-false} } }`，`image: taskflow-web:local`，`ports: ["${WEB_PORT:-8080}:8080"]`，`depends_on: { server: { condition: service_healthy } }`，healthcheck `["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/"]`，`restart: unless-stopped`。
- 顶层 `volumes: { postgres-data: {}, redis-data: {} }`。

- [ ] **Step 5: 构建并启动生产编排，验证启动顺序与健康检查**

Run:

```bash
cp .env.production.example .env.production
# 本地演练可将 POSTGRES_PASSWORD / BETTER_AUTH_SECRET 替换为本地值（不提交）
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"
$COMPOSE config -q
$COMPOSE build
$COMPOSE up -d --wait
$COMPOSE ps -a
$COMPOSE logs migrate
```
Expected：`migrate` 退出码 0 且日志含 `[migrate] 迁移完成`；`postgres`、`redis`、`server`、`web` 均为 healthy；`server` 在 `migrate` 之后启动（`started` 日志晚于 migrate 完成）。

- [ ] **Step 6: 验证 Caddy 路由、端口隔离、非 root 与优雅退出**

Run:

```bash
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"
curl -fsS http://localhost:8080/api/health/live
curl -fsS http://localhost:8080/api/health/ready
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/api/health
curl -fsS http://localhost:8080/ | grep -q '<div id="root">'
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/api/auth/get-session
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/api/notifications/stream
curl -s --max-time 2 http://localhost:3000/api/health/live; echo "exit=$?"
$COMPOSE exec -T server id -un
$COMPOSE exec -T web id -un
$COMPOSE stop server
$COMPOSE logs --tail 30 server
$COMPOSE up -d --wait
```
Expected：

- `/api/health/live` 返回统一包装 JSON 且 `data` 为 `{"status":"ok"}`；`/api/health/ready` 返回 `data` 为 `{"status":"ok","database":"ok","redis":"ok"}`；旧 `/api/health` 返回 `404`；首页含 `<div id="root">`；`/api/auth/get-session` 返回 `200`；未登录访问 `/api/notifications/stream` 返回 `401`（证明 SSE 路由经 Caddy 转发到 server）。
- 直连 `localhost:3000` 失败（`exit` 非 0），仅 `web` 发布 `8080`。
- `server` 用户为 `node`，`web` 用户为 `caddy`。
- `stop server` 日志含 `数据库连接已关闭` 与 `Redis 连接已关闭`，随后 `up -d --wait` 恢复 healthy。

- [ ] **Step 7: 展示改动，等待用户审核后提交**

Commit 信息：`feat(ops): 新增生产容器镜像与全栈编排`。

---

### Task 3: 健康检查改为 live/ready 双探针并覆盖 Redis 状态

**Files:**

- Modify: `apps/server/src/modules/redis/redis.service.ts`
- Modify: `apps/server/src/app.controller.ts`
- Test: `apps/server/test/app.controller.test.ts`
- Test: `apps/server/test/modules/redis/redis.service.test.ts`

**Interfaces:**

- Consumes: `RedisService.enabled`（现有 getter）、`RedisService.isReady`、`ConfigService`。
- Produces:
  - `RedisService.ping(): Promise<boolean>`：未启用返回 `false`；启用时执行 `client.ping()`，结果为 `'PONG'` 返回 `true`，任何异常返回 `false`（不抛错）。
  - `AppController.live(): LivenessResult`，`LivenessResult = { status: 'ok' }`：`GET /api/health/live` 存活探针，不访问数据库与 Redis，始终返回 HTTP 200。
  - `AppController.ready(): Promise<ReadinessResult>`，`ReadinessResult = { status: 'ok'; database: 'ok'; redis: 'ok' | 'disabled' }`：`GET /api/health/ready` 就绪探针；`AppController` 构造函数注入 `RedisService`（`RedisModule` 为 `@Global()`，无需在 `AppModule` 额外声明）。
  - 语义：移除原聚合端点 `GET /api/health`（返回 404）；`ready` 先执行数据库 `SELECT 1`，失败抛 `BusinessException(ErrorCode.ServiceUnavailable)`（HTTP 503）且不再检查 Redis；数据库正常时，`redis` 未配置（`disabled`）视为就绪返回 200，启用时 `ping()` 失败同样抛 `BusinessException(ErrorCode.ServiceUnavailable)`（HTTP 503 未就绪）；`ping()` 成功返回 `{ status: 'ok', database: 'ok', redis: 'ok' }`。

- [ ] **Step 1: 编写控制器与 Redis ping 测试（先失败）**

`apps/server/test/app.controller.test.ts`：用 `vi.hoisted` + `vi.mock('../src/modules/database/database.client.js', () => ({ db: { execute: executeMock } }))` 模拟数据库（成功时返回 `{ rows: [{ result: 1 }] }`），用 `redisStub(overrides)` 构造 `Pick<RedisService, 'enabled' | 'ping'>` 对象并 `as unknown as RedisService`。测试用例与断言（`describe('AppController')` 内分 `live` 与 `ready` 两组）：

```ts
describe('live', () => {
  it('存活探针不检查任何外部依赖', () => {
    const ping = vi.fn()
    const controller = new AppController(redisStub({ enabled: true, ping }))

    expect(controller.live()).toEqual({ status: 'ok' })
    expect(executeMock).not.toHaveBeenCalled()
    expect(ping).not.toHaveBeenCalled()
  })
})

describe('ready', () => {
  it('Redis 未配置时视为就绪，返回 disabled 且不调用 ping', async () => {
    executeMock.mockResolvedValue({ rows: [{ result: 1 }] })
    const ping = vi.fn()
    const controller = new AppController(redisStub({ enabled: false, ping }))

    await expect(controller.ready()).resolves.toEqual({
      status: 'ok',
      database: 'ok',
      redis: 'disabled',
    })
    expect(ping).not.toHaveBeenCalled()
  })

  it('数据库与 Redis 均正常时就绪', async () => {
    executeMock.mockResolvedValue({ rows: [{ result: 1 }] })
    const controller = new AppController(
      redisStub({ enabled: true, ping: vi.fn().mockResolvedValue(true) }),
    )

    await expect(controller.ready()).resolves.toEqual({
      status: 'ok',
      database: 'ok',
      redis: 'ok',
    })
  })

  it('Redis ping 失败时抛 503 未就绪', async () => {
    executeMock.mockResolvedValue({ rows: [{ result: 1 }] })
    const controller = new AppController(
      redisStub({ enabled: true, ping: vi.fn().mockResolvedValue(false) }),
    )

    const error = await controller.ready().catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(BusinessException)
    expect((error as BusinessException).code).toBe(ErrorCode.ServiceUnavailable)
    expect((error as BusinessException).getStatus()).toBe(503)
  })

  it('数据库失败时抛 503 未就绪且不再检查 Redis', async () => {
    executeMock.mockRejectedValue(new Error('db down'))
    const ping = vi.fn().mockResolvedValue(true)
    const controller = new AppController(redisStub({ enabled: true, ping }))

    const error = await controller.ready().catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(BusinessException)
    expect((error as BusinessException).code).toBe(ErrorCode.ServiceUnavailable)
    expect((error as BusinessException).getStatus()).toBe(503)
    expect(ping).not.toHaveBeenCalled()
  })
})
```

`apps/server/test/modules/redis/redis.service.test.ts` 在现有 `describe` 中追加 `ping` 用例：未配置 `REDIS_URL` 的 service `ping()` 返回 `false` 且不创建客户端；启用时客户端 `ping` resolve `'PONG'` 返回 `true`；客户端 `ping` reject 时返回 `false`（每个用例单独构造包含 `ping` mock 的 fakeClient）。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @repo/server exec vitest run test/app.controller.test.ts test/modules/redis/redis.service.test.ts`
Expected: FAIL，提示 `live` / `ready` 不存在或 `ping` 不存在。

- [ ] **Step 3: 实现 `RedisService.ping` 与控制器 live/ready 探针**

`RedisService` 新增：

```ts
async ping(): Promise<boolean> {
  if (!this.client) return false
  try {
    return (await this.client.ping()) === 'PONG'
  } catch {
    return false
  }
}
```

`AppController` 改为注入 `RedisService`，移除 `check()` 与 `GET /api/health`，新增 `@Get('live') live()`（不访问依赖，直接返回 `{ status: 'ok' }`）与 `@Get('ready') ready()`：保留原有数据库失败日志与 `BusinessException`，数据库成功后按 Interfaces 的语义检查 Redis（`redisStatus` 通过 `this.redis.enabled ? ((await this.redis.ping()) ? 'ok' : 'down') : 'disabled'` 计算；为 `down` 时记录错误日志并抛 `BusinessException(ErrorCode.ServiceUnavailable)`，否则返回 `ReadinessResult`）。

- [ ] **Step 4: 运行单测与静态验证**

Run: `pnpm --filter @repo/server exec vitest run test/app.controller.test.ts test/modules/redis/redis.service.test.ts && pnpm --filter @repo/server typecheck && pnpm lint && pnpm format:check`
Expected: PASS。

- [ ] **Step 5: 容器内验证健康检查**

Run:

```bash
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"
$COMPOSE up -d --build --wait
curl -fsS http://localhost:8080/api/health/live
curl -fsS http://localhost:8080/api/health/ready
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/api/health
$COMPOSE stop redis
curl -s -o /tmp/health-live.json -w '%{http_code}\n' http://localhost:8080/api/health/live && cat /tmp/health-live.json
curl -s -o /tmp/health-ready.json -w '%{http_code}\n' http://localhost:8080/api/health/ready && cat /tmp/health-ready.json
$COMPOSE start redis
sleep 3
curl -fsS http://localhost:8080/api/health/ready
```
Expected：首次与恢复后 `live` 的 `data` 为 `{"status":"ok"}`、`ready` 的 `data` 为 `{"status":"ok","database":"ok","redis":"ok"}`，旧 `/api/health` 返回 `404`；停止 Redis 后 `live` 仍为 HTTP `200`，`ready` 返回 HTTP `503` 且 `code` 为 `"SERVICE_UNAVAILABLE"`；启动 Redis 后 `ready` 恢复为 `200` 与 `ok`（等待重连，必要时多等几秒）。

- [ ] **Step 6: 展示改动，等待用户审核后提交**

Commit 信息：`feat(server): 健康检查改为 live/ready 双探针`。

---

### Task 4: 生产结构化 JSON 日志

**Files:**

- Modify: `apps/server/package.json`、`pnpm-lock.yaml`
- Create: `apps/server/src/common/logging/pino.config.ts`
- Modify: `apps/server/src/app.module.ts`、`apps/server/src/main.ts`
- Test: `apps/server/test/common/logging/pino.config.test.ts`

**Interfaces:**

- Consumes: `REQUEST_ID_HEADER`（`apps/server/src/common/middleware/request-id.middleware.ts`）、`env.NODE_ENV`（`apps/server/src/config/env.ts`）。
- Produces:
  - `PinoLogEnv = 'development' | 'test' | 'production'`
  - `resolvePinoHttpOptions(nodeEnv: PinoLogEnv): Params['pinoHttp']`（`Params` 来自 `nestjs-pino`，返回对象包含）：
    - `level`: `nodeEnv === 'test' ? 'silent' : 'info'`
    - `autoLogging: false`（访问日志由 `AccessLogMiddleware` 统一输出，避免重复与请求头泄漏）
    - `genReqId(req, res)`：优先取请求头 `x-request-id`，否则 `randomUUID()`，并写入响应头 `x-request-id`，返回该 id
    - `redact: { paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'], censor: '[REDACTED]' }`
  - `AppModule.imports` 首位注册 `LoggerModule.forRoot({ pinoHttp: resolvePinoHttpOptions(env.NODE_ENV) })`。
  - `main.ts`：`NestFactory.create` 选项加 `bufferLogs: true`；创建后 `app.useLogger(app.get(Logger))`（`Logger` 来自 `nestjs-pino`）并 `app.flushLogs()`。

- [ ] **Step 1: 安装结构化日志依赖**

Run: `pnpm --filter @repo/server add nestjs-pino pino pino-http`
Expected: 仅 `apps/server/package.json` 与 `pnpm-lock.yaml` 变化，依赖均来自白名单。

- [ ] **Step 2: 编写 pino 配置测试（先失败）**

`apps/server/test/common/logging/pino.config.test.ts`：

```ts
import type { IncomingMessage, ServerResponse } from 'node:http'
import { describe, expect, it } from 'vitest'
import { resolvePinoHttpOptions } from '../../../src/common/logging/pino.config.js'

function fakeReq(headers: Record<string, string> = {}): IncomingMessage {
  return { headers } as unknown as IncomingMessage
}

function fakeRes(): ServerResponse & { headers: Map<string, string> } {
  const headers = new Map<string, string>()
  return {
    headers,
    setHeader: (name: string, value: string) => headers.set(name.toLowerCase(), value),
  } as unknown as ServerResponse & { headers: Map<string, string> }
}

describe('resolvePinoHttpOptions', () => {
  it('生产环境输出 info 级别 JSON 日志且关闭自动访问日志', () => {
    const options = resolvePinoHttpOptions('production') as Record<string, unknown>
    expect(options.level).toBe('info')
    expect(options.autoLogging).toBe(false)
    expect(options.redact).toEqual({
      paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      censor: '[REDACTED]',
    })
  })

  it('测试环境静默日志', () => {
    const options = resolvePinoHttpOptions('test') as Record<string, unknown>
    expect(options.level).toBe('silent')
  })

  it('复用入站 x-request-id 并写回响应头，缺失时生成 UUID', () => {
    const options = resolvePinoHttpOptions('production') as {
      genReqId: (req: IncomingMessage, res: ServerResponse) => string
    }
    const res = fakeRes()
    expect(options.genReqId(fakeReq({ 'x-request-id': 'req-123' }), res)).toBe('req-123')
    expect(res.headers.get('x-request-id')).toBe('req-123')

    const generated = options.genReqId(fakeReq(), fakeRes())
    expect(generated).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
  })
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `pnpm --filter @repo/server test -- test/common/logging/pino.config.test.ts`
Expected: FAIL，提示找不到 `../../../src/common/logging/pino.config.js`（服务端 vitest 未配置 `@/` 别名，测试中使用相对路径导入）。

- [ ] **Step 4: 实现配置函数并接入 `AppModule` 与 `main.ts`**

创建 `apps/server/src/common/logging/pino.config.ts` 按 Interfaces 实现；修改 `AppModule` 注册 `LoggerModule.forRoot(...)`；修改 `main.ts` 以 `bufferLogs: true` 创建应用并在 `app.useLogger(app.get(Logger))` 后 `app.flushLogs()`。保留 `registerGlobalMiddleware`、CORS、`/api/auth` 与 `enableShutdownHooks` 现有顺序。

- [ ] **Step 5: 运行单测与静态验证**

Run: `pnpm --filter @repo/server test -- test/common/logging/pino.config.test.ts && pnpm --filter @repo/server typecheck && pnpm lint && pnpm format:check`
Expected: PASS。

- [ ] **Step 6: 容器内验证单行 JSON 日志与敏感头脱敏**

Run:

```bash
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"
$COMPOSE up -d --build --wait
curl -fsS -H 'Authorization: Bearer leak-check-token' http://localhost:8080/api/health/live > /dev/null
$COMPOSE logs --no-log-prefix --tail 50 server | grep -v '^[[:space:]]*$' | while IFS= read -r line; do printf '%s' "$line" | jq -e . > /dev/null || exit 1; done
$COMPOSE logs --no-log-prefix server | jq -c 'select(.context == "HTTP" and .method == "GET" and .url == "/api/health/live")' | wc -l
$COMPOSE logs --no-log-prefix server | grep -c 'leak-check-token'
```
Expected：所有日志行均通过 `jq -e .`（单行 JSON）；访问日志每请求一条且结构化字段包含 `method: "GET"` 与 `url: "/api/health/live"`；敏感 token 出现次数为 `0`。

- [ ] **Step 7: 展示改动，等待用户审核后提交**

Commit 信息：`feat(server): 生产环境接入结构化 JSON 日志`。

---

### Task 5: 备份恢复脚本与本机全流程演练

**Files:**

- Create: `scripts/backup-db.sh`、`scripts/restore-db.sh`
- Test: 通过本机演练步骤验证（无新增自动化测试文件）

**Interfaces:**

- Consumes: Compose 服务名 `postgres`/`migrate`/`server`/`web`、`.env.production`、容器内环境变量 `POSTGRES_USER`/`POSTGRES_DB`。
- Produces:
  - `scripts/backup-db.sh`：无参数；环境变量 `ENV_FILE`（默认 `.env.production`）、`COMPOSE_FILE`（默认 `docker-compose.prod.yml`）、`BACKUP_DIR`（默认 `backups`）。用 `pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-privileges` 在 `postgres` 容器内导出，保存为 `${BACKUP_DIR}/taskflow-<YYYYMMDD-HHMMSS>.dump`；写入后执行 `pg_restore --list - < 文件` 校验归档；失败时删除不完整文件并退出非 0；成功打印文件路径。
  - `scripts/restore-db.sh <backup-file>`：参数为备份文件路径（不存在或为空则退出非 0）。流程：校验 `pg_restore --list - < 文件` → 停止 `web`、`server` → 在 `postgres` 容器内 `dropdb -U "$POSTGRES_USER" --force "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"` → `pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges --exit-on-error`（从 stdin 读入备份文件）→ `docker compose ... run --rm migrate` 补齐可能待执行的迁移 → `docker compose ... up -d --wait` 重新拉起并等待 healthy；任一步失败立即退出并在 stderr 输出原因。
  - 两个脚本均使用 `#!/usr/bin/env bash`、`set -euo pipefail`、`cd "$(dirname "$0")/.."`，并 `chmod +x`。

- [ ] **Step 1: 编写备份与恢复脚本**

按 Interfaces 实现两个脚本；所有容器内命令通过 `sh -c '...'` 使用容器内 `$POSTGRES_USER` / `$POSTGRES_DB`，避免宿主机解析凭据。备份重定向到临时文件成功后再 `mv` 到最终路径，`trap` 清理临时文件。恢复脚本在停止服务前先校验备份文件，并对不存在/空文件直接报错退出。

- [ ] **Step 2: 语法检查**

Run: `bash -n scripts/backup-db.sh && bash -n scripts/restore-db.sh && ls -l scripts`
Expected: 无输出且两个脚本具备可执行权限。

- [ ] **Step 3: 本机演练：写入标记数据 → 备份**

Run:

```bash
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"
$COMPOSE up -d --wait
MARKER_EMAIL="backup-marker-$(date +%s)@example.com"
curl -fsS -X POST http://localhost:8080/api/auth/sign-up/email \
  -H 'Content-Type: application/json' \
  -d "{\"name\":\"Backup Marker\",\"email\":\"$MARKER_EMAIL\",\"password\":\"BackupPass123!\"}"
$COMPOSE exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM \"user\" WHERE email = '\''$MARKER_EMAIL'\''"'
./scripts/backup-db.sh
ls -lh backups/*.dump | tail -1
```
Expected：注册请求返回 `200`；标记查询输出 `1`；备份脚本成功并打印 `backups/taskflow-*.dump` 路径，文件非空。

- [ ] **Step 4: 本机演练：模拟数据丢失 → 恢复**

Run:

```bash
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"
$COMPOSE exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DELETE FROM session; DELETE FROM account; DELETE FROM \"user\";"'
$COMPOSE exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM \"user\""'
./scripts/restore-db.sh "$(ls -t backups/taskflow-*.dump | head -1)"
curl -fsS http://localhost:8080/api/health/ready
$COMPOSE exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM \"user\" WHERE email = '\''$MARKER_EMAIL'\''"'
```
注：`MARKER_EMAIL` 需在同一 shell 会话中保留，或在恢复前重新导出同一变量值。

Expected：删除后用户数为 `0`；恢复脚本结束且就绪探针 `data` 为 `{"status":"ok","database":"ok","redis":"ok"}`；标记用户计数恢复为 `1`；`$COMPOSE ps` 中 `server`/`web` healthy。

- [ ] **Step 5: 本机演练：升级重启与数据持久化**

Run:

```bash
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"
$COMPOSE exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM drizzle.__drizzle_migrations"'
$COMPOSE up -d --build --wait
$COMPOSE logs migrate
$COMPOSE exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM drizzle.__drizzle_migrations"'
$COMPOSE exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM \"user\" WHERE email = '\''$MARKER_EMAIL'\''"'
$COMPOSE stop
$COMPOSE up -d --wait
curl -fsS http://localhost:8080/api/health/ready
```
Expected：升级前后 `drizzle.__drizzle_migrations` 行数一致（重复迁移幂等、无 pending）；标记用户仍为 `1`；`stop`（不带 `-v`）再 `up` 后数据与就绪探针正常。

- [ ] **Step 6: 清理演练标记数据（保留备份文件供文档示例可删除）**

Run:

```bash
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"
$COMPOSE exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DELETE FROM session; DELETE FROM account; DELETE FROM \"user\" WHERE email LIKE '\''backup-marker-%@example.com'\'';"'
```
Expected：清理成功；`git status --short` 不包含 `.env.production` 与 `backups/`。

- [ ] **Step 7: 展示改动，等待用户审核后提交**

Commit 信息：`chore(ops): 提供数据库备份恢复脚本`。

---

### Task 6: GitHub Actions CI

**Files:**

- Create: `.github/workflows/ci.yml`

**Interfaces:**

- Consumes: 根目录脚本 `pnpm lint` / `typecheck` / `test` / `build`；`docker-compose.prod.yml`、`.env.production.example`、`scripts/*.sh`。
- Produces：两个 job：
  - `quality`（`ubuntu-latest`）：`services` 启动 `postgres:19-alpine`（`POSTGRES_USER=postgres`、`POSTGRES_PASSWORD=postgres`、`POSTGRES_DB=taskflow_test`，端口 `5432:5432`，health options `--health-cmd "pg_isready -U postgres -d taskflow_test" --health-interval 5s --health-timeout 5s --health-retries 10`）与 `redis:8-alpine`（端口 `6379:6379`，health options `--health-cmd "redis-cli ping" --health-interval 5s --health-timeout 5s --health-retries 10`）；步骤：`actions/checkout@v4` → `pnpm/action-setup@v4` → `actions/setup-node@v4`（`node-version: 24`、`cache: pnpm`）→ `pnpm install --frozen-lockfile` → `pnpm lint`（Biome check，同时覆盖格式检查）→ `pnpm typecheck` → `pnpm test`（env `TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/taskflow_test`、`REDIS_URL=redis://localhost:6379`）→ `pnpm build`。
  - `docker`（`ubuntu-latest`）：步骤：checkout → `cp .env.production.example .env.production` → `bash -n scripts/backup-db.sh scripts/restore-db.sh` → `docker compose --env-file .env.production -f docker-compose.prod.yml config -q` → `docker compose ... build` → `docker compose ... up -d --wait --wait-timeout 120` → `curl -fsS http://localhost:8080/api/health/live` → `curl -fsS http://localhost:8080/api/health/ready` → `curl -fsS http://localhost:8080/ | grep -q '<div id="root">'` → `if: always()` 时 `docker compose ... down -v` 清理。
  - 触发条件：`pull_request`、`push`（`branches: [main]`）、`workflow_dispatch`；设置 `concurrency` 按 `workflow + ref` 取消旧运行。

- [ ] **Step 1: 编写 `.github/workflows/ci.yml`**

按 Interfaces 写出完整工作流；`quality` 中 `pnpm/action-setup@v4` 不显式传 version，由 `packageManager` 字段决定；所有 `run` 步骤默认 `shell: bash`。`docker` job 中 `docker compose` 命令统一带 `--env-file .env.production -f docker-compose.prod.yml`，清理步骤用 `if: always()` 确保失败也执行 `down -v`。

- [ ] **Step 2: 本地校验工作流配置与等价质量门禁**

Run:

```bash
docker compose --env-file .env.production.example -f docker-compose.prod.yml config -q
bash -n scripts/backup-db.sh scripts/restore-db.sh
TEST_DATABASE_URL="$(grep '^TEST_DATABASE_URL=' .env | cut -d= -f2-)" REDIS_URL="$(grep '^REDIS_URL=' .env | cut -d= -f2-)" pnpm test
pnpm lint
pnpm typecheck
pnpm build
```
Expected：全部 PASS；说明 CI 中使用的依赖服务与命令在本机等价可跑通。实际 PR 检查需将分支推送到 GitHub 后在 PR 页面确认 `quality` 与 `docker` 两个 job 均通过（若本次未推送，在交付说明中注明）。

- [ ] **Step 3: 展示改动，等待用户审核后提交**

Commit 信息：`ci: 新增 GitHub Actions 质量检查与生产编排冒烟`。

---

### Task 7: 部署运维手册与进度同步

**Files:**

- Create: `docs/deployment.md`
- Modify: `PROJECT_SPEC.md`、`README.md`

**Interfaces:**

- Consumes: Task 1–6 的脚本、Compose 服务、环境变量与 CI。
- Produces：可执行的运维手册 `docs/deployment.md`，包含以下章节与内容：
  - **环境要求与准备**：Docker / Docker Compose、Node 24（本机开发）、复制 `.env.production.example` 为 `.env.production` 并修改 `POSTGRES_PASSWORD`、`BETTER_AUTH_SECRET`（至少 32 字符），说明 `PUBLIC_ORIGIN` 与 Cookie/CORS/Caddy 的关系。
  - **构建与启动**：`$COMPOSE build`、`$COMPOSE up -d --wait`；说明 `migrate` 一次性服务通过 `depends_on: service_completed_successfully` 在 `server` 之前执行，失败会阻断启动；列出 `ps`/`logs` 排查命令。
  - **数据库迁移**：新环境初始化（空卷首次启动自动迁移）、增量迁移（修改 schema 后 `pnpm --filter @repo/db db:generate` 生成新迁移目录并重建镜像，重新 `up -d --build --wait` 或 `$COMPOSE run --rm migrate`）、幂等性与状态检查说明。
  - **健康检查**：双探针 `GET /api/health/live`（存活探针，不访问数据库/Redis，始终 200，`data` 为 `{"status":"ok"}`）与 `GET /api/health/ready`（就绪探针，`data` 字段 `status`/`database`/`redis`；数据库失败或 Redis 故障均返回 503，Redis 未配置时 `redis` 为 `disabled` 视为就绪返回 200）；`server` 容器 healthcheck 与 `depends_on` 使用 `/api/health/ready`；旧聚合端点 `/api/health` 已移除（404）；本地 `curl` 示例。
  - **备份与恢复**：脚本用法、备份文件位置 `backups/`、`pg_dump -Fc` 归档校验、恢复会停止 `web`/`server` 并重建数据库、恢复后自动执行迁移与健康检查；建议备份保留策略与把备份复制到异机；恢复演练步骤。
  - **升级与回滚**：`up -d --build --wait` 升级流程与数据卷持久化说明；回滚 = 回退代码重建镜像 + 用升级前备份 `scripts/restore-db.sh` 恢复（先恢复再启动新版本，或恢复后启动旧版本镜像）。
  - **数据库连接池**：明确 `packages/db/src/client.ts` 参数 `max: 10`、`connectionTimeoutMillis: 5_000`、`idleTimeoutMillis: 30_000`；每个 server 容器独立连接池，扩容时保证 `实例数 × 10 + 余量 < Postgres max_connections`。
  - **日志与可观测性**：生产 JSON 日志字段（`level`/`time`/`context`/`msg`），`$COMPOSE logs -f server | jq` 查看；访问日志由 `AccessLogMiddleware` 输出并带 `x-request-id`；`pino-http` 不自动记录请求头且对 `authorization`/`cookie`/`set-cookie` 配置 redact；5xx 错误带堆栈记录在服务端日志、响应隐藏堆栈。
  - **CI**：GitHub Actions 两个 job 的职责、触发条件与本地等价命令；PR 检查在推送到 GitHub 后自动运行。
  - **生产安全与 HTTPS**：容器非 root、仅 `web` 对外端口；本地演练为 HTTP（`BETTER_AUTH_URL` 为 `http://`，Cookie `secure=false`）；正式上线需在 Caddy 配置域名自动 HTTPS 并把 `PUBLIC_ORIGIN`/`BETTER_AUTH_URL`/`CORS_ORIGINS` 改为 `https://`，重新构建 web 以更新 `VITE_API_BASE_URL`。
  - **本机完整演练清单**：按「构建镜像 → 迁移 → 启动 → 健康检查 → 备份 → 恢复 → 升级重启」列出可勾选命令清单（对应 Task 2/3/5 的验证命令）。
- `PROJECT_SPEC.md` 同步：
  - 顶部「当前阶段」更新为 P9 已完成、下一阶段 P10；阶段总览表 P9 状态改为「已完成」；实际执行顺序与文末「当前阶段 / 接下来的执行顺序 / 路线图」同步将 P9 标记完成、下一步改为 P10（指标采集、依赖安全更新等未纳入本次范围的项目保持未勾选并在交付说明注明）。
  - 第 16 节勾选 P9.1 全部、P9.2「验证服务启动顺序」、P9.3 全部、P9.4 前五项（「验证 PR 检查流程」仅在已在 GitHub 实际运行后勾选，否则保留未勾选并在交付说明注明待推送确认）、P9.5「统一日志格式」「检查 Redis 连接状态」（「根据需求增加指标采集」保持未勾选）、P9.6「明确备份与恢复策略」「检查认证接口限流（P6.4）」（「检查依赖安全更新」保持未勾选）。
- `README.md`：在常用脚本/本地基础设施附近补充部署入口一句并链接 `docs/deployment.md`，不改动无关段落。

- [ ] **Step 1: 编写 `docs/deployment.md`**

按 Interfaces 章节完整写出可复制执行的命令；所有命令默认在仓库根目录执行，并定义 `COMPOSE` 变量示例。

- [ ] **Step 2: 同步 `PROJECT_SPEC.md` 与 `README.md`**

按 Interfaces 更新勾选与进度描述；只勾选实际完成项，条件未满足项保持未勾选。

- [ ] **Step 3: 最终质量门禁**

Run: `pnpm lint && pnpm format:check && pnpm typecheck && git status --short`
Expected：`lint`、格式与类型检查通过；`git status` 中不出现 `.env.production`、`backups/` 等被忽略产物。

- [ ] **Step 4: 展示改动，等待用户审核后提交**

Commit 信息：`docs: 补充 P9 部署运维手册并同步进度`。
