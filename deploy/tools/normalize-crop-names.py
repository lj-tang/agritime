#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""统一 400 作物显示名：name = standardName = properties.displayName。

旧名（含产地/茬口示例，如「山东金乡大蒜」「番茄（露地）」）不删除：
  - 写入 nameAliases，供检索与回溯；
  - 写入 nameNote，说明归一口径；
  - alias.json 中原有别名保持不变，旧输入仍可命中。
cropId 一律不变，避免打断历史链接和缓存。
"""
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[2])
PROTO = f"{ROOT}/backend/crop-protocols.json"
PROPS = f"{ROOT}/data/crop-base/properties.json"
TZ = timezone(timedelta(hours=8))

protocols = json.load(open(PROTO, encoding="utf-8"))
properties = json.load(open(PROPS, encoding="utf-8"))
by_display = {}
for c in properties.get("crops", []):
    disp = c.get("displayName")
    if disp:
        by_display.setdefault(disp, c)

changed = []
for crop in protocols.get("crops", []):
    old = crop.get("name", "")
    std = crop.get("standardName") or old
    prop = by_display.get(std)
    if prop and prop.get("displayName"):
        std = prop["displayName"]
    if not std:
        raise SystemExit("缺标准名: " + str(crop.get("cropId")))
    if old != std:
        aliases = crop.get("nameAliases") or []
        if old and old not in aliases:
            aliases.append(old)
        crop["nameAliases"] = aliases
        crop["nameNote"] = ("原名「" + old + "」含产地或茬口示例，已统一显示为标准作物名「"
                            + std + "」；原名保留在 nameAliases 与 alias.json，cropId 不变。")
        changed.append((crop.get("cropId"), old, std))
    crop["name"] = std
    crop["standardName"] = std

# 就地修改，保住后续新增的顶层字段（nameNormalization 等），别用白名单重建文档。
if changed:
    protocols["nameNormalizedAt"] = datetime.now(TZ).isoformat(timespec="seconds")
    protocols["nameNormalization"] = "name = standardName = properties.displayName；旧名保留在 nameAliases"
    json.dump(protocols, open(PROTO, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
else:
    print("无改名，保持文件不变（幂等）")
print("统一显示名", len(protocols["crops"]), "作物；改名", len(changed))
for cid, old, std in changed:
    print(" ", cid, old, "→", std)
