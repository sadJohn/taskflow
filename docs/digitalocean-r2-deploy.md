# DigitalOcean Droplet + Cloudflare R2 部署手册

本手册记录从创建 DigitalOcean Droplet（2GB 内存 + 2GB swap）到完成 TaskFlow 生产部署（Postgres / Redis 容器随 Compose 一起运行、头像等对象存储使用 Cloudflare R2）的完整步骤。

> 约定：标注「**本机**」的命令在本地终端执行；其余命令在 SSH 登录 Droplet 之后执行。

---

## 0. 准备清单

| 项目              | 说明                                                                          |
| ----------------- | ----------------------------------------------------------------------------- |
| DigitalOcean 账号 | 需绑定支付方式；Droplet 按小时计费、月费封顶（2GB 档 $12/月，约 $0.018/小时） |
| GitHub 仓库写权限 | 用于添加 Deploy Key 拉取私有仓库 `sadJohn/taskflow`                           |
| Cloudflare 账号   | 用于 R2 对象存储（免费额度 10GB 存储 + 免出站流量）                           |
| SSH 客户端        | 本机终端（macOS Terminal 即可）                                               |

本方案不买域名、不备案，先通过 `http://<DROPLET_IP>:8080` 访问。

---

## 1. 本机：准备 SSH Key

如果本机还没有 SSH 公钥：

```bash
ssh-keygen -t ed25519 -C "your-email@example.com"
cat ~/.ssh/id_ed25519.pub
```

复制输出的公钥内容，下一步创建 Droplet 时粘贴。

---

## 2. 创建 Droplet（DigitalOcean 控制台）

登录 <https://cloud.digitalocean.com> → **Create → Droplets**，按下面填写：

| 配置项                | 选择                                                 |
| --------------------- | ---------------------------------------------------- |
| Region                | **Singapore（SGP1）**，国内访问延迟低且无需备案      |
| Choose an image       | **Ubuntu 24.04 (LTS) x64**                           |
| Droplet Type          | **Basic**（Regular SSD，不要选 Premium / Dedicated） |
| CPU options           | **2GB / 1 vCPU / 50GB SSD / 2TB transfer（$12/月）** |
| Authentication Method | **SSH Key**，粘贴第 1 步的公钥；不要选密码登录       |
| Backups               | 关闭（自行用备份脚本 + 快照，省 20% 费用）           |
| Droplet hostname      | `taskflow-prod`（任意）                              |

创建完成后记下公网 IP（下文用 `<DROPLET_IP>` 表示）。

### 配置云防火墙（推荐）

控制台 → **Networking → Firewalls → Create Firewall**，名称 `taskflow-fw`：

| 方向     | 动作      | 协议 | 端口 | 来源                                                                                    |
| -------- | --------- | ---- | ---- | --------------------------------------------------------------------------------------- |
| Inbound  | **Allow** | TCP  | 22   | 你的本机公网 IP（IP Addresses 填 `39.180.208.98`；本机执行 `curl ipinfo.io/ip` 可查询） |
| Inbound  | **Allow** | TCP  | 8080 | All IPv4 / All IPv6（Web 对外端口）                                                     |
| Inbound  | **Allow** | TCP  | 80   | All IPv4 / All IPv6（预留，后续 HTTPS 用，可暂不加）                                    |
| Inbound  | **Allow** | TCP  | 443  | All IPv4 / All IPv6（预留，后续 HTTPS 用，可暂不加）                                    |
| Outbound | **Allow** | 默认 | 默认 | 保持创建防火墙时的默认出站规则（允许全部），无需手动修改                                |

注意事项：

- 表中全部是 **Allow（放行）** 规则，不需要配置任何 Deny 规则。
- 每条规则的 Type 选 `Custom`，Protocol 选 `TCP`，Port Range 填单个端口；80 和 443 要**分两条规则**添加。
- 控制台会报错 `All protocol type only permitted for deny rule`：这是因为入站放行规则里选了 `All` 协议或 `All` 端口，DO 只允许 deny 规则使用 All，改成具体 TCP + 端口即可。
- 创建后在 **Droplets** 页把 `taskflow-prod` 加入该防火墙。

