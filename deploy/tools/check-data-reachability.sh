#!/usr/bin/env bash
# S02 · 数据源可达性验证
# 用法：bash deploy/tools/check-data-reachability.sh
# 输入：deploy/data-source-urls.txt（与 S01 数据集总表一一对应）
# 输出：终端逐项 HTTP 状态 + data/region/reachability-latest.json（含判定与回退）
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
URLS="$ROOT/deploy/data-source-urls.txt"
CATALOG="$ROOT/data/region/dataset-catalog.json"
OUT="$ROOT/data/region/reachability-latest.json"
TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT

printf '%-6s %-6s %s\n' 'ID' 'HTTP' 'URL'
while IFS='|' read -r id url; do
  [ -z "${id:-}" ] && continue
  url=${url%$'\r'}
  code=$(curl -L -o /dev/null -s -w '%{http_code}' --max-time 12 "$url" 2>/dev/null || true)
  code=${code:-000}
  printf '%-6s %-6s %s\n' "$id" "$code" "$url"
  printf '%s|%s|%s\n' "$id" "$code" "$url" >> "$TMP"
done < "$URLS"

python3 - "$TMP" "$CATALOG" "$OUT" <<'PY'
import json, sys
from datetime import datetime, timezone

raw_path, catalog_path, out_path = sys.argv[1:4]
catalog = json.load(open(catalog_path, encoding="utf-8"))
meta = {d["id"]: d for d in catalog["datasets"]}

items = []
for line in open(raw_path, encoding="utf-8"):
    line = line.rstrip("\n")
    if not line:
        continue
    sid, code, url = line.split("|", 2)
    try:
        n = int(code)
    except ValueError:
        n = 0
    if 200 <= n < 400:
        verdict = "可用"
    elif n in (401, 403, 406, 429):
        verdict = "受限"
    elif n == 0:
        verdict = "不可达"
    else:
        verdict = "服务端错误"
    d = meta.get(sid, {})
    items.append({
        "id": sid,
        "url": url,
        "http": code,
        "verdict": verdict,
        "name": d.get("name", ""),
        "license": d.get("license", ""),
        "consumers": d.get("consumers", []),
        "fallback": d.get("fallback", ""),
    })

doc = {
    "checkedAt": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
    "method": "curl -L -o /dev/null -s -w %{http_code} --max-time 12",
    "environment": "华为云 ECS /agritime",
    "total": len(items),
    "summary": {
        "可用": sum(i["verdict"] == "可用" for i in items),
        "受限": sum(i["verdict"] == "受限" for i in items),
        "不可达": sum(i["verdict"] == "不可达" for i in items),
        "服务端错误": sum(i["verdict"] == "服务端错误" for i in items),
    },
    "items": items,
}
with open(out_path, "w", encoding="utf-8") as f:
    json.dump(doc, f, ensure_ascii=False, indent=2)
    f.write("\n")
print("\n汇总:", doc["summary"])
print("明细已写入", out_path)
for i in items:
    print(f"  {i['id']}  {i['http']:>4}  {i['verdict']:<6} 回退：{i['fallback']}")
PY
