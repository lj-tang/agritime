#!/usr/bin/env bash
# 知农时 · 低成本探活（G3）
# 每 5 分钟由 cron 调用：/health + 首页 + 时间线页都要 200。
# 失败写 /var/log/crop-calendar/probe.log；配置 WEBHOOK_URL 时额外发一条告警。
# 连续失败才告警（默认 2 次），避免单次抖动刷屏。
set -uo pipefail

BASE="${PROBE_BASE:-http://127.0.0.1}"
LOG="${PROBE_LOG:-/var/log/crop-calendar/probe.log}"
STATE="${PROBE_STATE:-/agritime/backend/var/probe-failures}"
ALERTED="${PROBE_ALERTED:-/agritime/backend/var/probe-alerted}"
THRESHOLD="${PROBE_THRESHOLD:-2}"
WEBHOOK="${WEBHOOK_URL:-}"

mkdir -p "$(dirname "$LOG")" "$(dirname "$STATE")"
fails=0
for path in /health /index.html /timeline.html; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 "$BASE$path" || true)
  if [ "$code" != "200" ]; then
    fails=$((fails + 1))
    printf '%s FAIL %s -> %s\n' "$(date -Is)" "$path" "$code" >> "$LOG"
  fi
done

if [ "$fails" -eq 0 ]; then
  printf '0' > "$STATE"
  printf '0' > "$ALERTED"
  exit 0
fi

total=$(cat "$STATE" 2>/dev/null || printf '0')
case "$total" in ''|*[!0-9]*) total=0 ;; esac
total=$((total + 1))
printf '%s' "$total" > "$STATE"

alerted=$(cat "$ALERTED" 2>/dev/null || printf '0')
if [ "$total" -ge "$THRESHOLD" ] && [ "$alerted" != "1" ]; then
  msg="知农时探活失败：连续 ${total} 轮，本轮 ${fails}/3 个端点异常"
  printf '%s %s\n' "$(date -Is)" "$msg" >> "$LOG"
  if [ -n "$WEBHOOK" ]; then
    curl -s --max-time 8 -H 'Content-Type: application/json' \
      -d "{\"msgtype\":\"text\",\"text\":{\"content\":\"$msg\"}}" "$WEBHOOK" >/dev/null 2>&1 || true
  fi
  printf '1' > "$ALERTED"
fi
exit 0
