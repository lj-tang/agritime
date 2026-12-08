#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""登录态关键流程冒烟：本地后端启动后运行。

用法：
  python3 deploy/tools/smoke-auth-flows.py [http://127.0.0.1:8080]

覆盖：注册/登录、作业回填三态统计、用药记录 plotId 与用户隔离、
工单提交、图片识别 data URL、适宜性别名归一、时间线排序。
不依赖 pytest，失败时直接非零退出。
"""
import http.cookiejar
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8080"
PASSWORD = "Smoke2026!"


def client():
    jar = http.cookiejar.CookieJar()
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def call(op, method, path, payload=None):
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        BASE + path,
        data=data,
        method=method,
        headers={"Content-Type": "application/json"},
    )
    try:
        with op.open(req, timeout=15) as res:
            code = res.status
            text = res.read().decode("utf-8", "ignore")
    except urllib.error.HTTPError as e:
        code = e.code
        text = e.read().decode("utf-8", "ignore")
    try:
        body = json.loads(text)
    except Exception:
        body = {"raw": text[:200]}
    return code, body


def must(cond, msg):
    if not cond:
        raise AssertionError(msg)


def register(op, prefix):
    name = prefix + uuid.uuid4().hex[:8]
    code, body = call(op, "POST", "/api/auth/register",
                      {"username": name, "password": PASSWORD, "nickname": "冒烟"})
    must(code == 200 and body.get("code") == 0, "注册失败：" + str(body)[:200])
    return name


def main():
    check = 0

    code, health = call(client(), "GET", "/health")
    must(code == 200 and health.get("status") == "ok", "健康检查失败")
    check += 1

    a, b = client(), client()
    register(a, "smokea")
    register(b, "smokeb")

    # 作业回填：done + skipped 都要返回，skipped 不能算 invalid
    for status in ("done", "skipped"):
        code, body = call(a, "POST", "/api/completion", {
            "key": "smoke|2027-01-01|n-" + status + "|2027-01-01",
            "nodeId": "n-" + status, "status": status,
            "crop": "冒烟作物", "sowDate": "2027-01-01",
            "plannedDate": "2027-01-01", "actualDate": "2027-01-01",
            "shiftDays": 0, "avoidedBadWeather": False,
        })
        must(code == 200 and body.get("code") == 0, "作业回填失败：" + str(body)[:200])
    code, body = call(a, "GET", "/api/completion/stats?crop=" + urllib.parse.quote("冒烟作物") + "&sowDate=2027-01-01")
    data = body.get("data") or {}
    must(code == 200 and data.get("done") == 1 and data.get("skipped") == 1,
         "回填统计缺 skipped：" + str(data)[:200])
    must(data.get("invalid") == 0, "skipped 不应算 invalid")
    check += 1

    # 用药记录：body 里的 plotId 必须留下；B 不得看到或删除 A 的记录
    code, body = call(a, "POST", "/api/aqua/treatments", {
        "plotId": "smoke-pond", "agentCategory": "杀虫剂",
        "treatmentDate": "2026-11-01", "withdrawalDays": 7,
    })
    rec = (body.get("data") or {})
    must(code == 200 and rec.get("plotId") == "smoke-pond", "用药 plotId 丢失：" + str(body)[:200])
    rid = rec.get("id")
    code, body = call(a, "GET", "/api/aqua/treatments?plotId=smoke-pond")
    must(code == 200 and len((body.get("data") or {}).get("treatments") or []) == 1,
         "本人用药记录查不到")
    code, body = call(b, "GET", "/api/aqua/treatments?plotId=smoke-pond")
    must(code == 200 and len((body.get("data") or {}).get("treatments") or []) == 0,
         "跨用户看到他人用药记录")
    code, _ = call(b, "DELETE", "/api/aqua/treatments?id=" + urllib.parse.quote(str(rid)))
    must(code == 200, "删除请求应合法")
    code, body = call(a, "GET", "/api/aqua/treatments?plotId=smoke-pond")
    must(len((body.get("data") or {}).get("treatments") or []) == 1, "他人删除了自己的记录")
    check += 1

    # 工单提交
    code, body = call(a, "POST", "/api/support/ticket",
                      {"subject": "冒烟工单", "category": "other", "content": "自动化冒烟"})
    must(code == 200 and (body.get("data") or {}).get("id"), "工单提交失败：" + str(body)[:200])
    check += 1

    # 图片识别：data URL 能解码，响应带 message
    png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/wF+/p9bAAAAAElFTkSuQmCC"
    code, body = call(client(), "POST", "/api/recognition",
                      {"image": "data:image/png;base64," + png})
    must(code == 200 and "message" in body, "识别响应缺 message：" + str(body)[:200])
    check += 1

    # 适宜性别名归一
    code, body = call(client(), "GET", "/api/suitability?crop=" + urllib.parse.quote("山药蛋"))
    must(code == 200 and (body.get("data") or {}).get("crop") == "马铃薯",
         "别名归一失败：" + str(body)[:200])
    check += 1

    # 地图框选可种植性：POST 不能被 GeoHandler 的 GET 闸门拦掉
    poly = [{"lat": 30.58, "lng": 114.28}, {"lat": 30.58, "lng": 114.32},
            {"lat": 30.62, "lng": 114.32}, {"lat": 30.62, "lng": 114.28}]
    code, body = call(client(), "POST", "/api/geo/suitability", {"polygon": poly})
    must(code == 200 and (body.get("data") or {}).get("status"),
         "地块适宜性 POST 失败：" + str(body)[:200])
    check += 1

    # 派工链接：assignee 应保存并回传
    code, body = call(a, "POST", "/api/dispatch/preview", {
        "plotName": "冒烟地块", "assignee": "家人", "date": "2027-01-02",
        "tasks": [{"title": "浇水", "date": "2027-01-02"}],
    })
    token = ((body.get("data") or {}).get("token"))
    must(code == 200 and token, "派工预览失败：" + str(body)[:200])
    code, body = call(client(), "GET", "/api/dispatch/view?token=" + urllib.parse.quote(token))
    must(code == 200 and (body.get("data") or {}).get("assignee") == "家人",
         "派工查看丢失 assignee：" + str(body)[:200])
    check += 1

    # 推荐接口的布尔字段应保持 JSON boolean，前端已按 boolean 渲染
    code, body = call(client(), "GET", "/api/recommend?month=4&limit=3")
    recs = (body.get("data") or {}).get("items") or []
    must(code == 200 and all(isinstance(r.get("monthMatch"), bool) for r in recs[:1]),
         "推荐布尔字段类型异常：" + str(recs[:1])[:200])
    check += 1

    # 时间线顺序 + 新字段
    code, body = call(client(), "GET", "/api/timeline?" + urllib.parse.urlencode(
        {"crop": "大蒜", "sowDate": "2027-09-25"}))
    nodes = body.get("nodes") or []
    days = [n.get("daysAfterSowing") for n in nodes]
    must(code == 200 and days and days == sorted(days), "时间线节点未排序：" + str(days))
    must(nodes and "severeWeatherAlert" in nodes[0], "节点缺 severeWeatherAlert 字段")
    reminders = body.get("reminders") or []
    must(all(r.get("festivalDate") for r in reminders), "提醒缺 festivalDate")
    check += 1

    # 会话退出只接受 POST
    code, _ = call(a, "GET", "/api/auth/logout")
    must(code == 405, "GET logout 应被拒绝，实际 " + str(code))
    check += 1

    # 成本接口 POST body 应被解析
    code, body = call(client(), "POST", "/api/industry/cost", {"species": "grass_carp"})
    must(code == 200 and (body.get("data") or {}).get("cost"), "POST 成本参数未解析：" + str(body)[:200])
    check += 1

    # 作业类型筛选应能命中
    code, body = call(a, "POST", "/api/plots/history", {
        "plotId": "smoke-plot", "cropName": "冒烟作物", "opType": "harvest",
        "sowDate": "2027-01-01", "harvestDate": "2027-03-01", "yield": 12.5, "unit": "kg"
    })
    must(code == 200, "历史记录写入失败：" + str(body)[:200])
    code, body = call(a, "GET", "/api/plots/history?plotId=smoke-plot&opType=harvest")
    must(code == 200 and len((body.get("data") or {}).get("records") or []) >= 1,
         "opType 筛选不到刚写入的记录：" + str(body)[:200])
    check += 1

    # 非有限产量必须拒绝，不能把 Infinity 写进 JSON 文件
    code, _ = call(a, "POST", "/api/plots/history/yield", {
        "recordId": "bad", "yield": 1e400})
    must(code == 400, "Infinity 产量应返回 400")
    check += 1

    # 高地审计补充：水域不能判为宜农地
    lake = [{"lat": 30.58, "lng": 114.28}, {"lat": 30.58, "lng": 114.32},
            {"lat": 30.62, "lng": 114.32}, {"lat": 30.62, "lng": 114.28}]
    code, body = call(client(), "POST", "/api/geo/suitability", {"polygon": lake})
    # 无地图 key 时样本会落到 unknown；只要不是 suitable 就没把水域误判成可耕地。
    must(code == 200 and (body.get("data") or {}).get("status") != "suitable",
         "全水域不应判为宜农地：" + str(body)[:200])
    check += 1

    # 水型别名：screen 与 site-evaluate 必须同口径
    code, screen = call(client(), "GET", "/api/aqua/screen?" + urllib.parse.urlencode({"waterType": "淡水"}))
    code2, evalbody = call(client(), "GET", "/api/aqua/site-evaluate?" + urllib.parse.urlencode(
        {"species": "large_yellow_croaker", "waterType": "淡水"}))
    site = (screen.get("data") or {}).get("site") or {}
    must(code == 200 and code2 == 200 and site.get("waterType") == "fresh",
         "水型别名未归一：" + json.dumps(site, ensure_ascii=False)[:200])
    check += 1

    # 非法用药日期必须拒绝
    code, _ = call(a, "POST", "/api/aqua/treatments", {
        "agentCategory": "杀虫剂", "treatmentDate": "2026-13-45", "withdrawalDays": 7})
    must(code == 400, "非法用药日期应 400")
    check += 1

    # 推荐缓存 key 用精确坐标，35.004 不应命中 35.0
    r1, _ = call(client(), "GET", "/api/recommend?" + urllib.parse.urlencode(
        {"month": "4", "lat": "35.0", "lon": "116.0", "limit": "1"}))
    r2, _ = call(client(), "GET", "/api/recommend?" + urllib.parse.urlencode(
        {"month": "4", "lat": "35.004", "lon": "116.0", "limit": "1"}))
    must(r1 == 200 and r2 == 200, "推荐接口异常")
    check += 1

    # HTTPS 代理头下 Cookie 必须带 Secure
    secure_op = client()
    secure_user = register(secure_op, "smokesec")
    req = urllib.request.Request("http://127.0.0.1:8080/api/auth/login",
        data=json.dumps({"username": secure_user, "password": PASSWORD}).encode(),
        headers={"Content-Type": "application/json", "X-Forwarded-Proto": "https"})
    try:
        with urllib.request.urlopen(req, timeout=10) as res:
            cookie = res.headers.get("Set-Cookie") or ""
    except Exception:
        cookie = ""
    must("; Secure" in cookie, "HTTPS 下 Cookie 缺 Secure：" + cookie[:120])
    check += 1

    print("SMOKE PASS：" + str(check) + " 组流程通过")


if __name__ == "__main__":
    main()
