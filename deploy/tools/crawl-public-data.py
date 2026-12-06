#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""公开农业/渔业数据采集器（低频、白名单、可重复运行）。

只取公开且许可可核验的来源：
  - 农业农村部政府信息公开技术意见（709 篇索引，政府公开数据）
  - Open-Meteo 历史气象（CC BY 4.0）
  - ISRIC SoilGrids v2（CC BY 4.0）
  - Our World in Data 渔业/水产生产（CC BY 4.0，原始来源 FAO）

不采集付费、需授权、许可不明的数据；不做高频抓取。
"""
import csv
import hashlib
import io
import json
import posixpath
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser

ROOT = sys.argv[1] if len(sys.argv) > 1 else "/agritime"
RAW = f"{ROOT}/data/raw"
INDEX = f"{ROOT}/deploy/data-sources/moa-docs.json"
UA = "agritime-public-data-collector/1.0 (low-frequency; research use)"
TZ = timezone(timedelta(hours=8))
NOW = datetime.now(TZ).isoformat(timespec="seconds")

POINTS = [
    ("北京", 39.9042, 116.4074),
    ("哈尔滨", 45.8038, 126.5349),
    ("上海", 31.2304, 121.4737),
    ("武汉", 30.5928, 114.3055),
    ("广州", 23.1291, 113.2644),
    ("成都", 30.5728, 104.0668),
    ("乌鲁木齐", 43.8256, 87.6168),
    ("兰州", 36.0611, 103.8343),
]
SOIL_PROPS = ["bdod", "clay", "sand", "silt", "soc", "phh2o"]
SOIL_DEPTHS = ["0-5cm", "5-15cm", "15-30cm"]


class TextExtractor(HTMLParser):
    SKIP = {"script", "style", "noscript", "svg", "iframe"}

    def __init__(self):
        super().__init__()
        self.parts = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip += 1

    def handle_endtag(self, tag):
        if tag in self.SKIP and self.skip:
            self.skip -= 1

    def handle_data(self, data):
        if self.skip:
            return
        s = " ".join(data.split())
        if s:
            self.parts.append(s)

    def text(self):
        out = []
        for s in self.parts:
            if not out or out[-1] != s:
                out.append(s)
        return "\n".join(out)


def normalize_url(url):
    parts = urllib.parse.urlsplit(url)
    path = posixpath.normpath(parts.path) if parts.path else "/"
    return urllib.parse.urlunsplit((parts.scheme, parts.netloc, path,
                                    parts.query, parts.fragment))


def fetch(url, timeout=25, retries=2):
    last = None
    for i in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read(), r.headers.get("content-type", "")
        except Exception as e:
            last = e
            if i < retries:
                time.sleep(1 + i)
    raise last


def fetch_json(url):
    raw, _ = fetch(url)
    return json.loads(raw.decode("utf-8", errors="replace"))


def fetch_text(url):
    raw, _ = fetch(url)
    return raw.decode("utf-8", errors="replace")


def write_json(path, obj):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print("写出", path)


def hash_of(obj):
    s = json.dumps(obj, ensure_ascii=False, sort_keys=True).encode("utf-8")
    return hashlib.sha256(s).hexdigest()[:16]


def crawl_moa():
    from concurrent.futures import ThreadPoolExecutor, as_completed

    index = json.load(open(INDEX, encoding="utf-8"))
    items = index["items"]

    def one(item):
        url = item["url"]
        fetch_url = normalize_url(url)
        try:
            raw, _ = fetch(fetch_url, timeout=15, retries=1)
            html = raw.decode("utf-8", errors="replace")
            p = TextExtractor()
            p.feed(html)
            text = p.text()[:30000]
            return {
                "title": item["title"], "url": url, "fetchUrl": fetch_url,
                "httpStatus": 200,
                "fetchedAt": datetime.now(TZ).isoformat(timespec="seconds"),
                "textChars": len(text), "text": text,
                "contentHash": hash_of({"title": item["title"], "text": text}),
            }
        except Exception as e:
            return {
                "title": item["title"], "url": url, "fetchUrl": fetch_url,
                "httpStatus": 0, "error": str(e)[:300],
                "fetchedAt": datetime.now(TZ).isoformat(timespec="seconds"),
                "textChars": 0, "text": "",
            }

    docs = []
    partial_path = f"{RAW}/moa-docs.json"
    with ThreadPoolExecutor(max_workers=6) as ex:
        futures = [ex.submit(one, item) for item in items]
        for i, fut in enumerate(as_completed(futures), 1):
            docs.append(fut.result())
            if i % 50 == 0:
                ok = sum(1 for d in docs if d["httpStatus"] == 200)
                print(f"MOA {i}/{len(items)} ok={ok} failed={len(docs)-ok}", flush=True)
                write_json(partial_path, {
                    "version": "partial", "generatedAt": NOW,
                    "source": index["source"], "sourceUrl": index["sourceUrl"],
                    "license": index["license"], "plannedCount": len(items),
                    "fetchedCount": ok, "failedCount": len(docs) - ok,
                    "documents": docs,
                })
    ok = sum(1 for d in docs if d["httpStatus"] == 200)
    failed = len(docs) - ok
    doc = {
        "version": "1.0",
        "generatedAt": NOW,
        "source": index["source"],
        "sourceUrl": index["sourceUrl"],
        "license": index["license"],
        "plannedCount": len(items),
        "fetchedCount": ok,
        "failedCount": failed,
        "note": "低频并发抓取（6 workers）；正文经标签剥离与空白折叠，单篇上限 30000 字符；原文以 URL 为准。",
        "documents": docs,
    }
    write_json(partial_path, doc)
    return ok, failed


def crawl_precip():
    end = datetime.now(TZ).date()
    start = end - timedelta(days=365)
    out = []
    for name, lat, lon in POINTS:
        u = ("https://archive-api.open-meteo.com/v1/archive?"
             f"latitude={lat}&longitude={lon}"
             f"&start_date={start.isoformat()}&end_date={end.isoformat()}"
             "&daily=precipitation_sum,temperature_2m_max,temperature_2m_min"
             "&timezone=Asia%2FShanghai")
        try:
            data = fetch_json(u)
            daily = data.get("daily") or {}
            rows = [
                {"date": d, "precipitationMm": p, "tmaxC": hi, "tminC": lo}
                for d, p, hi, lo in zip(
                    daily.get("time", []),
                    daily.get("precipitation_sum", []),
                    daily.get("temperature_2m_max", []),
                    daily.get("temperature_2m_min", []),
                )
            ]
            out.append({"name": name, "latitude": lat, "longitude": lon,
                        "sourceUrl": u, "days": len(rows), "rows": rows})
        except Exception as e:
            out.append({"name": name, "latitude": lat, "longitude": lon,
                        "sourceUrl": u, "error": str(e)[:300], "days": 0, "rows": []})
        time.sleep(0.2)
    doc = {
        "version": "1.0",
        "generatedAt": NOW,
        "source": "Open-Meteo Archive API",
        "sourceUrl": "https://open-meteo.com/",
        "license": "CC BY 4.0",
        "startDate": start.isoformat(),
        "endDate": end.isoformat(),
        "note": "历史再分析日值；项目内因子计算应带数据截至日期，不能当成实时观测。",
        "points": out,
    }
    write_json(f"{RAW}/precipitation.json", doc)
    return sum(p["days"] for p in out)


def crawl_soil():
    out = []
    for name, lat, lon in POINTS:
        params = [("lon", str(lon)), ("lat", str(lat)), ("value", "mean")]
        for p in SOIL_PROPS:
            params.append(("property", p))
        for d in SOIL_DEPTHS:
            params.append(("depth", d))
        u = "https://rest.isric.org/soilgrids/v2.0/properties/query?" + urllib.parse.urlencode(params)
        try:
            data = fetch_json(u)
            layers = []
            for layer in (data.get("properties", {}).get("layers") or []):
                for dep in (layer.get("depths") or []):
                    layers.append({
                        "property": layer.get("name"),
                        "unit": (layer.get("unit_measure") or {}).get("mapped_units"),
                        "depth": dep.get("label"),
                        "mean": (dep.get("values") or {}).get("mean"),
                    })
            out.append({"name": name, "latitude": lat, "longitude": lon,
                        "sourceUrl": u, "layers": layers})
        except Exception as e:
            out.append({"name": name, "latitude": lat, "longitude": lon,
                        "sourceUrl": u, "error": str(e)[:300], "layers": []})
        time.sleep(0.3)
    doc = {
        "version": "1.0",
        "generatedAt": NOW,
        "source": "ISRIC SoilGrids v2 REST",
        "sourceUrl": "https://www.isric.org/explore/soilgrids",
        "license": "CC BY 4.0",
        "note": "0—30 cm 三深度均值；单位与原始层一致，不可直接混用。",
        "points": out,
    }
    write_json(f"{RAW}/soilgrids.json", doc)
    return sum(len(p["layers"]) for p in out)


def crawl_fishery():
    charts = {
        "aquaculture": {
            "sourceName": "OWID·Aquaculture production",
            "url": "https://ourworldindata.org/grapher/aquaculture-farmed-fish-production.csv",
            "field": "Aquaculture production (metric tons)",
        },
        "capture": {
            "sourceName": "OWID·Capture fishery production",
            "url": "https://ourworldindata.org/grapher/capture-fishery-production.csv",
            "field": "Capture fisheries production (metric tons)",
        },
    }
    result = []
    for key, meta in charts.items():
        try:
            text = fetch_text(meta["url"] + "?v=1")
            reader = csv.DictReader(io.StringIO(text))
            field = meta["field"]
            china = []
            world = []
            for row in reader:
                try:
                    year = int(row.get("Year") or 0)
                    value = float(row.get(field) or 0)
                except (TypeError, ValueError):
                    continue
                if row.get("Code") == "CHN" or row.get("Entity") == "China":
                    china.append({"year": year, "value": value})
                if row.get("Code") == "OWID_WRL" or row.get("Entity") == "World":
                    world.append({"year": year, "value": value})
            china.sort(key=lambda x: x["year"])
            world.sort(key=lambda x: x["year"])
            result.append({
                "key": key, "sourceName": meta["sourceName"], "sourceUrl": meta["url"],
                "field": field, "china": china, "world": world,
                "chinaLatest": china[-1] if china else None,
                "worldLatest": world[-1] if world else None,
            })
        except Exception as e:
            result.append({"key": key, "sourceName": meta["sourceName"],
                           "sourceUrl": meta["url"], "error": str(e)[:300]})
        time.sleep(0.3)
    doc = {
        "version": "1.0",
        "generatedAt": NOW,
        "source": "Our World in Data（原始数据 FAO FishStat）",
        "sourceUrl": "https://ourworldindata.org/fish-and-overfishing",
        "license": "CC BY 4.0",
        "note": "仅保留中国与全球两条序列；原始来源 FAO，引用时须署名 OWID 与 FAO。",
        "series": result,
    }
    write_json(f"{RAW}/fishery-production.json", doc)
    return sum(len(s.get("china", [])) for s in result)


def main():
    print("开始公开数据采集", NOW, flush=True)
    manifest = {"generatedAt": NOW, "root": ROOT, "sources": []}
    ok, failed = crawl_moa()
    manifest["sources"].append({
        "name": "MOA 政府信息公开技术意见", "license": "政府公开数据",
        "url": "https://www.moa.gov.cn/gk/nszd_1/", "fetched": ok, "failed": failed,
        "output": "data/raw/moa-docs.json",
    })
    days = crawl_precip()
    manifest["sources"].append({
        "name": "Open-Meteo 历史气象", "license": "CC BY 4.0",
        "url": "https://open-meteo.com/", "rows": days,
        "output": "data/raw/precipitation.json",
    })
    layers = crawl_soil()
    manifest["sources"].append({
        "name": "ISRIC SoilGrids v2", "license": "CC BY 4.0",
        "url": "https://www.isric.org/explore/soilgrids", "layers": layers,
        "output": "data/raw/soilgrids.json",
    })
    fish_rows = crawl_fishery()
    manifest["sources"].append({
        "name": "OWID 渔业/水产生产（FAO FishStat）", "license": "CC BY 4.0",
        "url": "https://ourworldindata.org/fish-and-overfishing", "rows": fish_rows,
        "output": "data/raw/fishery-production.json",
    })
    write_json(f"{RAW}/collection-manifest.json", manifest)
    print("完成", flush=True)


if __name__ == "__main__":
    main()
