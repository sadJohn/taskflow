#!/usr/bin/env bash
set -euo pipefail
set -E

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BACKUP_FILE="${1:-}"
if [[ -n "$BACKUP_FILE" && "$BACKUP_FILE" != /* ]]; then
  BACKUP_FILE="$PWD/$BACKUP_FILE"
fi
cd "$SCRIPT_DIR/.."

ENV_FILE="${ENV_FILE:-.env.production}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"

compose() {
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

if [[ -z "$BACKUP_FILE" ]]; then
  echo "[restore] 用法: $0 <backup-file>" >&2
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "[restore] 环境变量文件不存在: $ENV_FILE" >&2
  exit 1
fi

if [[ ! -f "$BACKUP_FILE" ]]; then
  echo "[restore] 备份文件不存在: $BACKUP_FILE" >&2
  exit 1
fi

if [[ ! -s "$BACKUP_FILE" ]]; then
  echo "[restore] 备份文件为空: $BACKUP_FILE" >&2
  exit 1
fi

on_error() {
  local exit_code=$?
  echo "[restore] 恢复失败（退出码: ${exit_code}），已中止执行" >&2
  exit "$exit_code"
}
trap on_error ERR

echo "[restore] 校验备份归档: ${BACKUP_FILE}"
compose exec -T postgres sh -c 'pg_restore --list' < "$BACKUP_FILE" > /dev/null

echo "[restore] 停止 web 与 server 服务"
compose stop web server

echo "[restore] 重建数据库"
compose exec -T postgres sh -c 'dropdb -U "$POSTGRES_USER" --force "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'

echo "[restore] 导入备份数据"
compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges --exit-on-error' < "$BACKUP_FILE"

echo "[restore] 补齐待执行的数据库迁移"
compose run --rm migrate

echo "[restore] 重新拉起服务并等待健康检查"
compose up -d --wait

echo "[restore] 恢复完成"