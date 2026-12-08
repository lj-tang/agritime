#!/usr/bin/env bash
# 知农时 · 一键部署
#
#   在服务器上执行：  /agritime/deploy/deploy.sh
#   指定分支：        BRANCH=dev /agritime/deploy/deploy.sh
#   只重编译不拉取：  SKIP_PULL=1 /agritime/deploy/deploy.sh
#
# 做四件事：拉取仓库 → 编译后端 → 重启服务 → 健康检查（失败自动回滚）
# 前端是静态文件，nginx 直接指向 /agritime/frontend/pages，无需构建。
set -euo pipefail

APP_DIR="${APP_DIR:-/agritime}"
BACKEND_DIR="$APP_DIR/backend"
BRANCH="${BRANCH:-main}"
SERVICE="${SERVICE:-crop-calendar.service}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8080/health}"

log() { printf '[deploy] %s\n' "$*"; }
die() { printf '[deploy] 失败：%s\n' "$*" >&2; exit 1; }

command -v git   >/dev/null 2>&1 || die "找不到 git"
command -v javac >/dev/null 2>&1 || die "找不到 javac（apt install default-jdk）"

cd "$APP_DIR"
[ -d .git ] || die "$APP_DIR 不是 git 仓库，先执行一次 deploy/init-server.sh"

# G4：MariaDB 驱动 jar 被 .gitignore 忽略，新克隆按 README 自动下载，避免编译失败
LIB_DIR="$APP_DIR/lib"
JAR="$LIB_DIR/mariadb-java-client-3.3.3.jar"
if [ ! -s "$JAR" ]; then
  mkdir -p "$LIB_DIR"
  log "下载 MariaDB 驱动（lib/ 不入库）"
  TMP_JAR="$JAR.tmp.$$"
  curl -fsSL --retry 3 -o "$TMP_JAR" \
    https://repo.maven.apache.org/maven2/org/mariadb/jdbc/mariadb-java-client/3.3.3/mariadb-java-client-3.3.3.jar \
    || { rm -f "$TMP_JAR"; die "驱动下载失败，请手动放到 $JAR"; }
  [ -s "$TMP_JAR" ] || { rm -f "$TMP_JAR"; die "驱动下载为空，请重试"; }
  mv -f "$TMP_JAR" "$JAR"
fi

PREV="$(git rev-parse HEAD)"
log "当前版本 ${PREV:0:7}（$(git log -1 --format=%s "$PREV" | cut -c1-40)）"

# ---------- 1. 拉取 ----------
if [ "${SKIP_PULL:-0}" != "1" ]; then
  # 国内 ECS 到 GitHub 的 TLS 连接经常被掐断（GnuTLS recv error -110），
  # 单次 fetch 失败率不低，所以重试三次；仍失败时若本地已有该分支就带警告继续。
  fetch_ok=0
  for i in 1 2 3; do
    if git fetch --prune origin; then fetch_ok=1; break; fi
    [ "$i" -lt 3 ] && { log "拉取失败（第 $i 次），3 秒后重试"; sleep 3; }
  done
  if [ "$fetch_ok" != "1" ]; then
    if git rev-parse --verify -q "origin/$BRANCH" >/dev/null; then
      log "警告：拉取持续失败，沿用本地已知的 origin/$BRANCH（可能不是最新）"
    else
      die "拉取失败，本地也没有 origin/$BRANCH 可回退"
    fi
  fi

  TARGET="$(git rev-parse "origin/$BRANCH")"
  if [ "$PREV" = "$TARGET" ]; then
    log "远端无新提交，仍继续重编译"
  elif git merge-base --is-ancestor "$TARGET" "$PREV"; then
    # 本地 HEAD 比 origin 更新：说明有提交没推上去（这台机器到 GitHub 经常断）。
    # 此时 reset --hard 会把新代码直接抹掉，改成跳过重置、按当前工作区部署。
    log "警告：本地 ${PREV:0:7} 领先 origin/$BRANCH ${TARGET:0:7}（有提交未推送）"
    log "警告：跳过 reset，按当前工作区部署；请尽快补推，否则下次正常部署会回退"
  elif git merge-base --is-ancestor "$PREV" "$TARGET"; then
    log "更新代码 ${PREV:0:7} -> ${TARGET:0:7}"
    # G6：reset 前留一个可找回的标签，避免覆盖服务器上的临时改动
    WIP_TAG="wip/pre-deploy-$(date +%Y%m%d-%H%M%S)"
    git tag "$WIP_TAG" "$PREV" 2>/dev/null || true
    log "已打保护标签 $WIP_TAG（git reset --hard $WIP_TAG 可找回部署前状态）"
    # 服务器是纯部署端，本地改动一律丢弃，以仓库为准
    git reset --hard "origin/$BRANCH"
  else
    # 双方各有对方没有的提交：自动 reset 会静默丢掉一边，必须人工处理
    log "严重：本地与 origin/$BRANCH 已分叉，脚本不做自动处理"
    log "  本地独有：$(git rev-list --count "$TARGET..$PREV") 个提交"
    log "  远端独有：$(git rev-list --count "$PREV..$TARGET") 个提交"
    die "分支分叉，请人工处理后重跑（或 SKIP_PULL=1 只部署当前工作区）"
  fi
fi

