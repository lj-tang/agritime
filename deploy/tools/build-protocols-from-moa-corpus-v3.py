#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""MOA 语料抽取 v3：标题命中文档放开句子关键词，非标题文档仍严格匹配。

v2 要求每条句子本身命中作物关键词，导致标题明确讲该作物、但正文用“该作物/其/此”指代的句子被漏掉。
v3 规则：
  - 标题命中作物：正文句子只要带数字+农事单位/参数+农事动作即可；
  - 标题未命中：句子本身必须命中作物关键词；
  - 全局去重 v1/v2 原文；
  - dry_garlic 跳过，保留大蒜 80 天越冬空档测试锚点。
"""
import importlib.util
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[2])
TZ = timezone(timedelta(hours=8))
NOW = datetime.now(TZ).isoformat(timespec="seconds")

spec = importlib.util.spec_from_file_location(
    "moa_v2", f"{ROOT}/deploy/tools/build-protocols-from-moa-corpus-v2.py")
v2 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v2)

PROTO = f"{ROOT}/backend/crop-protocols.json"
CORPUS = f"{ROOT}/data/raw/moa-docs.json"
PROPS = f"{ROOT}/data/crop-base/properties.json"
OUT = f"{ROOT}/data/raw/moa-protocol-candidates-v3.json"


def good_base(s):
    import re
    if not (20 <= len(s) <= 320):
        return False
    if not v2.NUM.search(s) or not v2.UNIT.search(s):
        return False
    if any(b in s for b in v2.BAD) or any(b in s for b in v2.BAD_CONTEXT):
        return False
    if re.match(r"^[一二三四五六七八九十]+、", s) and len(s) < 90:
        return False
    if s.endswith(("原则。", "技术。", "防御。", "防治。")):
        return False
    return any(k in s for _, ks in v2.OPS for k in ks)


def load_seen():
    seen = set()
    for name in ["moa-protocol-candidates.json", "moa-protocol-candidates-v2.json"]:
        try:
            d = json.load(open(f"{ROOT}/data/raw/{name}", encoding="utf-8"))
            for crop in d.get("crops", []):
                for n in crop.get("nodes", []):
                    seen.add(v2.norm(n.get("desc", "").split("〔依据：")[0]))
        except FileNotFoundError:
            pass
    protocols = json.load(open(PROTO, encoding="utf-8"))
    for c in protocols["crops"]:
        for n in c.get("nodes", []):
            seen.add(v2.norm(n.get("desc", "").split("〔依据：")[0]))
    return seen, protocols


def main():
    corpus = json.load(open(CORPUS, encoding="utf-8"))
    seen, protocols = load_seen()
    alias_doc = json.load(open(f"{ROOT}/data/crop-base/alias.json", encoding="utf-8"))
    kwmap = v2.build_keyword_map(protocols, alias_doc)

    v2_ids = set()
    try:
        d2 = json.load(open(f"{ROOT}/data/raw/moa-protocol-candidates-v2.json", encoding="utf-8"))
        v2_ids = {c["cropId"] for c in d2.get("crops", [])}
    except FileNotFoundError:
        pass

    docs = [x for x in corpus["documents"] if x.get("httpStatus") == 200 and x.get("textChars", 0) > 100]
    out = {"version": "3.0", "generatedAt": NOW,
           "source": corpus["sourceUrl"], "license": corpus["license"],
           "note": "标题命中作物时放开句子关键词；非标题文档仍要求句子命中作物别名。",
           "crops": []}
    total = 0
    for cid, info in kwmap.items():
        if cid == "dry_garlic":
            continue
        kws = info["keywords"]
        items = []
        sources = []
        for d in docs:
            title = d.get("title", "")
            title_hit = any(k in title for k in kws)
            text = v2.clean_text(d.get("text", ""))
            if not title_hit and not any(k in text for k in kws):
                continue
            picked = []
            for s in v2.split_sentences(text):
                ok = good_base(s) if title_hit else v2.good_sentence(s, kws)
                if not ok:
                    continue
                key = v2.norm(s)
                if key in seen:
                    continue
                seen.add(key)
                op, title2 = v2.op_and_title(s)
                picked.append({
                    "opType": op, "title": title2, "text": s,
                    "phase": v2.phase(op), "score": v2.score(s),
                    "source": d.get("title", ""), "url": d.get("url", ""),
                    "level": "national-official",
                })
            if picked:
                sources.append({"title": d.get("title", ""), "url": d.get("url", ""),
                                "titleHit": title_hit, "count": len(picked)})
                items.extend(picked)
        if not items:
            continue
        limit = 6 if cid in v2_ids else 12
        chosen = []
        by_op = {}
        for x in items:
            by_op.setdefault(x["opType"], []).append(x)
        for op in ["other", "sowing", "fertilize", "irrigation", "pesticide", "harvest"]:
            for x in sorted(by_op.get(op, []), key=lambda y: y["score"], reverse=True)[:2]:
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
        target = next((c for c in protocols["crops"] if c.get("cropId") == cid), None)
        if target is None:
            continue
        nodes = target.setdefault("nodes", [])
        offsets = v2.insert_offsets([n.get("dayOffset", 0) for n in nodes], len(chosen))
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
    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(protocols, open(PROTO, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("合计新增", total, "作物", len(out["crops"]), "写入", OUT)


if __name__ == "__main__":
    main()
