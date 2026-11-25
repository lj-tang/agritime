#!/usr/bin/env python3
"""S04 · 三县土壤切片（真实栅格，不编造数据）。

数据源：OpenLandMap predicted250m 全球土壤属性 COG（Wasabi S3 公开读）。
SoilGrids v2 REST 在 2026-11-25 实测 503/超时，按 S02 回退到 OpenLandMap 图层。

比例因子（按各图层 Zenodo / OpenLandMap 文档）：
  pH      ×10  → value / 10
  SOC     ×5 g/kg → value × 5
  砂/黏    raw 即百分数（实测 29/22，合计约 100%），g/kg = raw × 10
  容重    value × 10 = kg/m³（实测 122 → 1220 kg/m³），g/cm³ = value / 100
县中心取自 data/geo/places-cn.json；±0.1° 网格是演示切片，不是行政边界裁剪。
"""
import json
import math
import os
import sys
from datetime import datetime

os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
os.environ.setdefault("CPL_VSIL_CURL_ALLOWED_EXTENSIONS", ".tif")
os.environ.setdefault("VSI_CACHE", "TRUE")

import rasterio

ROOT = sys.argv[1] if len(sys.argv) > 1 else "/agritime"
BASE = "https://s3.eu-central-1.wasabisys.com/openlandmap/predicted250m/"
LAYERS = {
    "ph": "sol_ph.h2o_usda.4c1a2a_m_250m_b0..0cm_1950..2017_v0.2.tif",
    "soc": "sol_organic.carbon_usda.6a1c_m_250m_b0..0cm_1950..2017_v0.2.tif",
    "clay": "sol_clay.wfraction_usda.3a1a1a_m_250m_b0..0cm_1950..2017_v0.2.tif",
    "sand": "sol_sand.wfraction_usda.3a1a1a_m_250m_b0..0cm_1950..2017_v0.2.tif",
    "bdod": "sol_bulkdens.fineearth_usda.4a1h_m_250m_b0..0cm_1950..2017_v0.2.tif",
    "textureClass": "sol_texture.class_usda.tt_m_250m_b0..0cm_1950..2017_v0.2.tif",
}
COUNTY_NAMES = ["荆州区", "华容县", "赤壁市"]
STEP = 0.05


def texture_name(sand_pct, clay_pct):
    """USDA 质地三角的简化判定，仅作演示；真实类别见 textureClassCode。"""
    silt_pct = 100 - sand_pct - clay_pct
    if clay_pct >= 40:
        return "黏土" if silt_pct < 40 else "粉砂质黏土"
    if clay_pct >= 27:
        if sand_pct >= 45:
            return "砂质黏壤土"
        return "粉砂质黏壤土" if silt_pct >= 50 else "黏壤土"
    if silt_pct >= 80 and clay_pct < 12:
        return "粉砂土"
    if silt_pct >= 50:
        return "粉砂壤土"
    if sand_pct >= 70 and clay_pct < 15:
        return "砂土" if sand_pct >= 85 else "砂质壤土"
    if sand_pct >= 52:
        return "砂质壤土"
    return "壤土"


def sample_layer(filename, points):
    with rasterio.open(BASE + filename) as ds:
        vals = [v[0] for v in ds.sample(points, 1)]
        nodata = ds.nodata
    out = []
    for v in vals:
        try:
            f = float(v)
        except (TypeError, ValueError):
            out.append(None)
            continue
        if not math.isfinite(f) or (nodata is not None and abs(f - float(nodata)) < 1e-6):
            out.append(None)
        else:
            out.append(f)
    return out


def main():
    places = json.load(open(f"{ROOT}/data/geo/places-cn.json", encoding="utf-8"))
    counties = []
    for name in COUNTY_NAMES:
        hit = next((c for c in places["counties"] if c[0] == name), None)
        if not hit:
            print("找不到县", name, file=sys.stderr)
            continue
        counties.append({"name": name, "lat": hit[2], "lon": hit[3]})

    points, meta = [], []
    for c in counties:
        for di in range(-2, 3):
            for dj in range(-2, 3):
                lat = round(c["lat"] + di * STEP, 4)
                lon = round(c["lon"] + dj * STEP, 4)
                points.append((lon, lat))
                meta.append({"lat": lat, "lon": lon, "county": c["name"]})

    print("采样点", len(points), "，正在读取 6 层 COG…", flush=True)
    raw = {}
    for key, filename in LAYERS.items():
        raw[key] = sample_layer(filename, points)
        print("  ", key, "有效", sum(v is not None for v in raw[key]), flush=True)

    cells = []
    for i, m in enumerate(meta):
        ph, soc = raw["ph"][i], raw["soc"][i]
        clay, sand = raw["clay"][i], raw["sand"][i]
        bdod = raw["bdod"][i]
        if ph is None or soc is None or clay is None or sand is None:
            continue
        ph_v = round(ph / 10, 2)
        soc_v = round(soc * 5, 1)
        sand_v = round(sand * 10)
        clay_v = round(clay * 10)
        silt_v = max(0, 1000 - sand_v - clay_v)
        cells.append({
            "lat": m["lat"], "lon": m["lon"], "county": m["county"],
            "depth": "0-5cm", "ph": ph_v, "socGKg": soc_v,
            "texture": texture_name(sand_v / 10, clay_v / 10),  # USDA 三角用百分数
            "sandGKg": sand_v, "siltGKg": silt_v, "clayGKg": clay_v,
            "bulkDensity": None if bdod is None else round(bdod / 100, 2),
            "textureClassCode": raw["textureClass"][i],
            "confidence": "high",
            "observedAt": "1950-2017",
            "resolution": "250m",
            "source": "OpenLandMap predicted250m（Wasabi S3 COG）",
            "method": "预测性土壤制图；pH/10、SOC×5 g/kg、砂黏 raw 为百分数再×10 g/kg、容重/100 g/cm³",
            "citation": "Hengl T. et al. (2017) SoilGrids250m, PLoS ONE 12(2):e0169748；"
                        "OpenLandMap v0.2 layers: Zenodo 2525664 / 2525553 / 2525665 / 2525817",
        })

    doc = {
        "version": "1.0",
        "generatedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
        "source": "OpenLandMap long-term soil properties, predicted250m",
        "sourceUrl": BASE,
        "license": "OpenLandMap 图层按各自 Zenodo DOI 条款引用；不可冒充实测",
        "resolution": "250m",
        "depth": "0-5cm",
        "coverage": "三个演示县中心 ±0.1° 的 0.05° 格点；不是行政边界裁剪，县外显示未覆盖",
        "fallbackReason": "SoilGrids v2 REST 2026-11-25 实测 503/超时（S02 DS05），按回退改用 OpenLandMap",
        "counties": counties,
        "cells": cells,
    }
    out = f"{ROOT}/data/soil/soil-slices.json"
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print("写入", out, "格点", len(cells))
    for c in cells[:3]:
        print(" ", c["county"], c["lat"], c["lon"], "pH", c["ph"], "SOC", c["socGKg"],
              c["texture"], "容重", c["bulkDensity"])


if __name__ == "__main__":
    main()
