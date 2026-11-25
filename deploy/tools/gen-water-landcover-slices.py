#!/usr/bin/env python3
"""S05 · 水体与土地覆盖切片。

数据源（Planetary Computer STAC，匿名 SAS）：
  JRC GSW v1.3 2020：occurrence / seasonality（30m，1984–2020）
  ESA WorldCover 2021 v200：map（10m，土地覆盖类别）
 HydroRIVERS / HydroLAKES / Overpass 未切片：riverOrder / nearestLakeKm 明确写 null + 回退说明，
 不用假距离充数；Overpass 超时不影响本地切片。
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
import requests

ROOT = sys.argv[1] if len(sys.argv) > 1 else "/agritime"
STAC = "https://planetarycomputer.microsoft.com/api/stac/v1"
SAS = "https://planetarycomputer.microsoft.com/api/sas/v1/token"

LC = {
    10: ("tree-cover", "林地", "high"),
    20: ("shrubland", "灌木", "high"),
    30: ("grassland", "草地", "high"),
    40: ("cropland", "耕地", "high"),
    50: ("built-up", "建设用地", "high"),
    60: ("bare", "裸地", "medium"),
    70: ("snow-ice", "冰雪", "high"),
    80: ("water", "水体", "high"),
    90: ("herbaceous-wetland", "草本湿地", "medium"),
    95: ("mangroves", "红树林", "high"),
    100: ("moss-lichen", "苔藓地衣", "medium"),
}


def token(coll):
    r = requests.get(f"{SAS}/{coll}", timeout=30)
    r.raise_for_status()
    return r.json()["token"]


def items(coll, bbox):
    r = requests.post(f"{STAC}/search", json={
        "collections": [coll], "bbox": bbox, "limit": 20,
    }, timeout=40)
    r.raise_for_status()
    return r.json().get("features", [])


def signed(href, tok):
    return href + ("&" if "?" in href else "?") + tok


def inside(bbox, lon, lat):
    return bbox[0] <= lon <= bbox[2] and bbox[1] <= lat <= bbox[3]


def sample_points(features, asset_key, tok, points):
    """按分幅分组采样，返回与 points 等长的值列表。"""
    out = [None] * len(points)
    for feat in features:
        bbox = feat.get("bbox")
        asset = feat.get("assets", {}).get(asset_key)
        if not asset or not bbox:
            continue
        idx = [i for i, (lon, lat) in enumerate(points) if inside(bbox, lon, lat)]
        if not idx:
            continue
        print(f"  采样 {asset_key}: {feat['id']} ({len(idx)} 点)", flush=True)
        with rasterio.open(signed(asset["href"], tok)) as ds:
            sub = [(points[i][0], points[i][1]) for i in idx]
            for i, v in zip(idx, ds.sample(sub, 1)):
                val = v[0]
                try:
                    f = float(val)
                    if math.isfinite(f) and (ds.nodata is None or abs(f - float(ds.nodata)) > 1e-6):
                        out[i] = f
                except (TypeError, ValueError):
                    pass
    return out


def main():
    soil = json.load(open(f"{ROOT}/data/soil/soil-slices.json", encoding="utf-8"))
    base_cells = soil["cells"][:]
    # 两个验收示例点：演示县周边的常年水体与江段，用来现场验证 permanent 判定
    base_cells.extend([
        {"lat": 28.90, "lon": 112.85, "county": "洞庭湖（验收示例）"},
        {"lat": 29.45, "lon": 113.10, "county": "洞庭湖东岸（验收示例）"},
    ])
    points = [(c["lon"], c["lat"]) for c in base_cells]
    bbox = [min(p[0] for p in points) - 0.02, min(p[1] for p in points) - 0.02,
            max(p[0] for p in points) + 0.02, max(p[1] for p in points) + 0.02]

    print("STAC 查询", bbox, flush=True)
    gsw = items("jrc-gsw", bbox)
    wc = items("esa-worldcover", bbox)
    gsw = [f for f in gsw if f["id"].endswith("_2020")]
    wc = [f for f in wc if "2021_v200" in f["id"]]
    tok_gsw, tok_wc = token("jrc-gsw"), token("esa-worldcover")

    print("读取 JRC GSW occurrence / seasonality", flush=True)
    occ = sample_points(gsw, "occurrence", tok_gsw, points)
    seas = sample_points(gsw, "seasonality", tok_gsw, points)
    print("读取 ESA WorldCover 2021", flush=True)
    lc_raw = sample_points(wc, "map", tok_wc, points)

    # 城乡层级：以该点周围 ±0.004°（约 450m）的 3×3 建设用地比例推断，规则写进 evidence
    built_points = []
    for lon, lat in points:
        for dlat in (-0.004, 0, 0.004):
            for dlon in (-0.004, 0, 0.004):
                built_points.append((lon + dlon, lat + dlat))
    built_raw = sample_points(wc, "map", tok_wc, built_points)

    cells = []
    water_positions = []
    for i, c in enumerate(base_cells):
        if occ[i] is None or lc_raw[i] is None:
            continue
        o = occ[i] / 100.0 if occ[i] > 1.5 else occ[i]
        s = None if seas[i] is None else (seas[i] / 100.0 if seas[i] > 1.5 else seas[i])
        if o >= 0.8:
            wtype, wconf = "permanent", "high"
        elif o >= 0.2:
            wtype, wconf = "seasonal", "medium"
        elif o >= 0.05:
            wtype, wconf = "intermittent", "low"
        else:
            wtype, wconf = "none", "high"
        code = int(lc_raw[i])
        cls, label, lcconf = LC.get(code, ("unknown", "未知类别", "none"))
        if wtype in ("permanent", "seasonal", "intermittent"):
            water_positions.append((c["lat"], c["lon"]))

        b = built_raw[i * 9:(i + 1) * 9]
        built = sum(1 for v in b if v is not None and int(v) == 50)
        if built >= 5:
            urban = {"level": "core", "label": "建设用地核心", "builtRatio": round(built / 9, 2)}
        elif built >= 2:
            urban = {"level": "edge", "label": "城郊", "builtRatio": round(built / 9, 2)}
        else:
            urban = {"level": "rural", "label": "乡村", "builtRatio": round(built / 9, 2)}

        cells.append({
            "lat": c["lat"], "lon": c["lon"], "county": c["county"],
            "water": {
                "type": wtype,
                "occurrence": round(o, 3),
                "seasonality": None if s is None else round(s, 3),
                "nearestRiverKm": None,
                "riverOrder": None,
                "nearestLakeKm": None,
                "source": "JRC Global Surface Water v1.3 2020（Planetary Computer）",
                "method": "occurrence ≥0.8 判常年水，0.2–0.8 判季节性，0.05–0.2 判间歇；"
                          "河湖等级/最近河湖距需 HydroRIVERS/HydroLAKES 切片，当前留空不猜",
                "confidence": wconf,
                "observedAt": "1984-2020",
            },
            "landCover": {
                "class": cls, "label": label, "code": code,
                "source": "ESA WorldCover 2021 v200（Planetary Computer）",
                "method": "按 10m 类别栅格直接取值，未做重采样推断",
                "confidence": lcconf,
                "observedAt": "2021",
            },
            "urban": {
                **urban,
                "source": "ESA WorldCover 2021 v200",
                "method": "点周 ±0.004° 的 3×3 类别中建设用地占比：≥5/9 core，2–4/9 edge，其余 rural",
                "confidence": "medium",
            },
            "nearestWaterKm": None,
            "resolution": "30m（水体）/10m（土地覆盖）",
            "citation": "JRC GSW v1.3 (Pekel et al. 2016); ESA WorldCover 2021 v200 (Zanaga et al. 2021)",
        })

    # 基于同批格点算最近水体距离（粗粒度，明确写方法是 0.05° 格点）
    for cell in cells:
        if water_positions:
            la, lo = cell["lat"], cell["lon"]
            d = min(111.32 * math.hypot(la - wa, (lo - wo) * math.cos(math.radians(la)))
                    for wa, wo in water_positions)
            cell["nearestWaterKm"] = round(d, 2)

    doc = {
        "version": "1.0",
        "generatedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
        "source": "JRC GSW v1.3 2020 + ESA WorldCover 2021 v200（Planetary Computer STAC）",
        "sourceUrl": "https://planetarycomputer.microsoft.com/dataset/jrc-gsw",
        "license": "开放数据，需引用；SAS 签名仅用于读取，不落盘到数据文件",
        "resolution": "30m / 10m",
        "coverage": "与 S04 相同的三个演示县格点；县外显示未覆盖",
        "notes": [
            "常年水/季节性水按 JRC occurrence 阈值判定，属于规则判读，不是现场水文观测",
            "nearestRiverKm / riverOrder / nearestLakeKm 保留 null：DS06/DS07 未切片，不用估算值冒充",
            "Overpass 当前 406 且不可作底图，本切片不依赖它；超时不影响本地判定",
        ],
        "cells": cells,
    }
    out = f"{ROOT}/data/water/water-landcover-slices.json"
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print("写入", out, "格点", len(cells))
    for c in cells[:3]:
        print(" ", c["county"], c["lat"], c["lon"], c["water"]["type"],
              c["landCover"]["class"], c["urban"]["level"])


if __name__ == "__main__":
    main()
