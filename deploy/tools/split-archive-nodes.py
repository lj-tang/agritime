#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把超出生育期的知识型节点从 nodes 移到 archive。

问题：为满足「每作物 12~15 个有出处节点」，之前给 110 个作物追加了
播期窗口/生育周期/适生区域/温度需求/种植制度/预计收获窗口等档案节点，
dayOffset 常固定在 270~420。时间线把它们当真实农事排到未来，
萝卜芽 totalDays=10 却出现 day=70 的「成熟期采收」。

处理：nodes 只保留 dayOffset <= totalDays 的真实农事；越界节点移到 archive，
保留原文与出处，供作物档案页展示，但不再进入时间线计算。
"""
import json
import sys
from pathlib import Path

ROOT = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[2])
PROTO = f"{ROOT}/backend/crop-protocols.json"
PROPS = f"{ROOT}/data/crop-base/properties.json"

prop_days = {c.get("displayName"): c.get("totalDays") for c in json.load(open(PROPS, encoding="utf-8")).get("crops", [])}
doc = json.load(open(PROTO, encoding="utf-8"))
moved = crops = 0
for crop in doc.get("crops", []):
    crops += 1
    name = crop.get("displayName") or crop.get("name") or crop.get("standardName")
    total = prop_days.get(name)
    if not isinstance(total, (int, float)) or total <= 0:
        continue
    keep, archive = [], []
    for node in crop.get("nodes", []):
        off = node.get("dayOffset", 0)
        try:
            off_num = float(off)
        except (TypeError, ValueError):
            off_num = 0
        if off_num > total:
            archive.append(node)
        else:
            keep.append(node)
    if archive:
        # 每个作物至少留一个 harvest 节点，否则时间线没有收获终点；
        # 用被移走的 harvest 档案文案，但日期改到 totalDays。
        if not any(n.get("opType") == "harvest" for n in keep):
            old = [n for n in archive if n.get("opType") == "harvest"]
            template = old[-1] if old else {
                "opType": "harvest",
                "title": "成熟期采收",
                "desc": "按作物档案生育期安排采收，具体以品种和当地农技建议为准",
                "source": "data/crop-base/properties.json（生育期）",
            }
            node = dict(template)
            node["dayOffset"] = total
            if keep and keep[-1].get("dayOffset") == total:
                keep[-1] = node  # 末节点已在同一天，直接替换为收获，不制造重复 dayOffset
            else:
                keep.append(node)
        crop["nodes"] = keep
        # 幂等：不重复追加已有 archive
        existing = crop.get("archive", [])
        known = {(n.get("title"), n.get("dayOffset")) for n in existing}
        for n in archive:
            if (n.get("title"), n.get("dayOffset")) not in known:
                existing.append(n)
        # 早期手工节点没有 authority，统一补作物级来源，保证档案条目可溯源。
        for node in existing:
            if not node.get("source") and not node.get("authority"):
                node["authority"] = {
                    "source": crop.get("source", "data/crop-base/properties.json（项目整理）"),
                    "url": "",
                    "level": "project-curated",
                }
        crop["archive"] = existing
        moved += len(archive)
json.dump(doc, open(PROTO, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("作物", crops, "移入 archive", moved)