---

## 3. Droplet 初始化

### 3.1 登录并创建部署用户

**本机**：

```bash
ssh root@<DROPLET_IP>
```

> 若本机有多把 SSH 密钥（如同时有 GitHub 用的 `id_ed25519` 和 DO 用的 `id_ed25519_do`），默认连接会尝试错的那把并报 `Permission denied (publickey)`。需要用 `-i` 指定添加给 DO 的私钥：`ssh -i ~/.ssh/id_ed25519_do root@<DROPLET_IP>`；也可在 `~/.ssh/config` 中配置 `Host <DROPLET_IP>` + `IdentityFile ~/.ssh/id_ed25519_do`。

**Droplet（root）**：

```bash
adduser --disabled-password --gecos "" deploy
usermod -aG sudo deploy
# deploy 无密码，配置免密 sudo，避免后续 sudo 时卡在密码提示
echo 'deploy ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/90-deploy
chmod 440 /etc/sudoers.d/90-deploy
visudo -c
# 复用 root 的 authorized_keys，使 deploy 可用同一把本机 SSH Key 登录
# 注意：不要用 rsync /root/.ssh /home/deploy/.ssh，若目标目录已存在会嵌套成 .ssh/.ssh 导致登录 Permission denied
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
install -m 600 -o deploy -g deploy /root/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys
```

退出后改用部署用户登录（后续所有步骤都用 `deploy`）：

**本机**：

```bash
exit
ssh deploy@<DROPLET_IP>
```

### 3.2 安装 Docker Engine 与 Compose v2

**Droplet（deploy）**：

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg

sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo usermod -aG docker deploy
```

`docker` 组需要重新登录生效：**本机**执行 `exit` 后再 `ssh deploy@<DROPLET_IP>`。验证：

```bash
docker version
docker compose version
```

### 3.3 添加 2GB swap

2GB 内存直接构建镜像容易 OOM，先加 2GB swap（构建前慢一些总比失败好）：

```bash
free -h
df -h /

sudo fallocate -l 2G /swapfile
# 若 fallocate 报错，改用：
# sudo dd if=/dev/zero of=/swapfile bs=1M count=2048 status=progress

sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile

grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# 降低 swap 使用倾向（默认 60 偏高）
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-swappiness.conf
sudo sysctl --system

# 验证：Swap 行应显示 2.0Gi
free -h
swapon --show
```

---

## 4. 拉取代码

### 4.1 生成 Deploy Key 并添加到 GitHub

**Droplet（deploy）**：

```bash
ssh-keygen -t ed25519 -C "taskflow-do-deploy" -f ~/.ssh/id_ed25519 -N ""
cat ~/.ssh/id_ed25519.pub
```

复制输出的公钥，在**本机浏览器**打开 GitHub 仓库 → **Settings → Deploy keys → Add deploy key**：

- Title：`taskflow-prod-droplet`
- Key：粘贴上面的公钥
- 不勾选 _Allow write access_（只读即可）

### 4.2 克隆仓库

**Droplet（deploy）**：

```bash
sudo mkdir -p /opt/taskflow
sudo chown deploy:deploy /opt/taskflow

ssh -T git@github.com   # 首次会询问 host key，输入 yes；应提示 authenticated
git clone git@github.com:sadJohn/taskflow.git /opt/taskflow
cd /opt/taskflow
```

---

## 5. 配置 Cloudflare R2

### 5.1 创建桶

1. 登录 <https://dash.cloudflare.com> → 左侧 **R2 Object Storage**（首次使用需开通，免费额度内不扣费）。
2. **Create bucket**，名称 `taskflow-media`，Location 选 **Automatic**（或 APAC），创建。
3. 进入桶 → 顶部 **Settings** 标签页 → 找到 **Public Development URL**（不同版本控制台也可能显示为 _Public access → R2.dev subdomain_）：
   - 方式 A（无域名体验用）：**Public Development URL → Enable** → 按提示输入 `allow` 确认，记下形如 `https://pub-xxxxxxxxxxxx.r2.dev` 的地址。
   - 方式 B（有域名时更佳）：在同一 Settings 页的 **Custom Domains** 中绑定自定义域名，记下如 `https://media.example.com`。
   - 注意：`r2.dev` 有速率限制，仅适合体验/测试。
