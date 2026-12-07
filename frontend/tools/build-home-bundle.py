#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
W01 首屏性能：把首页 21 个 CSS 与 41 个 JS 按原有引入顺序打包成
frontend/assets/css/home.css 与 frontend/assets/js/home.js，
让 index.html 的静态资源请求从 50+ 降到 3 个（html + home.css + home.js）。

用法（在服务器 /agritime/frontend 下）：
    python3 tools/build-home-bundle.py

规则：
  · 顺序与 index.html 原先逐个 <link>/<script> 的顺序完全一致，主题深色兜底
    与装饰层仍然最后——换序会出现主题闪烁或覆盖失效；
  · 每个源文件前打一条 banner 注释，便于排错时定位，也让 pages.test.js
    能用「home.js 里有 sidebar.js」这类断言代替原来的「index.html 引用了它」；
  · 其他页面（timeline/auth/account…）不受影响，仍按各自的文件逐个引入。
  · 改了任何一个源文件，都要重新跑一遍本脚本再部署。
"""
import gzip
import os
import re
import sys

FRONTEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.dirname(FRONTEND)  # shared/ 在仓库根：页面里 ../shared/ 经 nginx alias 指向它


def resolve(src):
    if src.startswith("shared/"):
        return os.path.join(REPO, src)
    return os.path.join(FRONTEND, src)

CSS_SOURCES = [
    "assets/css/tokens.css",  # W02：令牌必须在最前，common.css 的主题衍生值才能正确覆盖
    "assets/css/common.css",
    "assets/css/state.css",   # 四态/骨架屏（K10：产物中位于 common 之后）
    "components/voice-input/voice-input.css",
    "components/sidebar/sidebar.css",
    "assets/css/auth.css",
    "assets/css/my-crops.css",
    "assets/css/my-plots.css",
    "assets/css/disease.css",
    "assets/css/industry.css",
    "assets/css/service.css",
    "assets/css/admin.css",
    "assets/css/recommend.css",
    "assets/css/home-hero.css",
    "components/floating-ball/floating-ball.css",
    "components/location-picker/location-picker.css",
    "components/plot-3d/plot-3d.css",
    "components/reminder-center/reminder-center.css",
    "assets/css/theme-dark.css",
    "assets/css/theme-decor.css",
    "assets/css/a11y.css",    # 无障碍/长辈模式（K10：产物中位于主题之后）
]

JS_SOURCES = [
    "shared/utils/date-window.js",
    "assets/js/dialect.js",
    "assets/js/page-url.js",
    "assets/js/api.js",  # service.js / 地块分析等依赖 window.Api 统一处理 JSON 与访客身份
    "assets/js/crop-map.js",
    "shared/utils/storage.js",
    "pages/photo-capture.js",
    "assets/js/weather-visual.js",
    "assets/js/time-period.js",
    "assets/js/my-crops-store.js",
    "assets/js/spray-plan-store.js",  # W05：病害排药 → 时间线打药节点
    "assets/js/ui-state.js",
    "assets/js/theme.js",
    "assets/js/theme-decor.js",
    "assets/js/icons.js",
    "assets/js/solar-terms.js",
    "assets/js/prefs.js",
    "assets/js/my-plots-store.js",
    "assets/js/sensors-store.js",
    "components/crop-photo/crop-photo.js",
    "assets/js/my-crops.js",
    "assets/js/my-plots.js",
    "assets/js/disease.js",
    "assets/js/industry.js",
    "assets/js/recommend.js",
    "assets/js/auth-guard.js",  # B2：登录守卫打包进 home.js（首页外链仍只 2 个）
    "assets/js/service.js",
    "assets/js/admin.js",
    "components/floating-ball/floating-ball.js",
    "components/location-picker/location-picker.js",
    "components/plot-3d/plot-3d.js",
    "components/voice-input/voice-input.js",
    "components/sidebar/sidebar.js",
    "shared/utils/timeline-logic.js",  # 提醒中心要读 getSevereAlert / calcCountdown
    "components/reminder-center/reminder-center.js",
    "assets/js/user-chip.js",
    "assets/js/sowing-bridge.js",
    "assets/js/user-sync.js",
    "assets/js/site-config.js",
    "assets/js/font-scale.js",
    "assets/js/a11y.js",      # 无障碍逻辑（K10：产物中位于 font-scale 之后）
    "assets/js/pwa.js",
    "assets/js/home-hero.js",
]


def strip_full_line_comments(text):
    """剥掉「整行」注释（独立成行的 // 与 /* */ 块），保留行内注释与字符串。
    逐行状态机，绝不碰代码行——打包产物的注释没了，可读性靠 banner 兜底。"""
    out = []
    in_block = False
    for line in text.split("\n"):
        st = line.strip()
        if in_block:
            if "*/" in st:
                in_block = False
            continue
        if st.startswith("/*"):
            if "*/" not in st:
                in_block = True
            continue
        if st.startswith("//"):
            continue
        out.append(line)
    return "\n".join(out)


def bundle(sources, kind):
    parts = [
        "/*",
        " * %s —— 首页打包产物（W01 首屏性能），由 tools/build-home-bundle.py 生成。" % (
            "home.css 样式包" if kind == "css" else "home.js 脚本包"),
        " * 不要直接改这个文件：改对应的源文件，然后重新运行打包脚本。",
        " * 源文件的整行注释已剥离以压体积；源文件本身的注释不受影响。",
        " * 打包顺序 = index.html 原先逐个引入的顺序，主题深色兜底/装饰层在最后。",
        " */",
    ]
    for src in sources:
        p = resolve(src)
        if not os.path.exists(p):
            sys.exit("缺少源文件：%s（列表与仓库不一致，请修正 build-home-bundle.py）" % src)
        with open(p, "r", encoding="utf-8") as f:
            body = strip_full_line_comments(f.read()).rstrip("\n")
        parts.append("/* ==== %s ==== */" % src)
        parts.append(body)
    out = "\n\n".join(parts) + "\n"
    return out.encode("utf-8")


def report(name, data):
    gz = len(gzip.compress(data, 9))
    print("%-10s %8.1f KB（gzip %6.1f KB）" % (name, len(data) / 1024, gz / 1024))
    return gz


def main():
    css = bundle(CSS_SOURCES, "css")
    js = bundle(JS_SOURCES, "js")

    css_path = os.path.join(FRONTEND, "assets", "css", "home.css")
    js_path = os.path.join(FRONTEND, "assets", "js", "home.js")
    os.makedirs(os.path.dirname(css_path), exist_ok=True)
    os.makedirs(os.path.dirname(js_path), exist_ok=True)
    with open(css_path, "wb") as f:
        f.write(css)
    with open(js_path, "wb") as f:
        f.write(js)

    total = report("home.css", css) + report("home.js", js)
    html = open(os.path.join(FRONTEND, "pages", "index.html"), "rb").read()
    total += report("index.html", html)
    print("首页静态资源 gzip 合计 %.1f KB（验收线 200 KB）" % (total / 1024))

    n_css = len(re.findall(rb'<link rel="stylesheet"', html))
    n_js = len(re.findall(rb'<script src=', html))
    print("index.html 外链：CSS %d 个、JS %d 个（验收线：首屏请求合计 ≤ 20）" % (n_css, n_js))


if __name__ == "__main__":
    main()
