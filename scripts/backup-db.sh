#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE="${ENV_FILE:-.env.production}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
BACKUP_DIR="${BACKUP_DIR:-backups}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "[backup] 环境变量文件不存在: $ENV_FILE" >&2
  exit 1
fi

compose() {
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

mkdir -p "$BACKUP_DIR"
timestamp="$(date +%Y%m%d-%H%M%S)"
target="${BACKUP_DIR}/taskflow-${timestamp}.dump"
tmp_file="$(mktemp "${BACKUP_DIR}/.taskflow-backup.XXXXXX")"

cleanup() {
  rm -f "$tmp_file"
}
trap cleanup EXIT

echo "[backup] 导出数据库: ${target}"
if ! compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-privileges' > "$tmp_file"; then
  echo "[backup] pg_dump 执行失败" >&2
  exit 1
fi

if [[ ! -s "$tmp_file" ]]; then
  echo "[backup] 导出文件为空" >&2
  exit 1
fi

if ! compose exec -T postgres sh -c 'pg_restore --list' < "$tmp_file" > /dev/null; then
  echo "[backup] 备份归档校验失败" >&2
  exit 1
fi

mv "$tmp_file" "$target"
echo "[backup] 备份完成: $target"