#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""给 400 作物补齐适宜性档案，消除 24 个作物按子串借别人档案的问题。

已有 20 个专项档案原样保留；其他作物按 properties.json 生成保守默认档案，
明确标注“项目档案默认参数，非专项试验”。每条 crop 与 displayName 精确一致，
match 只放标准名，避免「黄豆芽→大豆」「葡萄柚→柑橘」这类误借。
"""
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[2])
PROPS = f"{ROOT}/data/crop-base/properties.json"
SUIT = f"{ROOT}/data/crop-base/suitability-profiles.json"
TZ = timezone(timedelta(hours=8))

# 旧专项档案里「甘薯」是别名；400 作物标准名是「红薯」，统一过去避免多出一份。
CANONICAL = {"甘薯": "红薯"}
AQUATIC_HINTS = ["稻", "藕", "茭", "菱", "芡", "莲", "水芋", "荸荠"]
DROUGHT_HINTS = ["耐旱", "抗旱", "耐瘠", "旱作"]
SALT_HINTS = ["耐盐", "盐碱", "耐碱"]
ACID_HINTS = ["喜酸", "酸性", "酸化"]


def default_profile(name, props):
    traits = " ".join(str(props.get(k, "")) for k in ("tempRequirement", "croppingSystem", "suitableRegion"))
    aquatic = any(h in name for h in AQUATIC_HINTS)
    drought = any(h in traits for h in DROUGHT_HINTS) and not aquatic
    salt = any(h in traits for h in SALT_HINTS)
    acid = any(h in traits for h in ACID_HINTS)
    if acid:
        ph = [5.0, 6.5]
    elif salt:
        ph = [6.5, 8.0]
    elif drought:
        ph = [6.0, 8.0]
    else:
        ph = [6.0, 7.5]
    slope = 3 if aquatic else (25 if drought else 15)
    flood = 30 if aquatic else (1 if drought else 2)
    salinity = 3 if aquatic else (6 if salt else 2)
    textures = ["黏壤", "壤", "黏土", "壤黏"] if aquatic else ["壤", "砂壤", "黏壤"]
    note = "按作物档案默认参数整理，非专项试验；具体以品种、土壤检测与当地农技建议为准。"
    if drought:
        note += "该作物档案标注耐旱/耐瘠，坡地与旱作条件可适当放宽。"
    if salt:
        note += "该作物档案标注耐盐碱，仍需结合出苗情况确认。"
    return {
        "crop": name,
        "match": [name],
        "exclude": [],
        "ph": ph,
        "slopeMaxDeg": slope,
        "floodDays": flood,
        "aquatic": aquatic,
        "textures": textures,
        "salinityMaxDsM": salinity,
        "droughtTolerant": drought,
        "note": note,
        "profileSource": "data/crop-base/properties.json（项目整理默认档案，非专项试验）",
        "confidence": "project-default",
    }


def main():
    props = json.load(open(PROPS, encoding="utf-8"))
    suit = json.load(open(SUIT, encoding="utf-8"))
    profiles = suit.setdefault("profiles", [])
    changed = 0
    for p in profiles:
        old = p.get("crop")
        if old in CANONICAL:
            canonical = CANONICAL[old]
            p["crop"] = canonical
            match = p.setdefault("match", [])
            if old not in match:
                match.append(old)
            if canonical not in match:
                match.insert(0, canonical)
            changed += 1
    existing = {p.get("crop") for p in profiles}
    added = 0
    for c in props.get("crops", []):
        name = c.get("displayName")
        if not name or name in existing:
            continue
        profiles.append(default_profile(name, c))
        existing.add(name)
        added += 1
    if added or changed:
        suit["generatedAt"] = datetime.now(TZ).isoformat(timespec="seconds")
    suit["comment"] = "400 作物精确档案；20 个专项档案 + 380 个项目默认档案，不再按子串借档。"
    suit["source"] = "专项农艺资料 + data/crop-base/properties.json（项目整理默认档案）"
    json.dump(suit, open(SUIT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("新增适宜性档案", added, "总计", len(profiles))


if __name__ == "__main__":
    main()
