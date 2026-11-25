#!/usr/bin/env python3
"""S06 · 市场价格低频快照。

只从公开页面接口取当日数据，每日不超过一次；不做高频抓取。
输出字段严格带 market / variety / priceDate / source / sourceUrl / capturedAt。
"""
import json
import sys
import time
from datetime import datetime

try:
    import requests
except ImportError:
    sys.exit("需要 requests")

ROOT = sys.argv[1] if len(sys.argv) > 1 else "/agritime"
OUT = f"{ROOT}/data/price/snapshots.json"
API = "http://www.xinfadi.com.cn/getPriceData.html"
PAGE = "http://www.xinfadi.com.cn/priceDetail.html"
HEADERS = {
    "Content-Type": "application/x-www-form-urlencoded",
    "Referer": PAGE,
    "User-Agent": "Mozilla/5.0 (compatible; agritime-price-snapshot/1.0)",
}
KEYWORDS = [
    "草鱼", "鲤鱼", "鲫鱼", "鲢鱼", "大白菜", "土豆", "猪肉", "鸡蛋",
    "大米", "玉米", "大豆", "花生", "苹果", "香蕉", "黄瓜", "番茄",
    "西红柿", "青椒", "萝卜", "洋葱", "大蒜", "生姜",
]

rows = []
raw_count = 0
for page in range(1, 5):  # 最多 4 页 × 100 条；总量 400 条，足够覆盖相关品种
    try:
        r = requests.post(API, headers=HEADERS,
                          data={"current": page, "limit": 100,
                                "prodCatid": "", "prodPcatid": ""},
                          timeout=20)
        r.raise_for_status()
        body = r.json()
    except Exception as e:
        print("抓取失败，保留已取数据：", e, file=sys.stderr)
        break
    items = body.get("list") or []
    raw_count += len(items)
    for x in items:
        name = str(x.get("prodName") or "").strip()
        if not name:
            continue
        avg = x.get("avgPrice")
        try:
            avg = float(avg)
        except (TypeError, ValueError):
            continue
        unit = str(x.get("unitInfo") or "").strip()
        per_kg = avg * 2 if unit == "斤" else avg
        pub = str(x.get("pubDate") or "")
        rows.append({
            "variety": name,
            "category": x.get("prodCat") or "",
            "priceDate": pub[:10],
            "market": "北京新发地农产品批发市场",
            "lowPrice": x.get("lowPrice"),
            "avgPrice": x.get("avgPrice"),
            "highPrice": x.get("highPrice"),
            "unitInfo": unit or "斤",
            "pricePerKg": round(per_kg, 3),
            "place": x.get("place") or "",
            "source": "北京新发地官网公开价格页",
            "sourceUrl": PAGE,
            "capturedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
        })
    if len(items) < 100:
        break
    time.sleep(0.8)  # 礼貌间隔

# 优先项目相关品种；不足则用当天前若干条，避免空快照
picked = [r for r in rows if any(k in r["variety"] for k in KEYWORDS)]
seen = set()
uniq = []
for r in picked:
    key = (r["variety"], r["priceDate"], r["place"])
    if key in seen:
        continue
    seen.add(key)
    uniq.append(r)
if len(uniq) < 12:
    for r in rows:
        key = (r["variety"], r["priceDate"], r["place"])
        if key not in seen:
            seen.add(key)
            uniq.append(r)
        if len(uniq) >= 20:
            break

doc = {
    "version": "1.0",
    "generatedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
    "frequency": "低频快照：每日不超过 1 次；不做高频抓取，不假装实时",
    "market": "北京新发地农产品批发市场",
    "source": "北京新发地官网公开价格页（DS25）",
    "sourceUrl": PAGE,
    "apiUrl": API,
    "rawCount": raw_count,
    "priceDate": uniq[0]["priceDate"] if uniq else "",
    "note": "单位换算：原报价单位为「斤」时 pricePerKg = 均价 × 2；价格是当日快照，收支账引用时须带此日期。",
    "prices": uniq,
}
with open(OUT, "w", encoding="utf-8") as f:
    json.dump(doc, f, ensure_ascii=False, indent=2)
    f.write("\n")
print("快照写入", OUT, "原始", raw_count, "保留", len(uniq),
      "日期", doc["priceDate"])
for r in uniq[:8]:
    print(" ", r["variety"], r["pricePerKg"], "元/kg", r["unitInfo"], r["priceDate"])
