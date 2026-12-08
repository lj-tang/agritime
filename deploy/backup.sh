#!/usr/bin/env bash
# 知农时 · 每日备份
#
#   /agritime/deploy/backup.sh            # 手动跑一次
#   KEEP=30 /agritime/deploy/backup.sh    # 保留 30 天（默认 14）
#
# 备份内容：
#   1) data/ —— 作物库、病害库、指导规则、地域表等规则数据；
#   2) backend/var/ —— users.json（账号库 + 令牌签名密钥）、我的作物/地块/
#      历史、提醒、传感器、站点开关、超管审计日志（2026-11-23 起补入）；
#   3) MariaDB agritime 库全量 mysqldump —— 用户业务数据存 MySQL
#      （userdata / plot_history / reminders / sensors 表），不备份会丢；
#   4) 后端配置、nginx 站点配置、敏感环境文件、当前 git 版本号。
#
# 不备份 frontend/ 与 backend/build/：它们都能从 git 和一次编译完整还原。
#
# 定时任务（root）：
#   17 3 * * * /agritime/deploy/backup.sh >> /var/log/agritime-backup.log 2>&1
set -euo pipefail

# K12: 归档包含 /etc/agritime.env 与 users.json（令牌签名密钥），必须以 600 落盘。
# 显式 umask + 强制 chmod，避免 cron 的 umask 022 生成 644 归档。
umask 077

# 可选告警配置：在 /etc/agritime-backup.env 里设 BACKUP_ALERT_WEBHOOK=<机器人地址>
# （企业微信/钉钉群机器人均可，按企业微信 text 消息格式发送），也可以直接 export。
[ -f /etc/agritime-backup.env ] && . /etc/agritime-backup.env

DEST="${DEST:-/root/backups}"
KEEP="${KEEP:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"
TARBALL="$DEST/agritime-$STAMP.tar.gz"
SQLGZ="$DEST/agritime-$STAMP.mysql.gz"
ENV_FILE=/etc/agritime.env
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=agritime

log() { printf '[backup] %s\n' "$*"; }

# 失败时同时写 stderr、journald，并在配置了 webhook 时推一条告警；
# 任何一步失败都保持非零退出码，cron 日志里能看出来。
alert_fail() {
  local msg="$*"
  echo "[backup] 失败：$msg" >&2
  logger -t agritime-backup "备份失败：$msg" 2>/dev/null || true
  if [ -n "${BACKUP_ALERT_WEBHOOK:-}" ]; then
    # webhook URL 常带 key，不能出现在 curl argv（ps 可见）；写 600 配置文件再 -K。
    local cfg
    cfg="$(mktemp)"
    chmod 600 "$cfg"
    python3 - "$cfg" "$BACKUP_ALERT_WEBHOOK" "$(hostname)" "$msg" <<'PY'
import json, sys
cfg, url, host, msg = sys.argv[1:5]
payload = json.dumps({"msgtype": "text", "text": {"content": "[知农时备份失败] %s %s" % (host, msg)}}, ensure_ascii=False)
with open(cfg, "w", encoding="utf-8") as f:
    f.write('url = %s\n' % json.dumps(url))
    f.write('header = "Content-Type: application/json"\n')
    f.write('data = %s\n' % json.dumps(payload))
PY
    curl -sS -m 10 -K "$cfg" >/dev/null 2>&1 \
      || echo "[backup] 告警 webhook 发送失败（不影响备份失败状态）" >&2
    rm -f "$cfg"
  fi
  exit 1
}
trap 'alert_fail "第 ${LINENO} 行：${BASH_COMMAND}"' ERR

mkdir -p "$DEST"
chmod 700 "$DEST"

# 1) 文件备份：规则数据 + 账号/用户运行数据 + 配置与敏感环境
tar -czf "$TARBALL" -C / \
  agritime/data \
  agritime/backend/var \
  agritime/backend/application.properties \
  agritime/deploy/nginx/agritime.conf \
  etc/agritime.env \
  etc/nginx/sites-enabled/agritime \
  etc/nginx/sites-available
chmod 600 "$TARBALL"

# 2) MySQL 全量备份：账号密码从敏感环境文件读取，不回显、
#    不写进命令行（走 MYSQL_PWD，避免 ps 泄露）
if [ -f "$ENV_FILE" ]; then
  DB_USER="$(sed -n 's/^STORE_MYSQL_USER=//p' "$ENV_FILE" | tail -n1)"
  DB_PASS="$(sed -n 's/^STORE_MYSQL_PASSWORD=//p' "$ENV_FILE" | tail -n1)"
  DB_URL="$(sed -n 's/^STORE_MYSQL_URL=//p' "$ENV_FILE" | tail -n1)"
  [ -n "$DB_URL" ] && DB_NAME="$(printf '%s' "$DB_URL" | sed -n 's#.*://[^/]*/##p' | cut -d'?' -f1)"
fi

if [ -n "${DB_USER:-}" ] && [ -n "${DB_PASS:-}" ]; then
  ERR_FILE="$DEST/.agritime-$STAMP.dumperr"
  if MYSQL_PWD="$DB_PASS" mysqldump \
       -h"$DB_HOST" -P"$DB_PORT" -u"$DB_USER" \
       --single-transaction --routines --triggers --events \
       "$DB_NAME" 2>"$ERR_FILE" | gzip > "$SQLGZ"; then
    rm -f "$ERR_FILE"
  else
    sed 's/^/[backup]   /' "$ERR_FILE" >&2
    rm -f "$SQLGZ" "$ERR_FILE"
    alert_fail "MySQL 导出失败"
  fi
  # 空导出绝不能替换掉昨天的好备份
  if [ ! -s "$SQLGZ" ]; then
    rm -f "$SQLGZ"
    alert_fail "MySQL 导出为空，放弃本次备份"
  fi
  gzip -t "$SQLGZ"
  chmod 600 "$SQLGZ"
else
  log "未配置 STORE_MYSQL_USER/PASSWORD，跳过 MySQL 导出（文件备份已生成）"
fi

git -C /agritime rev-parse HEAD > "$DEST/agritime-$STAMP.rev"

# 只清理本脚本产出的归档，别碰目录里其它手工备份
find "$DEST" -maxdepth 1 -name 'agritime-*.tar.gz'  -mtime +"$KEEP" -delete
find "$DEST" -maxdepth 1 -name 'agritime-*.mysql.gz' -mtime +"$KEEP" -delete
find "$DEST" -maxdepth 1 -name 'agritime-*.rev'      -mtime +"$KEEP" -delete

if [ -f "$SQLGZ" ]; then
  log "$(date '+%F %T') 完成：$TARBALL ($(du -h "$TARBALL" | cut -f1)) + $SQLGZ ($(du -h "$SQLGZ" | cut -f1))"
  logger -t agritime-backup "备份成功：$TARBALL + $SQLGZ" 2>/dev/null || true
else
  log "$(date '+%F %T') 完成：$TARBALL ($(du -h "$TARBALL" | cut -f1))，未包含 MySQL 导出"
  logger -t agritime-backup "备份成功（无 MySQL 导出）：$TARBALL" 2>/dev/null || true
fi