4. 再 **Create bucket** 一个私有桶 `taskflow-private`，保持默认**私有**：**不要**开启 Public Development URL，也不要绑定自定义域名。任务附件等私有对象只由后端鉴权后签发 5 分钟预签名 GET 下载，不需要公网访问。
5. 记下 **Account ID**：Cloudflare 控制台 URL `dash.cloudflare.com/<ACCOUNT_ID>/...` 中的那串字符，或 R2 概览页右侧。

### 5.2 创建 S3 API 凭证

R2 → **Overview → API Tokens → Create Account API token**（或 Manage API Tokens）：

- Permissions：**Object Read & Write**
- Specify bucket：同时勾选 `taskflow-media` 与 `taskflow-private` 两个桶（若当前控制台仅允许单桶，可创建 Account 级 API Token 并授予两桶 Object Read & Write）
- TTL：Forever
- 创建后立即复制并妥善保存 **Access Key ID** 与 **Secret Access Key**（Secret 只显示一次）。

### 5.3 配置桶 CORS（浏览器直传必需）

桶 → **Settings → CORS Policy → Edit**，粘贴（把 `<DROPLET_IP>` 换成实际 IP）：

```json
[
  {
    "AllowedOrigins": ["http://<DROPLET_IP>:8080"],
    "AllowedMethods": ["GET", "HEAD", "PUT"],
    "AllowedHeaders": ["Content-Type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

`AllowedOrigins` 必须与 `.env.production` 中的 `PUBLIC_ORIGIN` 完全一致（含协议、端口，末尾不带斜杠），否则浏览器上传会报 CORS 错误。

私有桶 `taskflow-private` 同样需要配置浏览器直传的 CORS Policy（内容与上面一致，`AllowedMethods` 保留 `GET`、`HEAD`、`PUT`），否则详情页上传附件会被浏览器拦截；私有桶不需要也不应开启 Public Development URL。

---

## 6. 配置 `.env.production`

**Droplet（deploy）**，在 `/opt/taskflow` 下：

```bash
cd /opt/taskflow
cp .env.production.example .env.production

# 生成两个随机密钥，替换模板里的占位值
openssl rand -hex 16   # 用作 POSTGRES_PASSWORD
openssl rand -hex 32   # 用作 BETTER_AUTH_SECRET
```

用 `nano .env.production` 编辑为如下内容（所有占位符替换为实际值）：

```dotenv
WEB_PORT=8080
# 浏览器访问的完整源（含协议与端口，末尾不带斜杠）
PUBLIC_ORIGIN=http://<DROPLET_IP>:8080

POSTGRES_USER=taskflow
POSTGRES_PASSWORD=<步骤生成的 32 位 hex>
POSTGRES_DB=taskflow

BETTER_AUTH_SECRET=<步骤生成的 64 位 hex>

# 可选：需要 GitHub 登录才填；OAuth App 回调地址填 http://<DROPLET_IP>:8080/api/auth/callback/github
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
VITE_GITHUB_AUTH_ENABLED=false

# Cloudflare R2（对应第 5 步获取的值）
S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
S3_REGION=auto
S3_BUCKET=taskflow-media
S3_ACCESS_KEY_ID=<R2 Access Key ID>
S3_SECRET_ACCESS_KEY=<R2 Secret Access Key>
S3_FORCE_PATH_STYLE=true
S3_PUBLIC_URL=https://pub-xxxxxxxxxxxx.r2.dev
# 附件私有桶（保持默认私有，不开启 Public Development URL）
S3_PRIVATE_BUCKET=taskflow-private

# AI 助手与知识库（Key 留空时 AI 功能不可用但应用可启动）
GOOGLE_GENERATIVE_AI_API_KEY=
AI_MODEL=gemini-3.6-flash
AI_EMBEDDING_MODEL=gemini-embedding-2

