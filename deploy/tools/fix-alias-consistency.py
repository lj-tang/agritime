#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""修 alias.json 与作物规程 nameNote 不一致、以及「胡麻」双归属的问题。"""
import json
import sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else "/agritime"
PATH = f"{ROOT}/data/crop-base/alias.json"

# crop-protocols.json 的 nameNote 声称这些原名已保留在 alias.json，但确实缺失。
MISSING = {
    "玉米": ["夏玉米"],
    "番茄": ["番茄（露地）"],
    "黄瓜": ["黄瓜（露地）"],
    "辣椒": ["辣椒（露地）"],
    "茄子": ["茄子（露地）"],
    "大白菜": ["大白菜（秋播）"],
    "马铃薯": ["马铃薯（春播）"],
    "萝卜": ["萝卜（露地）"],
    "西瓜": ["西瓜（露地）"],
}
# 胡麻在北方通常指亚麻；芝麻条目里的「胡麻」会与亚麻冲突，删掉。
AMBIGUOUS = {"芝麻": ["胡麻"]}

doc = json.load(open(PATH, encoding="utf-8"))
mappings = doc.get("mappings", [])
by_name = {m.get("displayName"): m for m in mappings}
added = removed = 0
for name, aliases in MISSING.items():
    m = by_name.get(name)
    if not m:
        print("跳过（作物不存在）", name)
        continue
    alias_list = m.setdefault("aliases", [])
    for a in aliases:
        if a not in alias_list:
            alias_list.append(a)
            added += 1
for name, aliases in AMBIGUOUS.items():
    m = by_name.get(name)
    if not m:
        continue
    alias_list = m.get("aliases", [])
    for a in aliases:
        if a in alias_list:
            alias_list.remove(a)
            removed += 1
    pinyin = m.get("pinyin", [])
    for p in ["huma"]:
        if p in pinyin:
            pinyin.remove(p)
json.dump(doc, open(PATH, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("补别名", added, "删冲突别名", removed)
