# TaskFlow 部署运维手册

本手册覆盖 TaskFlow 生产编排（`docker-compose.prod.yml`：Caddy + server + web + Postgres + Redis）在本机或单机服务器上的构建、启动、迁移、健康检查、备份恢复、升级回滚、日志排查与 CI 使用方式。

以下所有命令默认在仓库根目录执行，先定义 Compose 命令前缀：

```bash
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"
```

---

## 1. 环境要求与准备

### 1.1 环境要求

- **部署机（生产/演练）**：Docker Engine 与 Docker Compose v2（`docker compose` 命令可用），无需安装 Node.js 或 pnpm。
- **本机开发**：Node.js 24（`package.json` 的 `engines.node` 为 `>=24`），通过 corepack 使用 `packageManager` 指定的 pnpm 12。
- 部署机需保留仓库内的 `docker-compose.prod.yml`、`scripts/`、`apps/server/Dockerfile`、`apps/web/Dockerfile`、`apps/web/Caddyfile`、`packages/`、`apps/` 等构建上下文，以及不提交的 `.env.production`。

### 1.2 准备环境变量文件

```bash
cp .env.production.example .env.production
```

按实际环境修改 `.env.production`（该文件已被 `.gitignore` 忽略，禁止提交）：

| 变量                                                                                                                              | 必填 | 说明                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------- |
| `WEB_PORT`                                                                                                                        | 否   | Web 对外发布端口，默认 `8080`                                                                                          |
| `PUBLIC_ORIGIN`                                                                                                                   | 是   | 浏览器访问的完整源（含协议与端口，末尾不带斜杠），如 `http://localhost:8080`                                           |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB`                                                                             | 是   | Postgres 初始化与业务库；密码若含 `@ : / # ?` 等 URL 保留字符需先做 URL 编码                                           |
| `BETTER_AUTH_SECRET`                                                                                                              | 是   | Better Auth 密钥，至少 32 个字符                                                                                       |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`                                                                                       | 否   | GitHub OAuth，可选                                                                                                     |
| `VITE_GITHUB_AUTH_ENABLED`                                                                                                        | 否   | 前端是否展示 GitHub 登录入口，默认 `false`                                                                             |
| `S3_ENDPOINT` / `S3_REGION` / `S3_BUCKET` / `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` / `S3_FORCE_PATH_STYLE` / `S3_PUBLIC_URL` | 否   | 对象存储（头像上传等）；未配置完整时存储能力降级但应用可正常启动                                                       |
| `S3_PRIVATE_BUCKET`                                                                                                               | 否   | 私有桶（不开启公共读，仅短时预签名上传/下载，当前用于任务附件）；留空时附件上传/下载降级为不可用，不影响头像与任务图片 |
| `GOOGLE_GENERATIVE_AI_API_KEY`                                                                                                    | 否   | Google AI Studio API Key；留空时 AI 功能不可用但应用可正常启动                                                         |
| `AI_MODEL`                                                                                                                        | 否   | 对话模型，默认 `gemini-3.6-flash`                                                                                      |
| `AI_EMBEDDING_MODEL`                                                                                                              | 否   | 知识库向量模型，默认 `gemini-embedding-2`                                                                              |
| `ADMIN_EMAILS`                                                                                                                    | 否   | 管理员邮箱白名单，逗号分隔；为空时无管理员                                                                             |

`DATABASE_URL` 与 `REDIS_URL` 由 `docker-compose.prod.yml` 在 Compose 内部拼接，无需写入 `.env.production`。

`PUBLIC_ORIGIN` 会同时用于：

- `server` 的 `BETTER_AUTH_URL`（决定 Better Auth 会话 Cookie 的域与 `secure` 属性）与 `CORS_ORIGINS`（跨域与 Better Auth `trustedOrigins`）。
- `web` 镜像构建参数 `VITE_API_BASE_URL`（浏览器实际请求的 API 源）。
- Caddy 同源提供前端页面并把 `/api/*` 反代到 `server:3000`，浏览器请求与页面同源。

因此三者必须一致；改 `PUBLIC_ORIGIN` 后需重新构建 `web` 镜像使其生效。

---

## 2. 构建与启动

```bash
$COMPOSE config -q          # 校验 Compose 配置与变量替换
$COMPOSE build              # 构建 taskflow-server:local 与 taskflow-web:local
$COMPOSE up -d --wait       # 启动全部服务并等待健康检查通过
$COMPOSE ps -a              # 查看各服务状态（含已退出的一次性 migrate）
$COMPOSE logs migrate       # 查看迁移输出
```

启动顺序由 Compose 依赖保证：

1. `postgres`、`redis` 通过 healthcheck 变为 healthy。
2. `migrate`（与 `server` 复用 `taskflow-server:local` 镜像，执行 `node node_modules/@repo/db/dist/migrate.js`）运行并退出；`server` 通过 `depends_on: service_completed_successfully` 等待它成功完成。
3. `server` 启动并通过 `GET /api/health/ready` 变为 healthy。
4. `web`（Caddy）等待 `server` healthy 后启动，并对外发布 `${WEB_PORT:-8080}`。

若 `migrate` 非零退出，`server` 不会启动，`$COMPOSE logs migrate` 可查看原因。常用排查命令：

```bash
$COMPOSE logs -f server
$COMPOSE logs -f web
$COMPOSE logs --tail 100 postgres
$COMPOSE ps -a
```

数据持久化使用命名卷：`postgres-data`（挂载 `/var/lib/postgresql`）与 `redis-data`（挂载 `/data`）。`$COMPOSE stop` 与 `$COMPOSE down` 不会删除数据卷；**`down -v` 会清空数据，生产环境禁止随意执行**。

---

## 3. 数据库迁移

迁移文件位于 `packages/db/drizzle/`，由 Drizzle ORM 记录到 `drizzle.__drizzle_migrations` 表。

### 3.1 新环境初始化

空数据卷首次启动时，`$COMPOSE up -d --wait` 中的一次性 `migrate` 服务会自动执行全部迁移，随后 `server` 才启动。

### 3.2 增量迁移

1. 修改 `packages/db/src/schema/` 下的 Schema。
2. 生成迁移文件并审查生成的 SQL：

```bash
pnpm --filter @repo/db db:generate
# 生成 packages/db/drizzle/<时间戳>_<名称>/migration.sql
```

3. 重新构建镜像（迁移文件随之打进 `taskflow-server:local` 镜像）：

```bash
$COMPOSE build
```

4. 执行迁移（任选其一）：

```bash
$COMPOSE up -d --build --wait     # 重新创建 migrate 并等待其完成，再依次启动 server/web
# 或只执行迁移（不改动其他服务）
$COMPOSE run --rm migrate
```

### 3.3 幂等性与状态检查

- Drizzle 迁移是幂等的：已应用过的迁移不会重复执行，重复运行 `migrate` 只会执行未应用的迁移。
- 在容器内查看已应用数量：

```bash
$COMPOSE exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM drizzle.__drizzle_migrations"'
```

- 本地开发可查看逐条状态（读取 `.env` 中的 `DATABASE_URL`，待执行或漂移时退出码非 0）：

```bash
pnpm --filter @repo/db db:migrate:status
```

---

## 4. 健康检查

服务提供两个探针（均经全局响应拦截器统一包装）：

| 端点                    | 语义     | 行为                                                                                                                                                                                     |
| ----------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/health/live`  | 存活探针 | 不访问数据库与 Redis，始终 HTTP 200，`data` 为 `{"status":"ok"}`；依赖故障时不应触发容器重启                                                                                             |
| `GET /api/health/ready` | 就绪探针 | 先对数据库执行 `SELECT 1`，再检查 Redis；数据库失败或 Redis 已配置但 `PING` 失败返回 HTTP 503（`code: "SERVICE_UNAVAILABLE"`）；Redis 未配置时 `redis` 为 `"disabled"`，视为就绪返回 200 |

正常情况下就绪探针返回：

```json
{
  "code": "SUCCESS",
  "messageKey": "common.ok",
  "message": "操作成功",
  "data": { "status": "ok", "database": "ok", "redis": "ok" },
  "timestamp": 1700000000000
}
```

- `server` 容器 healthcheck 与 `web` 的 `depends_on` 使用 `/api/health/ready`；`postgres` 使用 `pg_isready`，`redis` 使用 `redis-cli ping`，`web` 使用 `wget` 请求首页。
- 旧的聚合端点 `GET /api/health` 已移除，访问返回 404。
- 本地验证示例：

```bash
curl -fsS http://localhost:8080/api/health/live
curl -fsS http://localhost:8080/api/health/ready
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/api/health   # 404
```

本地开发模式（`pnpm dev`）下端口为 `3000`：

```bash
curl http://localhost:3000/api/health/live
curl http://localhost:3000/api/health/ready
```

---

## 5. 备份与恢复

### 5.1 备份脚本

`scripts/backup-db.sh` 在运行中的 `postgres` 容器内执行 `pg_dump --format=custom --no-owner --no-privileges`，写入临时文件后用 `pg_restore --list` 校验归档，校验通过才原子重命名为最终文件。

```bash
./scripts/backup-db.sh
```

- 可用环境变量：`ENV_FILE`（默认 `.env.production`）、`COMPOSE_FILE`（默认 `docker-compose.prod.yml`）、`BACKUP_DIR`（默认 `backups`）。
- 备份文件命名：`${BACKUP_DIR}/taskflow-<YYYYMMDD-HHMMSS>.dump`。
- 输出示例：`[backup] 备份完成: backups/taskflow-20261227-165114.dump`。
- 失败（`pg_dump` 失败、空文件、归档校验失败）会删除临时文件并以非 0 退出。

生产环境建议把备份写到仓库外的持久化目录，并收紧权限（dump 文件权限为 `600`）：

```bash
sudo mkdir -p /var/backups/taskflow && sudo chown "$USER" /var/backups/taskflow && chmod 700 /var/backups/taskflow
BACKUP_DIR=/var/backups/taskflow ./scripts/backup-db.sh
```

### 5.2 恢复脚本

`scripts/restore-db.sh <backup-file>` 的流程：

1. 校验备份文件存在、非空且 `pg_restore --list` 可解析（不合法直接退出）。
2. 停止 `web` 与 `server`，避免恢复期间继续写入或返回错误数据。
3. 在 `postgres` 容器内 `dropdb --force` 后 `createdb` 重建业务库。
4. `pg_restore --no-owner --no-privileges --exit-on-error` 导入备份。
5. `docker compose ... run --rm migrate` 补齐可能待执行的迁移。
6. `docker compose ... up -d --wait` 重新拉起并等待 healthy。

```bash
./scripts/restore-db.sh backups/taskflow-20261227-165114.dump
```

恢复会重建数据库并中断服务，请在维护窗口执行；任一步失败都会在 stderr 输出原因并以非 0 退出。

### 5.3 备份策略建议

- **定时备份**：在部署机用 cron 每天执行（以实际部署目录与运行 Docker 的用户为准）：

```cron
0 3 * * * cd /opt/taskflow && BACKUP_DIR=/var/backups/taskflow ./scripts/backup-db.sh >> /var/log/taskflow-backup.log 2>&1
```

- **保留策略**：脚本只新增不删除，需单独清理（例如保留 14 天）：

```cron
30 3 * * * find /var/backups/taskflow -name 'taskflow-*.dump' -mtime +14 -delete
```

- **异机副本**：备份与数据库在同一台机器会一起丢失，建议同步到另一台机器或对象存储（敏感数据可先加密）：

```bash
rsync -a /var/backups/taskflow/ backup@backup-host:/backups/taskflow/
```

### 5.4 恢复演练步骤

```bash
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"

# 1) 写入标记数据
MARKER_EMAIL="backup-marker-$(date +%s)@example.com"
curl -fsS -X POST http://localhost:8080/api/auth/sign-up/email \
  -H 'Content-Type: application/json' \
  -d "{\"name\":\"Backup Marker\",\"email\":\"$MARKER_EMAIL\",\"password\":\"BackupPass123!\"}"
$COMPOSE exec -T -e MARKER_EMAIL="$MARKER_EMAIL" postgres sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM \"user\" WHERE email = '\''$MARKER_EMAIL'\''"'
# 预期输出 1

# 2) 备份
./scripts/backup-db.sh
ls -lh backups/*.dump | tail -1

# 3) 模拟数据丢失
$COMPOSE exec -T postgres sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DELETE FROM session; DELETE FROM account; DELETE FROM \"user\";"'

# 4) 恢复并验证
./scripts/restore-db.sh "$(ls -t backups/taskflow-*.dump | head -1)"
curl -fsS http://localhost:8080/api/health/ready
$COMPOSE exec -T -e MARKER_EMAIL="$MARKER_EMAIL" postgres sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM \"user\" WHERE email = '\''$MARKER_EMAIL'\''"'
# 预期输出 1，且 ready 返回 status/database/redis 均为 ok

# 5) 清理演练标记数据
$COMPOSE exec -T postgres sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DELETE FROM session; DELETE FROM account; DELETE FROM \"user\" WHERE email LIKE '\''backup-marker-%@example.com'\'';"'
```

---

## 6. 升级与回滚

### 6.1 升级

1. 升级前先备份：`BACKUP_DIR=/var/backups/taskflow ./scripts/backup-db.sh`。
2. 拉取新代码并重新构建、启动：

```bash
$COMPOSE up -d --build --wait
$COMPOSE logs migrate
```

3. 迁移由 `migrate` 一次性服务在 `server` 之前完成；数据保存在命名卷中，升级不会清空数据。验证：

```bash
$COMPOSE exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM drizzle.__drizzle_migrations"'
curl -fsS http://localhost:8080/api/health/ready
```

### 6.2 升级到 pgvector 镜像

AI 知识库使用 PostgreSQL `vector` 扩展，数据库镜像已从 `postgres:19-alpine` 切换为 `pgvector/pgvector:pg19`（PostgreSQL 19 主版本一致）：

1. 升级前先备份：`BACKUP_DIR=/var/backups/taskflow ./scripts/backup-db.sh`。
2. 更新代码中的 `docker-compose.prod.yml` 后重新创建数据库容器：`$COMPOSE up -d --force-recreate postgres`（或直接执行完整升级流程 `$COMPOSE up -d --build --wait`）。
3. 现有 `postgres-data` 数据卷可直接沿用，**无需删除数据卷**；启动时 `migrate` 服务会自动执行迁移中的 `CREATE EXTENSION IF NOT EXISTS vector;` 并创建向量列与 HNSW 索引。
4. 验证扩展已启用：

```bash
$COMPOSE exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT extname FROM pg_extension WHERE extname = '\''vector'\''"'
# 预期输出 vector
```

### 6.3 回滚

- **仅代码回退、迁移向后兼容**：回退到上一版本代码后执行 `$COMPOSE up -d --build --wait`，复用现有数据卷即可。
- **新版本迁移不兼容或数据异常**：回退代码后重建镜像，并用升级前备份恢复（恢复脚本会停止 `web`/`server`、重建数据库、按当前代码执行迁移并重新拉起）：

```bash
# 回退到上一版本代码后
$COMPOSE build
./scripts/restore-db.sh /var/backups/taskflow/<升级前备份>.dump
curl -fsS http://localhost:8080/api/health/ready
```

---

## 7. 数据库连接池

连接池在 `packages/db/src/client.ts` 中创建，每个 `server` 容器独立持有一个连接池：

| 参数                      | 默认值   | 说明                                                       |
| ------------------------- | -------- | ---------------------------------------------------------- |
| `max`                     | `10`     | 可通过 `DB_POOL_MAX` 配置（≥ 1）                           |
| `min`                     | `0`      | 可通过 `DB_POOL_MIN` 配置（≥ 0，且不得大于 `DB_POOL_MAX`） |
| `connectionTimeoutMillis` | `5_000`  | 获取连接超时                                               |
| `idleTimeoutMillis`       | `30_000` | 空闲连接回收时间                                           |

`DB_POOL_MAX` / `DB_POOL_MIN` 由启动时的 zod 校验保证 `DB_POOL_MAX >= DB_POOL_MIN >= 0` 且 `DB_POOL_MAX >= 1`；未配置时使用默认 10 / 0。生产编排（`docker-compose.prod.yml`）未显式注入这两个变量时即使用默认值。

扩容时需保证：

```text
server 实例数 × DB_POOL_MAX + 运维余量 < Postgres max_connections（默认 100）
```

---

## 8. 日志与可观测性

- 生产环境基于 `pino` + `nestjs-pino` 输出单行 JSON 日志，标准字段包括 `level`、`time`、`context`、`msg`；业务/访问日志还会附带结构化字段（如 `requestId`、`method`、`url`、`statusCode`、`durationMs`、`err`）。
- 访问日志由 `AccessLogMiddleware` 输出（`pino-http` 的 `autoLogging: false`，避免重复记录），字段：`requestId`、`method`、`url`、`statusCode`、`durationMs`，按状态码分级（5xx error / 4xx warn / 2xx log）。
- 每个请求的 `X-Request-Id` 由 `RequestIdMiddleware` 生成或透传，并写入响应头，可通过它串联访问日志与错误日志。
- `pino-http` 对 `req.headers.authorization`、`req.headers.cookie`、`res.headers["set-cookie"]` 配置了 `redact`（脱敏为 `[REDACTED]`），不自动记录请求体。
- 5xx 异常由全局异常过滤器记录到服务端日志（包含堆栈与 requestId），对外统一返回 `code: "INTERNAL_ERROR"`、`messageKey: "common.internal_error"` 与通用安全提示，隐藏堆栈与数据库底层报错。
- 查看与过滤日志：

```bash
$COMPOSE logs -f server | jq
$COMPOSE logs --tail 200 server | jq 'select(.level >= 40)'
$COMPOSE logs server | jq -r 'select(.requestId == "<id>")'
```

- 当前未接入指标采集（Prometheus 等），属于 P10 范围。

---

## 9. CI

CI 配置位于 `.github/workflows/ci.yml`，触发条件：`pull_request`、`push` 到 `main`、`workflow_dispatch`；同一 `workflow + ref` 的旧运行会被取消。

| Job       | 职责                                                                                                                                                                                                                                           |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `quality` | 启动 `pgvector/pgvector:pg19` 与 `redis:8-alpine` 服务容器，依次执行 `pnpm install --frozen-lockfile`、`pnpm lint`（Biome 检查含格式）、`pnpm typecheck`、`pnpm test`（注入 `TEST_DATABASE_URL`、`REDIS_URL`）、`pnpm build`                   |
| `docker`  | 用 `.env.production.example` 生成 `.env.production`，校验脚本语法与 Compose 配置，构建镜像并 `up -d --wait --wait-timeout 120`，探测 `/api/health/live`、`/api/health/ready` 与首页 `<div id="root">`，最后 `if: always()` 执行 `down -v` 清理 |

CI 只做质量验证，不会部署到服务器。本地等价命令：

```bash
docker compose --env-file .env.production.example -f docker-compose.prod.yml config -q
bash -n scripts/backup-db.sh scripts/restore-db.sh
TEST_DATABASE_URL="$(grep '^TEST_DATABASE_URL=' .env | cut -d= -f2-)" \
  REDIS_URL="$(grep '^REDIS_URL=' .env | cut -d= -f2-)" pnpm test
pnpm lint && pnpm typecheck && pnpm build
```

推送到 GitHub 后可在 PR 的 Checks 区域或仓库 Actions 页面查看 `quality` 与 `docker` 两个 job 的结果。

---

## 10. 生产安全与 HTTPS

- **非 root 运行**：`server` 镜像运行用户为 `node`，`web`（Caddy）镜像运行用户为 `caddy`。
- **端口隔离**：仅 `web` 发布 `${WEB_PORT:-8080}:8080` 到宿主机；`server`、`postgres`、`redis` 不发布端口，只在 Compose 内部网络通信。
- **配置安全**：`.env.production` 不提交（`.gitignore` 忽略 `.env.*`，仅放行 `.env.example` 与 `.env.production.example`）；应用启动时由 zod 校验环境变量，缺失或非法直接阻断启动。
- **应用防护**：`CORS_ORIGINS` 与 Better Auth `trustedOrigins` 统一来源校验；认证接口按客户端 IP 限流；`RateLimitGuard` 对敏感操作按客户端 IP 做 Redis 令牌桶限流并返回 `Retry-After`（Lua 原子执行、多实例共享计数；Redis 不可用时降级为单实例本地令牌桶）；安全响应头（`nosniff`、`X-Frame-Options`、`Referrer-Policy`、HSTS 等）；5xx 隐藏堆栈。
- **本地演练为 HTTP**：`PUBLIC_ORIGIN=http://localhost:8080` 时 `BETTER_AUTH_URL` 为 `http://`，Better Auth Cookie 的 `secure` 为 `false`。
- **正式上线需启用 HTTPS**：
  1. 在 `apps/web/Caddyfile` 中将站点地址改为正式域名（替换 `:8080`），由 Caddy 自动申请并续期 TLS 证书；同时在 `docker-compose.prod.yml` 暴露 `80` / `443` 端口（或由前置负载均衡终结 TLS）。
  2. 将 `.env.production` 中的 `PUBLIC_ORIGIN` 改为 `https://<域名>`（`BETTER_AUTH_URL`、`CORS_ORIGINS` 均由它派生）。
  3. 重新构建 `web` 镜像（更新 `VITE_API_BASE_URL`）并重启：`$COMPOSE up -d --build --wait`。
  4. 确认 Cookie 的 `secure` 已生效、注册/登录链路经 HTTPS 域名可正常完成。

---

## 11. 本机完整演练清单

按「构建镜像 → 迁移 → 启动 → 健康检查 → 备份 → 恢复 → 升级重启」执行：

- [ ] **准备环境与构建启动**

```bash
cp .env.production.example .env.production
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"
$COMPOSE config -q
$COMPOSE build
$COMPOSE up -d --wait
$COMPOSE ps -a
$COMPOSE logs migrate
```

预期：`migrate` 日志含 `[migrate] 迁移完成` 且退出码 0；`postgres`、`redis`、`server`、`web` 均为 healthy。

- [ ] **Caddy 路由、端口隔离与非 root**

```bash
curl -fsS http://localhost:8080/api/health/live
curl -fsS http://localhost:8080/api/health/ready
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/api/health          # 404
curl -fsS http://localhost:8080/ | grep -q '<div id="root">'
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/api/auth/get-session  # 200
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/api/notifications/stream  # 401
curl -s --max-time 2 http://localhost:3000/api/health/live; echo "exit=$?"         # 连接失败
$COMPOSE exec -T server id -un   # node
$COMPOSE exec -T web id -un      # caddy
```

- [ ] **健康检查双探针与 Redis 故障语义**

```bash
$COMPOSE stop redis
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/api/health/live   # 200
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/api/health/ready  # 503
$COMPOSE start redis
sleep 3
curl -fsS http://localhost:8080/api/health/ready                                 # 200
```

- [ ] **备份 → 模拟丢失 → 恢复**

按「5.4 恢复演练步骤」执行：注册标记用户 → 备份 → 删除数据 → `restore-db.sh` → 就绪探针正常且标记用户计数恢复为 1 → 清理标记数据。

- [ ] **升级重启与数据持久化**

```bash
$COMPOSE exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM drizzle.__drizzle_migrations"'
$COMPOSE up -d --build --wait
$COMPOSE logs migrate
$COMPOSE exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM drizzle.__drizzle_migrations"'
$COMPOSE stop
$COMPOSE up -d --wait
curl -fsS http://localhost:8080/api/health/ready
```

预期：升级前后迁移条数一致（重复迁移幂等）；执行 `$COMPOSE stop` 后再 `up`，数据保持且就绪探针正常。
