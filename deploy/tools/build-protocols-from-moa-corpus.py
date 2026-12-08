#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从已抓取的农业农村部语料抽取量化农事节点，注入基础规程。

规则：
  - 只用 data/raw/moa-docs.json 中已抓到的官方原文；
  - 每条节点必须带数字和农事动作；
  - desc 逐条带〔依据：来源标题〕，authority 带 url/level；
  - opType 严格白名单；
  - dayOffset 在原有 gap 中插入，保持严格递增；
  - 不新增事实、不改写原文数字。
"""
import json
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[2])
CORPUS = f"{ROOT}/data/raw/moa-docs.json"
PROTO = f"{ROOT}/backend/crop-protocols.json"
CANDIDATES = f"{ROOT}/data/raw/moa-protocol-candidates.json"
TZ = timezone(timedelta(hours=8))
NOW = datetime.now(TZ).isoformat(timespec="seconds")

TARGETS = [
    ("wheat_winter", "冬小麦", ["冬小麦", "小麦"]),
    ("corn_summer", "夏玉米", ["夏玉米", "玉米"]),
    ("rice", "水稻", ["水稻"]),
    ("soybean", "大豆", ["大豆"]),
    ("C007", "花生", ["花生"]),
    ("C006", "油菜", ["油菜", "冬油菜"]),
    ("potato", "马铃薯", ["马铃薯"]),
    ("C012", "红薯", ["甘薯", "红薯"]),
    ("C005", "棉花", ["棉花"]),
    ("C010", "高粱", ["高粱"]),
    ("C011", "谷子", ["谷子"]),
    ("C091", "荞麦", ["荞麦"]),
    ("C092", "燕麦", ["燕麦"]),
    ("C093", "大麦", ["大麦"]),
    ("C008", "芝麻", ["芝麻"]),
    ("C009", "向日葵", ["向日葵"]),
    ("C015", "甜菜", ["甜菜"]),
    ("C014", "甘蔗", ["甘蔗"]),
    ("C017", "茶", ["茶园", "茶树", "茶叶"]),
    ("C082", "枸杞", ["枸杞"]),
    ("C084", "黄芪", ["黄芪"]),
    ("C085", "人参", ["人参"]),
    ("C086", "当归", ["当归"]),
    ("C087", "三七", ["三七"]),
    ("C088", "板蓝根", ["板蓝根"]),
    ("C089", "薄荷", ["薄荷"]),
    ("C090", "薰衣草", ["薰衣草"]),
]

OPS = [
    ("fertilize", ["施肥", "基肥", "追肥", "有机肥", "尿素", "复合肥", "磷酸二铵", "钾肥", "磷肥", "硼肥", "锌肥", "微肥", "种肥", "肥效", "苗肥", "施氮"]),
    ("irrigation", ["浇水", "灌水", "灌溉", "水分", "墒情", "滴灌", "喷灌", "保墒", "排涝", "排水"]),
    ("harvest", ["收获", "采收", "收割", "刈割", "收获期", "成熟"]),
    ("pesticide", ["防治", "药剂", "病", "虫", "草害", "除草", "拌种", "防控", "杀菌剂", "杀虫剂"]),
    ("sowing", ["播种", "播期", "播量", "育苗", "插秧", "移栽", "育秧", "播种量"]),
    ("other", ["整地", "耕", "耙", "垄", "畦", "轮作", "倒茬", "品种", "良种", "选种", "密度", "密植", "基本苗", "株距", "行距", "穴距", "温度", "地温", "贮藏", "储运", "入窖", "晾晒", "烘干"]),
]
TITLES = {
    "sowing": "适期播种",
    "fertilize": "科学施肥",
    "irrigation": "水分管理",
    "pesticide": "病虫草害防治",
    "harvest": "适时收获",
    "other": "田间管理",
}
TITLE_HINTS = [
    ("轮作倒茬", ["轮作", "倒茬", "茬口", "前茬"]),
    ("整地起垄", ["整地", "耕翻", "深耕", "旋耕", "耙", "起垄", "做畦", "垄距"]),
    ("合理密植", ["密植", "密度", "基本苗", "株距", "行距", "穴距", "播量"]),
    ("种薯/种子处理", ["种薯处理", "种子处理", "拌种", "催芽", "晒种", "剥壳"]),
    ("基肥与追肥", ["施肥", "基肥", "追肥", "有机肥", "尿素", "复合肥", "磷酸二铵", "钾肥", "苗肥", "施氮"]),
    ("水分管理", ["浇水", "灌水", "灌溉", "水分", "墒情", "滴灌", "喷灌"]),
    ("病虫草害防治", ["防治", "药剂", "病", "虫", "草害", "除草"]),
    ("适时收获", ["收获", "采收", "收割", "刈割", "成熟"]),
    ("贮藏运输", ["贮藏", "储运", "入窖", "晾晒", "烘干"]),
    ("播种育苗", ["播种", "播期", "育苗", "插秧", "移栽", "育秧"]),
    ("选用品种", ["品种", "良种", "选种", "生育期"]),
]
BAD = ["解读：", "附件：", "扫一扫", "机关子站", "直属单位", "字体：", "当前位置", "打印本页", "发布时间", "信息来源", "相关新闻", "Copyright", "版权所有"]
NUM = re.compile(r"\d")
UNIT = re.compile(r"(亩|公斤|千克|厘米|米|℃|天|月|日|%|万株|万穴|株|行距|株距|穴距|小时|次|深度|地温|温度|含量|水分|播量|播期|施氮|苗肥)")


def clean_text(t):
    for marker in ["解读：", "相关新闻", "附件："]:
        i = t.find(marker)
        if i > 200:
            t = t[:i]
    return " ".join(t.split())


def sentences(text):
    parts = re.split(r"(?<=[。！？])", text)
    out = []
    for s in parts:
        s = s.strip()
        if not s or len(s) < 20 or len(s) > 320:
            continue
        if not NUM.search(s) or not UNIT.search(s):
            continue
        if any(b in s for b in BAD):
            continue
        if re.match(r"^[一二三四五六七八九十]+、", s) and len(s) < 90:
            continue
        if s.endswith(("原则。", "技术。", "防御。", "防治。")):
            continue
        if not any(k in s for _, ks in OPS for k in ks):
            continue
        out.append(s)
    return out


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


def pick_docs(docs, keywords):
    """只选标题明确命中的文档，避免通用病虫害文档里的番茄句子被误配给枸杞等作物。"""
    scored = []
    for d in docs:
        title = d.get("title", "")
        text = d.get("text", "")
        hit_title = sum(1 for k in keywords if k in title)
        if hit_title == 0:
            continue
        hit_text = sum(text.count(k) for k in keywords)
        scored.append((hit_title * 1000 + min(hit_text, 200), d))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [d for _, d in scored[:3]]


def extract_for(crop_id, crop_name, keywords, docs):
    picked = pick_docs(docs, keywords)
    seen = set()
    items = []
    for d in picked:
        text = clean_text(d.get("text", ""))
        for s in sentences(text):
            key = re.sub(r"\s+", "", s)[:80]
            if key in seen:
                continue
            seen.add(key)
            op, title = op_and_title(s)
            items.append({
                "opType": op,
                "title": title,
                "text": s,
                "phase": phase(op),
                "source": d.get("title", ""),
                "url": d.get("url", ""),
                "level": "national-official",
            })
    items.sort(key=lambda x: (x["phase"], x["title"], x["text"][:12]))
    # 每作物最多 8 条，尽量覆盖不同 opType
    chosen = []
    by_op = {}
    for x in items:
        by_op.setdefault(x["opType"], []).append(x)
    order = ["other", "sowing", "fertilize", "irrigation", "pesticide", "harvest"]
    for op in order:
        for x in by_op.get(op, [])[:2]:
            if len(chosen) < 8:
                chosen.append(x)
    for x in items:
        if len(chosen) >= 8:
            break
        if x not in chosen:
            chosen.append(x)
    return picked, chosen


def insert_offsets(existing, k):
    existing = sorted(int(x) for x in existing)
    slots = []
    for i, (a, b) in enumerate(zip(existing, existing[1:])):
        gap = b - a
        if gap >= 4:
            slots.append((gap, (a + b) // 2, i))
    slots.sort(reverse=True)
    chosen = [mid for _, mid, _ in slots[:k]]
    if len(chosen) < k:
        last = existing[-1] if existing else -1
        while len(chosen) < k:
            last += 10
            chosen.append(last)
    return sorted(existing + chosen)


def main():
    corpus = json.load(open(CORPUS, encoding="utf-8"))
    docs = [x for x in corpus["documents"] if x.get("httpStatus") == 200 and x.get("textChars", 0) > 100]
    d = json.load(open(PROTO, encoding="utf-8"))
    candidate_doc = {
        "version": "1.0",
        "generatedAt": NOW,
        "source": corpus["sourceUrl"],
        "license": corpus["license"],
        "note": "从 MOA 原文按数字+农事动作抽取；每条保留来源标题与 URL，未改写原文数字。",
        "crops": [],
    }
    total_added = 0
    for crop_id, crop_name, keywords in TARGETS:
        target = next((c for c in d["crops"]
                       if c.get("cropId") == crop_id or c.get("name") == crop_name), None)
        if target is None:
            print("缺少作物", crop_name, file=sys.stderr)
            continue
        picked, chosen = extract_for(crop_id, crop_name, keywords, docs)
        if not chosen:
            print("无候选", crop_name, file=sys.stderr)
            continue
        nodes = target.setdefault("nodes", [])
        offsets = insert_offsets([n.get("dayOffset", 0) for n in nodes], len(chosen))
        new_nodes = []
        for x, off in zip(chosen, [o for o in offsets if o not in {n.get("dayOffset") for n in nodes}]):
            desc = x["text"] + "〔依据：" + x["source"] + "〕"
            new_nodes.append({
                "dayOffset": int(off),
                "opType": x["opType"],
                "title": x["title"],
                "desc": desc,
                "authority": {"source": x["source"], "url": x["url"], "level": x["level"]},
            })
        nodes.extend(new_nodes)
        nodes.sort(key=lambda n: n.get("dayOffset", 0))
        total_added += len(new_nodes)
        candidate_doc["crops"].append({
            "cropId": crop_id, "name": crop_name,
            "sources": [{"title": p["title"], "url": p["url"]} for p in picked],
            "added": len(new_nodes),
            "nodes": new_nodes,
        })
        print("抽取", crop_name, "新增", len(new_nodes), "来源", len(picked), flush=True)
    json.dump(candidate_doc, open(CANDIDATES, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(d, open(PROTO, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("合计新增", total_added, "节点，写入", CANDIDATES)


if __name__ == "__main__":
    main()
