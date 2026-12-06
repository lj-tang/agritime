#!/usr/bin/env bash
# 安装 SSH 登录 brief：每次登录服务器显示开发规范与当前进度。
# 用法：bash /agritime/deploy/install-login-brief.sh
set -euo pipefail

TARGET_DIR=/etc/update-motd.d
TARGET="$TARGET_DIR/00-agritime-brief"

if [ ! -d "$TARGET_DIR" ]; then
  echo "[login-brief] 未找到 $TARGET_DIR，当前系统可能不支持动态 motd" >&2
  exit 1
fi

cat > "$TARGET" <<'EOF'
#!/bin/sh
# 知农时 · SSH 登录 brief（由 deploy/install-login-brief.sh 生成，勿手工改）
printf '\n========== 知农时 / AGRITIME ==========\n'

if [ -d /agritime/.git ]; then
  BRANCH="$(git -C /agritime branch --show-current 2>/dev/null || printf unknown)"
  HEAD_SHORT="$(git -C /agritime rev-parse --short HEAD 2>/dev/null || printf unknown)"
  HEAD_MSG="$(git -C /agritime log -1 --format=%s 2>/dev/null || printf 'no commit')"
  DIRTY="$(git -C /agritime status --porcelain 2>/dev/null | wc -l)"
  printf '仓库   : https://github.com/lj-tang/agritime.git\n'
  printf '分支   : %s  提交: %s\n' "$BRANCH" "$HEAD_SHORT"
  printf '最近提交: %s\n' "$HEAD_MSG"
  printf '工作区 : %s 个未提交变更\n' "$DIRTY"
else
  printf '警告  : /agritime 不是 git 工作区\n'
fi

printf '线上   : http://115.175.44.27/\n'
printf '部署   : cd /agritime && deploy/deploy.sh\n'
printf '文档   : /agritime/docs/服务器登录须知.md\n'

if command -v systemctl >/dev/null 2>&1; then
  printf '服务   : crop-calendar=%s nginx=%s\n' \
    "$(systemctl is-active crop-calendar.service 2>/dev/null || printf unknown)" \
    "$(systemctl is-active nginx 2>/dev/null || printf unknown)"
fi
if command -v curl >/dev/null 2>&1; then
  printf 'health : %s\n' "$(curl -s -o /dev/null -w '%{http_code}' -m 2 http://127.0.0.1:8080/health 2>/dev/null || printf DOWN)"
fi

printf '\n--- 开发规范（节选）---\n'
if [ -f /agritime/docs/服务器登录须知.md ]; then
  sed -n '1,46p' /agritime/docs/服务器登录须知.md
else
  printf '找不到 /agritime/docs/服务器登录须知.md\n'
fi
printf '\n======================================\n\n'
EOF

chmod 755 "$TARGET"
echo "[login-brief] 已安装 $TARGET"