# 管理员邮箱白名单，逗号分隔；留空时无管理员
ADMIN_EMAILS=
```

说明：

- `PUBLIC_ORIGIN` 同时是 Better Auth 地址、CORS 来源和前端镜像构建参数；**修改后必须重建 `web` 镜像**。
- R2 的 `S3_ENDPOINT` 中的 `<ACCOUNT_ID>` 是账号 ID，不是桶名。
- `S3_PUBLIC_URL` 不带末尾斜杠（代码里已做容错，但建议规范填写）。
- 六项 S3 变量（endpoint / bucket / access key / secret / public url）缺一不可，否则头像上传能力降级为不可用。
- `S3_PRIVATE_BUCKET` 为私有桶（默认私有、不开启 Public Development URL，当前用于任务附件，如 `taskflow-private`）；留空时附件上传/下载降级为不可用，但不影响头像与任务描述图片。附件下载由后端鉴权后签发短时预签名 GET，无需公网访问。
- `GOOGLE_GENERATIVE_AI_API_KEY` 留空时 AI 功能不可用但应用正常启动；`ADMIN_EMAILS` 为空时无管理员。数据库镜像为 `pgvector/pgvector:pg19`，首次启动 `migrate` 会自动启用 `vector` 扩展，无需手工操作。

---

## 7. 构建并启动

**Droplet（deploy）**，在 `/opt/taskflow` 下：

```bash
cd /opt/taskflow
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"

# 校验 Compose 配置与变量替换
$COMPOSE config -q

# 确认 swap 已生效（Swap: 2.0Gi）
free -h

# 构建镜像：2GB + 2GB swap 下耗时较长，耐心等待；可另开终端用 free -h 观察内存
$COMPOSE build

# 启动全部服务并等待健康检查通过
$COMPOSE up -d --wait --wait-timeout 180
$COMPOSE ps -a            # migrate 应为 exited (0)，server/web/postgres/redis 为 running (healthy)
$COMPOSE logs migrate     # 查看迁移输出

# 容器内自检
curl -fsS http://127.0.0.1:8080/api/health/ready
```

预期 `/api/health/ready` 返回 `status/database/redis` 均为 `ok`。

> 每次新开 SSH 会话都要重新定义 `COMPOSE` 变量；也可以写入 `~/.bashrc` 或直接用完整命令。

---

## 8. 验证部署

### 8.1 本机验证

**本机**：

```bash
curl -fsS http://<DROPLET_IP>:8080/api/health/live
curl -fsS http://<DROPLET_IP>:8080/api/health/ready
curl -s -o /dev/null -w '%{http_code}\n' http://<DROPLET_IP>:8080/api/health   # 404
```

浏览器访问 `http://<DROPLET_IP>:8080`，应能看到登录/注册页面；注册一个账号并登录。

### 8.2 验证 R2 头像上传

进入设置页上传头像，确认：

1. 浏览器 Network 中预签名 PUT 请求返回 `200`（请求域名是 `<ACCOUNT_ID>.r2.cloudflarestorage.com`）。
2. 头像图片地址为 `https://pub-xxxxxxxxxxxx.r2.dev/avatars/...`，能正常加载。
3. Cloudflare R2 控制台桶内出现 `avatars/` 前缀对象。

### 8.3 常见问题排查

