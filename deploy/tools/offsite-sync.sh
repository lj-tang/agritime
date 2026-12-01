#!/usr/bin/env bash
# 知农时 · 异地备份同步（G2）
# 用法：RSYNC_TARGET=user@host:/path/to/backups bash deploy/tools/offsite-sync.sh
# 未配置 RSYNC_TARGET 时直接退出 0（不报错），避免未配置目标时 cron 刷屏。
set -uo pipefail

SRC="${BACKUP_SRC:-/root/backups/}"
TARGET="${RSYNC_TARGET:-}"
LOG="${OFFSITE_LOG:-/var/log/crop-calendar/offsite-sync.log}"
mkdir -p "$(dirname "$LOG")"

if [ -z "$TARGET" ]; then
  printf '%s SKIP：未设置 RSYNC_TARGET，异地同步未启用\n' "$(date -Is)" >> "$LOG"
  exit 0
fi

if ! command -v rsync >/dev/null 2>&1; then
  printf '%s FAIL：找不到 rsync\n' "$(date -Is)" >> "$LOG"
  exit 1
fi

# --partial 允许断点续传；--delete 让异地副本与源一致；失败只记日志，不影响线上
if rsync -az --partial --delete "$SRC" "$TARGET" >>"$LOG" 2>&1; then
  printf '%s OK：%s -> %s\n' "$(date -Is)" "$SRC" "$TARGET" >> "$LOG"
  exit 0
fi
printf '%s FAIL：rsync 失败，目标 %s\n' "$(date -Is)" "$TARGET" >> "$LOG"
exit 1
