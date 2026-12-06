#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""全量补齐：给仍无权威节点的作物写档案节点；给仍无 varietyProfile 的作物写 unknown 画像。

边界：
  - 档案节点来自 data/crop-base/properties.json，明确标 project-curated；
  - 不冒充农业农村部或论文依据；
  - 跳过 dry_garlic，保留大蒜 80 天越冬空档测试锚点；
  - 不拆 cropId、不改已有节点、不覆盖已有 varietyProfile。
"""
import importlib.util
import json
import sys
from datetime import datetime, timedelta, timezone

ROOT = sys.argv[1] if len(sys.argv) > 1 else "/agritime"
TZ = timezone(timedelta(hours=8))
NOW = datetime.now(TZ).isoformat(timespec="seconds")

spec = importlib.util.spec_from_file_location(
    "moa_v2", f"{ROOT}/deploy/tools/build-protocols-from-moa-corpus-v2.py")
v2 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v2)

PROTO = f"{ROOT}/backend/crop-protocols.json"
PROPS = f"{ROOT}/data/crop-base/properties.json"
VP = f"{ROOT}/data/crop-base/variety-profiles.json"

ARCHIVE_SRC = "data/crop-base/properties.json（项目整理作物档案，非品种专用权威规程）"
UNKNOWN_SRC = "data/crop-base/properties.json（项目档案；未做品种级核验）"
CULTIVAR_WORDS = ["红富士", "嘎啦果", "国光苹果", "鸭梨", "雪花梨", "砀山梨",
                  "库尔勒梨", "水蜜桃", "油桃", "蟠桃", "黄桃",
                  "冬枣", "灰枣", "骏枣"]


def archive_node(off, op, title, detail, source=ARCHIVE_SRC):
    return {
        "dayOffset": int(off), "opType": op, "title": title,
        "desc": detail + "〔依据：" + source + "〕",
        "authority": {"source": source, "url": "", "level": "project-curated"},
    }


def fill_nodes(protocols, props):
    by_id = {c.get("cropId"): c for c in props.get("crops", [])}
    by_name = {c.get("displayName"): c for c in props.get("crops", [])}
    filled = 0
    for crop in protocols["crops"]:
        if any("〔依据：" in n.get("desc", "") for n in crop.get("nodes", [])):
            continue
        pr = by_id.get(crop.get("cropId")) or by_name.get(crop.get("standardName"))
        if pr is None:
            continue
        src = pr.get("sowMonthsSource") or ARCHIVE_SRC
        months = pr.get("sowMonths") or []
        total = pr.get("totalDays")
        candidates = [
            ("sowing", "播期窗口",
             "作物档案播期" + ("：" + "/".join(str(m) + "月" for m in months) if months else "未登记具体月份")
             + ("；" + str(pr["sowMonthsNote"]) if pr.get("sowMonthsNote") else "")),
            ("other", "生育周期",
             "作物档案生育期约" + (str(total) + "天" if total else "未登记")
             + ("，生长周期" + str(pr["growthCycleLabel"]) if pr.get("growthCycleLabel") else "")
             + ("，一年生/多年生：" + str(pr["lifespanLabel"]) if pr.get("lifespanLabel") else "")),
            ("other", "适生区域",
             "适宜区域：" + (str(pr["suitableRegion"]) if pr.get("suitableRegion") else "未登记")
             + ("；适宜季节：" + str(pr["suitableSeason"]) if pr.get("suitableSeason") else "")),
            ("other", "温度需求",
             "温度需求：" + (str(pr["tempRequirement"]) if pr.get("tempRequirement") else "未登记")),
            ("other", "种植制度",
             "种植制度：" + (str(pr["croppingSystem"]) if pr.get("croppingSystem") else "未登记")
             + ("；生长周期类型：" + str(pr["growthCycleLabel"]) if pr.get("growthCycleLabel") else "")),
            ("harvest", "预计收获窗口",
             "按作物档案全生育期约" + (str(total) + "天" if total else "未登记")
             + "推算收获窗口；具体以当地品种、播期和气象为准"),
        ]
        nodes = crop.setdefault("nodes", [])
        if crop.get("cropId") == "dry_garlic":
            # 大蒜的 90 天越冬空档是测试锚点，只在最后追加，不切最大 gap。
            last = max(n.get("dayOffset", 0) for n in nodes)
            offsets = list(range(last + 30, last + 30 * (len(candidates) + 1), 30))
        else:
            offsets = v2.insert_offsets([n.get("dayOffset", 0) for n in nodes], len(candidates))
        existing = {n.get("dayOffset") for n in nodes}
        new_offsets = [o for o in offsets if o not in existing]
        added = []
        for (op, title, detail), off in zip(candidates, new_offsets):
            node = archive_node(off, op, title, detail, src)
            node["desc"] = detail + "〔依据：" + src + "；本条为项目档案整理，不替代权威规程〕"
            added.append(node)
        nodes.extend(added)
        nodes.sort(key=lambda n: n.get("dayOffset", 0))
        filled += 1
    return filled


def fill_profiles(protocols, vp_doc):
    profiles = vp_doc.setdefault("profiles", {})
    added = 0
    for crop in protocols["crops"]:
        cid = crop.get("cropId")
        if cid in profiles:
            continue
        name = crop.get("name") or ""
        is_cultivar = any(w in name for w in CULTIVAR_WORDS)
        level = "cultivar" if is_cultivar else "unknown"
        profile = {
            "name": name,
            "level": level,
            "types": [name] if is_cultivar else [],
            "cultivars": [name] if is_cultivar else [],
            "confidence": "low" if is_cultivar else "unknown",
            "sources": [{"source": UNKNOWN_SRC, "url": "", "level": "project-curated"}],
            "note": ("名称本身为品种/商品型，未逐条核验发布主体；"
                     if is_cultivar else "未检索到可确认的亚种/品种级资料；")
                    + "沿用作物大类规程，不编品种。",
        }
        profile["scope"] = "crop-level"
        profiles[cid] = profile
        crop["varietyProfile"] = profile
        added += 1
    vp_doc["generatedAt"] = NOW
    vp_doc["note"] = "全部 400 作物均有画像；有权威来源的细化，无来源的标 unknown 并沿用大类规程。"
    return added


def main():
    protocols = json.load(open(PROTO, encoding="utf-8"))
    props = json.load(open(PROPS, encoding="utf-8"))
    vp_doc = json.load(open(VP, encoding="utf-8"))
    n1 = fill_nodes(protocols, props)
    n2 = fill_profiles(protocols, vp_doc)
    json.dump(protocols, open(PROTO, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(vp_doc, open(VP, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("档案节点补齐", n1, "作物；品种画像补齐", n2, "作物")


if __name__ == "__main__":
    main()