| 现象                                     | 排查方向                                                                                                                                        |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 本地 curl 超时 / 无法访问                | DO Cloud Firewall 是否放行 8080；Droplet 内 `docker ps` 看 web 是否启动                                                                         |
| `$COMPOSE build` 被 OOM Kill             | `free -h` 确认 swap 已启用；分开构建 `$COMPOSE build server` 与 `$COMPOSE build web`；仍失败可临时再加 2G swap，或改为本地 `buildx` 构建推 GHCR |
| 页面 502 / 空白                          | `$COMPOSE logs server` 与 `$COMPOSE logs web`；确认 `server` healthcheck 为 healthy                                                             |
| `migrate` 非零退出                       | `$COMPOSE logs migrate`；检查 `POSTGRES_*` 变量与卷是否正常                                                                                     |
| 头像上传浏览器报 CORS 错误               | R2 桶 CORS 的 `AllowedOrigins` 是否与 `PUBLIC_ORIGIN` 完全一致（含端口、无尾斜杠）                                                              |
| 上传返回 403                             | R2 API Token 权限是否 Object Read & Write、是否限定到 `taskflow-media` 桶                                                                       |
| 上传成功但图片 404 / 裂图                | `S3_PUBLIC_URL` 是否为桶的公开地址（r2.dev 或自定义域名）且已开启公开访问                                                                       |
| 接口报存储不可用（`StorageUnavailable`） | `.env.production` 中 S3 变量是否填写完整；修改后执行 `$COMPOSE up -d --force-recreate server` 使环境变量生效                                    |

---

## 9. 备份与运维

### 9.1 定时备份数据库

**Droplet（deploy）**：

```bash
sudo mkdir -p /var/backups/taskflow
sudo chown deploy:deploy /var/backups/taskflow
sudo chmod 700 /var/backups/taskflow

# 手动执行一次验证
cd /opt/taskflow
BACKUP_DIR=/var/backups/taskflow ./scripts/backup-db.sh
ls -lh /var/backups/taskflow

# 配置 cron：每天 03:00 备份、03:30 清理 14 天前备份
crontab -e
```

写入：

```cron
0 3 * * * cd /opt/taskflow && BACKUP_DIR=/var/backups/taskflow ./scripts/backup-db.sh >> /home/deploy/taskflow-backup.log 2>&1
30 3 * * * find /var/backups/taskflow -name 'taskflow-*.dump' -mtime +14 -delete
```

> 备份文件与数据库在同一台 Droplet 上，机器销毁会一起丢失。体验结束前用 `scp` 把 dump 和 `.env.production` 拷回本机留存。

### 9.2 常规运维命令

```bash
cd /opt/taskflow
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"

$COMPOSE logs -f server           # 查看后端日志（JSON 行）
$COMPOSE logs --tail 100 postgres # 查看数据库日志
$COMPOSE ps -a                    # 查看所有服务状态
$COMPOSE restart server           # 重启后端

# 更新代码并重新部署
git pull
$COMPOSE build
$COMPOSE up -d --wait --wait-timeout 180
```

恢复数据库（会中断服务，见 `docs/deployment.md` 第 5 节）：

```bash
./scripts/restore-db.sh /var/backups/taskflow/<备份文件>.dump
```

---

## 10. 结束体验：导出与销毁

**本机**：

```bash
# 导回关键文件
scp deploy@<DROPLET_IP>:/opt/taskflow/.env.production ./taskflow-do.env.production
scp -r deploy@<DROPLET_IP>:/var/backups/taskflow ./taskflow-backups
```

**DigitalOcean 控制台**：

1. 可选：先给 Droplet 拍快照（约 $0.06/GB/月，确认快照费用后再决定是否保留）。
2. **Destroy Droplet**（彻底销毁后停止计费；仅 Power Off 仍会按小时计费）。
3. 不再需要时一并删除快照和云防火墙（防火墙免费）。

---

## 11. 后续可选：绑定域名与 HTTPS

当前编排的 Caddy 只监听 `:8080` 提供纯 HTTP，没有自动 TLS。若后续想体验真实 HTTPS：

1. 将 `apps/web/Caddyfile` 改为按域名站点地址监听 443（Caddy 自动申请 Let's Encrypt 证书）并做 80 → 443 跳转，同时在 `docker-compose.prod.yml` 中把 `web` 发布端口改为 `80:80`、`443:443`。
2. `.env.production` 的 `PUBLIC_ORIGIN` 改为 `https://<你的域名>`，R2 桶 CORS 的 `AllowedOrigins` 同步加入 `https://<你的域名>`。
3. 重新构建 `web` 镜像并启动：`$COMPOSE build web && $COMPOSE up -d --wait`。
4. 若启用 GitHub 登录，OAuth App 回调地址改为 `https://<你的域名>/api/auth/callback/github`。
