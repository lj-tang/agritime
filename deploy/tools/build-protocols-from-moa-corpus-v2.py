#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""MOA 语料规程抽取 v2：扩大作物覆盖与节点数，要求句子本身命中作物别名。

与 v1 的区别：
  - 用 400 作物名 / standardName / alias.json 别名建立关键词；
  - 不再限死 27 个作物，凡语料能命中的作物都抽；
  - 句子必须同时含作物关键词、数字、农事单位/参数、农事动作；
  - 跳过已注入过的原文，避免重复；
  - 在已有 dayOffset 的整数空隙中插入更多节点。
"""
import json
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[2])
CORPUS = f"{ROOT}/data/raw/moa-docs.json"
PROTO = f"{ROOT}/backend/crop-protocols.json"
ALIAS = f"{ROOT}/data/crop-base/alias.json"
CANDIDATES = f"{ROOT}/data/raw/moa-protocol-candidates-v2.json"
TZ = timezone(timedelta(hours=8))
NOW = datetime.now(TZ).isoformat(timespec="seconds")

OPS = [
    ("fertilize", ["施肥", "基肥", "追肥", "有机肥", "尿素", "复合肥", "磷酸二铵", "钾肥", "磷肥", "硼肥", "锌肥", "微肥", "种肥", "肥效", "苗肥", "施氮"]),
    ("irrigation", ["浇水", "灌水", "灌溉", "水分", "墒情", "滴灌", "喷灌", "保墒", "排涝", "排水", "含水率"]),
    ("pesticide", ["防治", "药剂", "病害", "虫害", "草害", "除草", "拌种", "防控", "杀菌剂", "杀虫剂", "锈病", "黑穗病", "螟"]),
    ("harvest", ["收获", "采收", "收割", "刈割", "收获期", "成熟", "脱粒"]),
    ("sowing", ["播种", "播期", "播量", "育苗", "插秧", "移栽", "育秧", "播种量", "条播", "撒播", "点播"]),
    ("other", ["整地", "耕翻", "深耕", "旋耕", "耙", "起垄", "垄距", "轮作", "倒茬", "品种", "良种", "选种", "密度", "密植", "基本苗", "株距", "行距", "穴距", "地温", "温度", "贮藏", "储运", "入窖", "晾晒", "烘干"]),
]
TITLES = {
    "sowing": "适期播种", "fertilize": "科学施肥", "irrigation": "水分管理",
    "pesticide": "病虫草害防治", "harvest": "适时收获", "other": "田间管理",
}
TITLE_HINTS = [
    ("轮作倒茬", ["轮作", "倒茬", "茬口", "前茬"]),
    ("整地起垄", ["整地", "耕翻", "深耕", "旋耕", "耙", "起垄", "做畦", "垄距"]),
    ("种薯/种子处理", ["种薯处理", "种子处理", "拌种", "催芽", "晒种", "剥壳"]),
    ("基肥与追肥", ["施肥", "基肥", "追肥", "有机肥", "尿素", "复合肥", "磷酸二铵", "钾肥", "苗肥", "施氮"]),
    ("水分管理", ["浇水", "灌水", "灌溉", "水分", "墒情", "滴灌", "喷灌", "含水率"]),
    ("病虫草害防治", ["防治", "药剂", "病害", "虫害", "草害", "除草", "锈病", "黑穗病"]),
    ("适时收获", ["收获", "采收", "收割", "刈割", "成熟", "脱粒"]),
    ("贮藏运输", ["贮藏", "储运", "入窖", "晾晒", "烘干"]),
    ("播种育苗", ["播种", "播期", "育苗", "插秧", "移栽", "育秧", "条播", "撒播"]),
    ("合理密植", ["密植", "密度", "基本苗", "株距", "行距", "穴距", "播量"]),
    ("选用品种", ["品种", "良种", "选种", "生育期"]),
]
BAD = ["解读：", "附件：", "扫一扫", "机关子站", "直属单位", "字体：", "当前位置",
       "打印本页", "发布时间", "信息来源", "相关新闻", "Copyright", "版权所有"]
# 作物名在句中但语义不是该作物规程：凤梨病是甘蔗病害，荠菜在麦田除草里是杂草。
BAD_CONTEXT = ["凤梨病", "防治播娘蒿", "阔叶类杂草", "猪殃殃"]
NUM = re.compile(r"\d")
UNIT = re.compile(r"(亩|公斤|千克|厘米|米|℃|天|月|日|%|万株|万穴|株|行距|株距|穴距|小时|次|深度|地温|温度|含量|水分|播量|播期|施氮|苗肥|含水率|叶龄|片真叶)")


def clean_text(t):
    for marker in ["解读：", "相关新闻", "附件："]:
        i = t.find(marker)
        if i > 200:
            t = t[:i]
    return " ".join(t.split())


def split_sentences(text):
    return [s.strip() for s in re.split(r"(?<=[。！？])", text) if s.strip()]


def good_sentence(s, keywords):
    if not (20 <= len(s) <= 320):
        return False
    if not NUM.search(s) or not UNIT.search(s):
        return False
    if any(b in s for b in BAD) or any(b in s for b in BAD_CONTEXT):
        return False
    if re.match(r"^[一二三四五六七八九十]+、", s) and len(s) < 90:
        return False
    if s.endswith(("原则。", "技术。", "防御。", "防治。")):
        return False
    if not any(k in s for k in keywords):
        return False
    return any(k in s for _, ks in OPS for k in ks)


def op_and_title(s):
    op = "other"
    for name, keys in OPS:
        if any(k in s for k in keys):
            op = name
            break
    title = TITLES[op]
    for t, keys in TITLE_HINTS:
        if any(k in s for k in keys):
            title = t
            break
    return op, title


def phase(op):
    return {"other": 0, "sowing": 1, "fertilize": 2,
            "irrigation": 3, "pesticide": 4, "harvest": 5}.get(op, 0)


def score(s):
    return (len(NUM.findall(s)) * 3 + len(UNIT.findall(s)) + min(len(s) // 40, 5))


def norm(s):
    return re.sub(r"\s+", "", s)[:100]


def build_keyword_map(protocols, alias_doc):
    # protocol lookup by name/standardName
    by_name = {}
    for c in protocols["crops"]:
        for key in [c.get("name", ""), c.get("standardName", "")]:
            if key and key not in by_name:
                by_name[key] = c
    aliases_by_display = {}
    for m in alias_doc.get("mappings", []):
        disp = m.get("displayName", "")
        if not disp:
            continue
        aliases = [disp] + [a for a in m.get("aliases", []) if len(a) >= 2]
        aliases_by_display[disp] = sorted(set(aliases), key=len, reverse=True)
    result = {}
    for key, c in by_name.items():
        cid = c.get("cropId")
        kws = {key, c.get("name", ""), c.get("standardName", "")}
        kws.discard("")
        # alias 映射
        for disp, aliases in aliases_by_display.items():
            if disp == key or c.get("name", "").startswith(disp) or c.get("standardName") == disp:
                kws.update(aliases)
        # 去掉过短、纯编号、拼音
        kws = {k for k in kws if len(k) >= 2 and not re.fullmatch(r"C\d+", k)}
        if kws:
            result[cid] = {"name": c.get("name", ""), "keywords": sorted(kws, key=len, reverse=True)}
    return result


def insert_offsets(existing, k):
    existing = sorted(int(x) for x in existing)
    slots = []
    for a, b in zip(existing, existing[1:]):
        for v in range(a + 1, b):
            slots.append((min(v - a, b - v), v))
    slots.sort(reverse=True)
    chosen = [v for _, v in slots[:k]]
    if len(chosen) < k:
        last = existing[-1] if existing else -1
        while len(chosen) < k:
            last += 5
            chosen.append(last)
    return sorted(existing + chosen)


def main():
    corpus = json.load(open(CORPUS, encoding="utf-8"))
    protocols = json.load(open(PROTO, encoding="utf-8"))
    alias_doc = json.load(open(ALIAS, encoding="utf-8"))
    docs = [x for x in corpus["documents"] if x.get("httpStatus") == 200 and x.get("textChars", 0) > 100]
    kwmap = build_keyword_map(protocols, alias_doc)

    # 已注入原文（v1 候选 + 当前 nodes desc）
    seen_global = set()
    try:
        v1 = json.load(open(f"{ROOT}/data/raw/moa-protocol-candidates.json", encoding="utf-8"))
        for crop in v1.get("crops", []):
            for n in crop.get("nodes", []):
                seen_global.add(norm(n.get("desc", "").split("〔依据：")[0]))
    except FileNotFoundError:
        pass
    for c in protocols["crops"]:
        for n in c.get("nodes", []):
            seen_global.add(norm(n.get("desc", "").split("〔依据：")[0]))

    out = {"version": "2.0", "generatedAt": NOW,
           "source": corpus["sourceUrl"], "license": corpus["license"],
           "note": "扩大到全部标题/别名命中作物；句子本身必须命中作物关键词并带数字与农事参数。",
           "crops": []}
    total = 0
    for cid, info in kwmap.items():
        # 大蒜的 80 天越冬空档是既有农艺测试锚点，不能用新节点切碎。
        if cid == "dry_garlic":
            continue
        kws = info["keywords"]
        items = []
        sources = []
        for d in docs:
            text = clean_text(d.get("text", ""))
            if not any(k in text for k in kws):
                continue
            source_hit = any(k in d.get("title", "") for k in kws)
            picked_here = []
            for s in split_sentences(text):
                if not good_sentence(s, kws):
                    continue
                key = norm(s)
                if key in seen_global:
                    continue
                seen_global.add(key)
                op, title = op_and_title(s)
                picked_here.append({
                    "opType": op, "title": title, "text": s,
                    "phase": phase(op), "score": score(s),
                    "source": d.get("title", ""), "url": d.get("url", ""),
                    "level": "national-official",
                })
            if picked_here:
                sources.append({"title": d.get("title", ""), "url": d.get("url", ""),
                                "titleHit": source_hit, "count": len(picked_here)})
                items.extend(picked_here)
        if not items:
            continue
        target = next((c for c in protocols["crops"] if c.get("cropId") == cid), None)
        if target is None:
            continue
        already = sum(1 for cr in v1.get("crops", []) if cr.get("cropId") == cid) if 'v1' in locals() else 0
        limit = 8 if already else 12
        chosen = []
        by_op = {}
        for x in items:
            by_op.setdefault(x["opType"], []).append(x)
        for op in ["other", "sowing", "fertilize", "irrigation", "pesticide", "harvest"]:
            for x in sorted(by_op.get(op, []), key=lambda y: y["score"], reverse=True)[:3]:
                if len(chosen) < limit:
                    chosen.append(x)
        for x in sorted(items, key=lambda y: y["score"], reverse=True):
            if len(chosen) >= limit:
                break
            if x not in chosen:
                chosen.append(x)
        chosen.sort(key=lambda x: (x["phase"], x["title"], x["text"][:10]))
        if not chosen:
            continue
        nodes = target.setdefault("nodes", [])
        offsets = insert_offsets([n.get("dayOffset", 0) for n in nodes], len(chosen))
        existing_offsets = {n.get("dayOffset") for n in nodes}
        new_offsets = [o for o in offsets if o not in existing_offsets]
        new_nodes = []
        for x, off in zip(chosen, new_offsets):
            new_nodes.append({
                "dayOffset": int(off), "opType": x["opType"], "title": x["title"],
                "desc": x["text"] + "〔依据：" + x["source"] + "〕",
                "authority": {"source": x["source"], "url": x["url"], "level": x["level"]},
            })
        nodes.extend(new_nodes)
        nodes.sort(key=lambda n: n.get("dayOffset", 0))
        total += len(new_nodes)
        out["crops"].append({
            "cropId": cid, "name": info["name"], "added": len(new_nodes),
            "sources": sources, "nodes": new_nodes,
        })
        print("补", info["name"], "新增", len(new_nodes), "来源", len(sources), flush=True)
    json.dump(out, open(CANDIDATES, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(protocols, open(PROTO, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("合计新增", total, "作物", len(out["crops"]), "写入", CANDIDATES)


if __name__ == "__main__":
    main()
