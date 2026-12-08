#!/usr/bin/env bash
# 全量测试入口（Linux / macOS / CI 用）。Windows 用 deploy/tools/test-all.ps1。
#
#   bash deploy/tools/test-all.sh
#
# 顺序：后端编译 → 后端回归 → 前端测试 → 契约 → 数据 → 小程序 → 静态审计 → 登录态冒烟 → 浏览器 E2E。
# 登录态冒烟放在 E2E 之前：E2E 自己也起 8080，两个后端先后启停容易串端口。
# 任一步失败即退出，便于 CI 与本地一键自检。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

echo "== 1/9 后端编译（按 Java 21 兼容性校验，避免本地高版本 JDK 掩盖 CI 失败）=="
mkdir -p backend/build/classes
javac --release 21 -encoding UTF-8 -d backend/build/classes $(find backend/src -name '*.java')

echo "== 2/9 后端回归测试 =="
bash backend/test/run.sh

echo "== 3/9 前端页面测试 =="
node frontend/tests/pages.test.js

echo "== 4/9 契约校验 =="
node shared/constants/validate-contracts.js

echo "== 5/9 数据资产接线检查 =="
python3 deploy/tools/check-data-assets.py

echo "== 6/9 小程序共享模块漂移检查 =="
node miniprogram/scripts/verify.js

echo "== 7/9 静态全仓审计 =="
python3 deploy/tools/static-audit.py

echo "== 8/9 登录态接口冒烟 =="
if [ "${SKIP_SMOKE:-0}" = "1" ]; then
  echo "SKIP_SMOKE=1，跳过接口冒烟"
else
  if curl -sf --max-time 2 http://127.0.0.1:8080/health >/dev/null 2>&1; then
    python3 deploy/tools/smoke-auth-flows.py
  else
    # 后端按 backend/ 作为工作目录读取 var/ 与 application.properties，
    # 从仓库根启动会让注册表落到 ROOT/var 并导致注册接口异常。
    # 线上默认关闭注册；冒烟要建两个临时账号，这里显式打开。
    ( cd backend && AUTH_ALLOW_REGISTER=true java -cp build/classes com.cropcalendar.Server ) &
    SMOKE_PID=$!
    trap 'kill "$SMOKE_PID" 2>/dev/null || true' EXIT
    curl -sf --retry 20 --retry-delay 1 --retry-connrefused http://127.0.0.1:8080/health >/dev/null
    python3 deploy/tools/smoke-auth-flows.py
    kill "$SMOKE_PID" 2>/dev/null || true
    trap - EXIT
  fi
fi

echo "== 9/9 浏览器冒烟测试 =="
if [ "${SKIP_E2E:-0}" = "1" ]; then
  echo "SKIP_E2E=1，跳过浏览器测试"
else
  node frontend/tests/e2e/run.js
fi

echo "全部通过。"