# ---------- 1.5 nginx 站点配置 ----------
# 服务器上的 /etc/nginx/sites-enabled/agritime 必须是「指向仓库配置的软链接」，
# 否则改了 deploy/nginx/agritime.conf 也不会生效（历史遗留：曾是普通文件，
# 每次都要手工 sed，且内容会悄悄漂移）。这里自动校正软链并热加载；
# 配置校验失败时保持旧配置继续运行，不把 nginx 带崩。
NGINX_SRC="$APP_DIR/deploy/nginx/agritime.conf"
NGINX_LINK="/etc/nginx/sites-enabled/agritime"
NGINX_BAK=""
if command -v nginx >/dev/null 2>&1 && [ -f "$NGINX_SRC" ] && [ -d /etc/nginx/sites-enabled ]; then
  if [ -e "$NGINX_LINK" ] || [ -L "$NGINX_LINK" ]; then
    if [ -L "$NGINX_LINK" ] && grep -q "listen 443 ssl" "$NGINX_LINK" 2>/dev/null; then
      # enable-https.sh 会把站点分离到 /etc 下的独立 HTTPS 配置；
      # 这里若强行指回仅 80 端口的仓库配置，HTTPS 会被静默抹掉。
      log "检测到独立 HTTPS 站点配置，保留 $NGINX_LINK"
    elif [ -L "$NGINX_LINK" ] && [ "$(readlink "$NGINX_LINK")" = "$NGINX_SRC" ]; then
      log "nginx 配置已是软链，跳过替换"
    else
      NGINX_BAK="/etc/nginx/agritime.conf.bak-$(date +%s)"
      [ -e "$NGINX_LINK" ] && cp -a "$NGINX_LINK" "$NGINX_BAK" 2>/dev/null || true
      rm -f "$NGINX_LINK"
      ln -s "$NGINX_SRC" "$NGINX_LINK"
      log "已将 $NGINX_LINK 指向仓库配置"
    fi
    if nginx -t >/dev/null 2>&1; then
      systemctl reload nginx && log "nginx 配置校验通过并已热加载"
    else
      log "nginx 配置校验失败，保持当前进程配置；请检查 $NGINX_SRC"
      nginx -t 2>&1 | head -5 >&2 || true
      if [ -n "$NGINX_BAK" ] && [ -f "$NGINX_BAK" ]; then
        rm -f "$NGINX_LINK" && cp -a "$NGINX_BAK" "$NGINX_LINK"
        log "已恢复替换前的站点配置（$NGINX_BAK）"
      fi
      die "nginx 配置校验失败，未继续部署"
    fi
  else
    log "跳过 nginx：未找到 $NGINX_LINK（非本仓库部署形态）"
  fi
fi

# ---------- 2. 编译 ----------
log "编译后端（$(find "$BACKEND_DIR/src" -name '*.java' | wc -l) 个源文件）"
rm -rf "$BACKEND_DIR/build/classes.new"
mkdir -p "$BACKEND_DIR/build/classes.new"
if ! ( cd "$BACKEND_DIR" && javac -encoding UTF-8 -d build/classes.new $(find src -name '*.java') ) 2>"$BACKEND_DIR/build/javac.err"; then
  echo "----- javac 输出 -----" >&2
  head -30 "$BACKEND_DIR/build/javac.err" >&2
  rm -rf "$BACKEND_DIR/build/classes.new"
  die "编译失败，旧版本继续运行，未重启服务"
fi
log "编译通过"

# ---------- 3. 切换字节码并重启 ----------
rm -rf "$BACKEND_DIR/build/classes.prev"
[ -d "$BACKEND_DIR/build/classes" ] && mv "$BACKEND_DIR/build/classes" "$BACKEND_DIR/build/classes.prev"
mv "$BACKEND_DIR/build/classes.new" "$BACKEND_DIR/build/classes"
log "重启 $SERVICE"
systemctl restart "$SERVICE"

# ---------- 4. 健康检查 ----------
ok=0
for _ in $(seq 1 10); do
  sleep 2
  if curl -sf -m 3 "$HEALTH_URL" >/dev/null 2>&1; then ok=1; break; fi
done

if [ "$ok" = "1" ]; then
  rm -rf "$BACKEND_DIR/build/classes.prev" "$BACKEND_DIR/build/javac.err"
  log "部署成功，版本 $(git rev-parse --short HEAD)"
  exit 0
fi

# ---------- 回滚 ----------
log "健康检查未通过，回滚到 ${PREV:0:7}"
if [ -n "$NGINX_BAK" ] && [ -f "$NGINX_BAK" ]; then
  rm -f "$NGINX_LINK"
  cp -a "$NGINX_BAK" "$NGINX_LINK"
  systemctl reload nginx >/dev/null 2>&1 || true
  log "已回滚替换前的 nginx 配置"
fi
# 回滚会丢弃工作区；先把本地未提交改动和当前 HEAD 留痕，便于找回。
WIP_TAG="pre-deploy-rollback-$(date +%s)"
git stash push -u -m "$WIP_TAG" >/dev/null 2>&1 || true
git tag -f "$WIP_TAG" HEAD >/dev/null 2>&1 || true
log "回滚前已留痕：stash/tag $WIP_TAG"
git reset --hard "$PREV" >/dev/null 2>&1 || true
rm -rf "$BACKEND_DIR/build/classes"
[ -d "$BACKEND_DIR/build/classes.prev" ] && mv "$BACKEND_DIR/build/classes.prev" "$BACKEND_DIR/build/classes"
systemctl restart "$SERVICE"
die "已回滚到上一个版本，请查看 journalctl -u $SERVICE -n 50"
