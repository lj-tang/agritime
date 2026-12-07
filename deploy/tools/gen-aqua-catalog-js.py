#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从 species.json 生成前端唯一离线水产目录，替换 home.js/industry.js 里重复的手写表。"""
import json
import sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else "/agritime"
SRC = f"{ROOT}/data/industries/aquaculture/species.json"
OUT = f"{ROOT}/frontend/assets/js/aqua-catalog.js"

doc = json.load(open(SRC, encoding="utf-8"))
rows = []
stages = {}
for s in doc.get("species", []):
    rows.append([s.get("id"), s.get("name"), s.get("category")])
    ss = s.get("stages") or []
    total = max([int(x.get("dayOffset", 0)) for x in ss] + [1])
    stages[s.get("id")] = [
        total,
        s.get("waterTempMin", 0),
        s.get("waterTempMax", 40),
        [[x.get("title", ""), round(int(x.get("dayOffset", 0)) / total, 4),
          x.get("detail", ""), x.get("source", "")] for x in ss],
    ]

header = """/**
 * 由 deploy/tools/gen-aqua-catalog-js.py 从 data/industries/aquaculture/species.json 生成。
 * 不要在浏览器里手改；home.js / industry.js 的离线兜底都读这里的唯一数据源。
 */
(function (root) {
  'use strict';
"""
body = ("  root.AQUA_SPECIES_CATALOG = " + json.dumps(rows, ensure_ascii=False, separators=(",", ":")) + ";\n"
        + "  root.AQUA_SPECIES_STAGES = " + json.dumps(stages, ensure_ascii=False, separators=(",", ":")) + ";\n")
footer = "})(typeof window !== 'undefined' ? window : this);\n"
open(OUT, "w", encoding="utf-8").write(header + body + footer)
print("生成", OUT, "品种", len(rows))
