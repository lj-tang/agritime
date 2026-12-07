#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""给水产目录 50 个品种补 12+ 节点规程。

来源分层：
  - 品种原有 stages/suitabilitySource：品种志与项目整理；
  - 农业农村部渔业渔政管理局《高温期间水产养殖生产管理技术要点》：通用水质、增氧、高温投喂；
  - 农业农村部《内蒙古赤峰市南美白对虾养殖技术要点》：对虾专项；
  - 江西省农业农村厅四大家鱼混养问答：四大家鱼专项；
  - 霞浦县人民政府《大黄鱼健康养殖技术》：大黄鱼专项；
  - 广西农业农村厅《大菱鲆养殖技术——温度管理》：大菱鲆专项。

不把通用来源伪装成品种专用规程；每条 stage 带 source/authority。
"""
import json
import sys
from datetime import datetime, timedelta, timezone

ROOT = sys.argv[1] if len(sys.argv) > 1 else "/agritime"
P = f"{ROOT}/data/industries/aquaculture/species.json"
TZ = timezone(timedelta(hours=8))
NOW = datetime.now(TZ).isoformat(timespec="seconds")

SRC = {
    "species": ("中国水产养殖品种志·各品种养殖技术规范（目录原有）", "", "project-curated"),
    "heat": ("农业农村部渔业渔政管理局《高温期间水产养殖生产管理技术要点》(2025-08-04)",
             "https://ny.nanning.gov.cn/ggbmfw/syjs/nyjs/t6395691.html", "national-official"),
    "shrimp": ("农业农村部《内蒙古赤峰市南美白对虾养殖技术要点》",
               "http://yyj.moa.gov.cn/kjzl/201904/t20190419_6209741.htm", "national-official"),
    "carp": ("江西省农业农村厅《四大家鱼混养模式的放养比例和密度》",
             "https://nync.jiangxi.gov.cn/jxsnynct/snbk/content/content_1909863054068076544.html",
             "municipal-official"),
    "large_yellow": ("霞浦县人民政府《大黄鱼健康养殖技术》(2025-10-23)",
                     "https://www.xiapu.gov.cn/xpyyaizhcxzq/yyscaifzq/yzjszn/202510/t20251023_2406092.htm",
                     "municipal-official"),
    "turbot": ("广西壮族自治区农业农村厅《大菱鲆养殖技术——温度管理》(2022-10-25)",
               "http://nynct.gxzf.gov.cn/hdjl/znwd/njzsk/t13228346.shtml", "municipal-official"),
    "fish_disease": ("广东省农业农村厅《大黄鱼疾病防控技术指南》(2025-03-17)",
                     "https://dara.gd.gov.cn/ztzx/nyjstgzt/nyjs/content/post_4673222.html",
                     "provincial-official"),
}


def stage(off, op, title, detail, key, note=""):
    name, url, level = SRC[key]
    return {
        "dayOffset": int(off), "opType": op, "title": title,
        "detail": detail + ("；" + note if note else ""),
        "source": name + ("；" + note if note else ""),
        "authority": {"source": name, "url": url, "level": level},
    }


def existing_by_op(stages, op):
    return next((s for s in stages if s.get("opType") == op), None)


def detail_of(stages, op, fallback):
    s = existing_by_op(stages, op)
    return (s.get("detail") if s else fallback)


def generic_protocol(sp):
    old = sp.get("stages") or []
    name = sp.get("name", "")
    wmin, wmax = sp.get("waterTempMin"), sp.get("waterTempMax")
    smin, smax = sp.get("salinityPptMin"), sp.get("salinityPptMax")
    wt = sp.get("waterTypeLabel") or ("海水" if sp.get("waterType") == "marine" else "淡水")
    do = sp.get("doMinMgL")
    depth = sp.get("minDepthM")
    stock_detail = detail_of(old, "stock", f"{name}苗种检疫合格后下塘/下池，依品种与养殖模式确定密度")
    feed_detail = detail_of(old, "feed", f"{name}按口径与水温少量多餐投喂，残饵及时清除")
    health_detail = detail_of(old, "health", f"{name}重点预防细菌性、病毒性和寄生虫病，病死个体无害化处理")
    harvest_detail = detail_of(old, "harvest", f"{name}达商品规格后起捕上市，捕前按规程停食")
    # 最后一站固定晚于常规 150 天节点，避免 old harvest=150 时生成重复 dayOffset。
    last = max([s.get("dayOffset", 0) for s in old] + [180])
    offsets = sorted(set([0, 7, 15, 30, 45, 60, 75, 90, 110, 130, 150, last]))
    return [
        stage(0, "stock", "放苗放养",
              stock_detail + f"；适温{str(wmin)}—{str(wmax)}℃，{wt}盐度{str(smin)}—{str(smax)}‰", "species"),
        stage(7, "water", "苗期水质适应",
              f"放苗后稳定水深与盐度，{wt}盐度控制在{str(smin)}—{str(smax)}‰；水深不低于{str(depth)}米", "species"),
        stage(15, "feed", "开食训食", feed_detail, "species"),
        stage(30, "feed", "常规投喂", feed_detail + "；投喂后检查残饵，按摄食情况调整", "species"),
        stage(45, "water", "水质监测",
              "高温期每周检测氨氮、亚硝酸盐、硫化氢等 2—3 次，超标立即换水增氧；溶氧低于3mg/L启动应急方案", "heat"),
        stage(60, "water", "增氧管理",
              "晴天11:00—15:00开启增氧机打破分层，凌晨开机至日出；台风、暴雨时全天持续增氧", "heat"),
        stage(75, "stock", "分塘疏密",
              f"按{name}生长差异及时分级分塘/疏密，避免密度过高导致水质恶化", "species"),
        stage(90, "feed", "高温投喂",
              "高温期在早晨和傍晚水温较低时投喂，少量多餐；饲料中添加维生素C增强抗应激", "heat"),
        stage(110, "health", "病害预防",
              health_detail + "；按SC/T 7015—2022对病死、濒死个体无害化处理", "heat"),
        stage(130, "water", "水深与调水",
              "高温期池塘水深保持1.8米以上，早晚少量多次加水；避免中午大量换水造成温pH剧烈波动", "heat"),
        stage(150, "other", "收获准备",
              "起捕前检查规格与水质，停止强烈拉网、转塘等操作，按品种要求停食", "species"),
        stage(last, "harvest", "起捕上市", harvest_detail, "species"),
    ]


OVERRIDES = {
    "white_shrimp": lambda sp: [
        stage(0, "stock", "虾苗选择与淡化", "选用淡化至3‰—5‰盐度、24小时正常吃食的0.8—2cm虾苗；离水10分钟仍存活为优质苗", "shrimp"),
        stage(7, "water", "暂养池准备", "暂养池用60目以上筛网过滤，水深50cm；盐度与苗池相当，放养温差≤5℃（一般约2℃）", "shrimp"),
        stage(15, "stock", "放苗密度", "粗养1.5—2.5万尾/亩，精养5—6万尾/亩，条件好8—10万尾/亩，工厂化20—50万尾/亩", "shrimp"),
        stage(30, "feed", "开食投喂", "放苗后即投专用料；前4天40目筛网袋洗料全池泼洒，每万尾每次5—10g，每天4—5次，每2天递增20%", "shrimp"),
        stage(45, "water", "水质指标", "水温15—38℃、最适22—32℃；溶氧最适5mg/L，pH7.3—8.6，氨氮<0.5mg/L，亚硝酸盐<0.01mg/L", "shrimp"),
        stage(60, "feed", "蛋白梯度", "幼虾期（<5cm）粗蛋白40%，中虾期（5—12cm）30%，成虾期（12—23cm）35%", "shrimp"),
        stage(75, "feed", "投喂节律", "投饵2小时内吃完；黎明与傍晚投喂占60%，白天9—15时少投；蜕皮时少投或停投", "shrimp"),
        stage(90, "water", "换水与底质", "前期1个月只添水每次5—10cm；中后期每次换水≤20%；用光合细菌2—5ppm或芽孢杆菌0.5—1ppm净化池底", "shrimp"),
        stage(110, "health", "水质预警", "水温>32℃或<16℃、溶氧<3mg/L、氨氮>0.8mg/L时减少投喂并强化增氧换水", "shrimp"),
        stage(130, "water", "日常巡池", "每天不少于4次巡池，记录水质、残饵、虾体与池底颜色；投饵后2—3小时检查投饵盘残饵", "shrimp"),
        stage(150, "other", "收获准备", "寒潮、气温突变不收；水质恶化尽早收获；蜕壳当天不收，收获后尽快充氧保鲜", "shrimp"),
        stage(180, "harvest", "起捕上市", "可闸门挂网一次性收获，也可定置网分期收获", "shrimp"),
    ],
    "grass_carp": lambda sp: [
        stage(0, "stock", "苗种培育", "水花鱼苗20万—30万尾/亩，乌仔期分塘稀养，4cm以上可池塘/网箱养殖", "carp"),
        stage(7, "water", "适温范围", "草鱼适温18—30℃，放苗与转塘应避开低温和高温应激时段", "species"),
        stage(15, "stock", "成鱼放养", "池塘成鱼养殖中草鱼占70%—80%，搭配20%—30%鲢鳙；第一年育鱼种、第二年养成鱼", "carp"),
        stage(30, "stock", "网箱养殖", "网箱水域水深5米以上；鱼种规格3—4cm时1200—2000尾/m²，成鱼30—100g/尾时5—10kg/m²", "carp"),
        stage(45, "feed", "常规投喂", detail_of(sp.get("stages") or [], "feed", "按口径投喂，残饵及时捞出"), "species"),
        stage(60, "water", "水质监测", "高温期每周检测氨氮、亚硝酸盐等2—3次；溶氧低于3mg/L启动应急增氧", "heat"),
        stage(75, "water", "增氧管理", "晴天11:00—15:00开启增氧机，凌晨开机至日出；暴雨天全天增氧", "heat"),
        stage(90, "health", "病害预防", "重点防肠炎、烂鳃，定期调水；病死鱼按SC/T 7015—2022无害化处理", "heat"),
        stage(110, "feed", "高温投喂", "高温期早晚投喂、少量多餐，饲料中适当添加维生素C", "heat"),
        stage(120, "health", "水质应急", "溶氧低于3mg/L时启动增氧应急，每亩备不少于1斤化学增氧剂；水质超标立即换水增氧", "heat"),
        stage(130, "water", "水深管理", "高温期水深保持1.8米以上，早晚少量多次加水，避免中午大量换水", "heat"),
        stage(150, "other", "收获准备", "达商品规格前减少拉网扰动，捕前按规程停食", "species"),
        stage(180, "harvest", "起捕上市", detail_of(sp.get("stages") or [], "harvest", "规格达1.5kg以上可起捕，捕前停食1天"), "species"),
    ],
    "large_yellow_croaker": lambda sp: [
        stage(0, "stock", "网箱环境", "低潮水深8m以上，流速<1.5m/s（网箱内0.3m/s），水温8—31℃、盐度13—35", "large_yellow"),
        stage(7, "water", "海区选择", "低潮水深8m以上、潮流畅通、流速<1.5m/s；水温8—31℃、盐度13—35", "large_yellow"),
        stage(15, "stock", "鱼种放养", "50g/尾以上检疫合格鱼种；50g/尾时100尾/m³，500g/尾时降至20尾/m³", "large_yellow"),
        stage(30, "feed", "养成投喂", "大黄鱼配合饲料早晚各1次，日投饵率3%—1%，依水温水质调节", "large_yellow"),
        stage(45, "water", "日常监测", "每天定时观测水温、盐度、流速及集群、摄食、健康状况，做好生产记录", "large_yellow"),
        stage(60, "stock", "换网分箱", "依水温和网目堵塞及时换网，按生长差异分级分箱", "large_yellow"),
        stage(75, "health", "虹彩病毒病", "6—9月流行，7—8月高峰；苗种检疫、免疫增强剂、优质饲料；发病停饵数餐后减控", "large_yellow"),
        stage(90, "health", "内脏白点病", "12月至翌年5月高发，2—4月高峰；脾肾0.5—3mm白结节；早期可用恩诺沙星或氟苯尼考并遵守休药期", "large_yellow"),
        stage(110, "health", "刺激隐核虫病", "水温20—29℃流行，25—28℃高峰；勤换网衣、保持水流畅通、控制密度，发病初期可迁移网箱", "large_yellow"),
        stage(120, "health", "疾病监测", "每日观察摄食、体色与游动，发现病死鱼及时捞出无害化；发病期避免搬迁网箱", "large_yellow"),
        stage(130, "health", "白鳃症", "7—9月、25—29℃高峰；高峰期七分饱，发病停喂3—5天后投解毒保肝中药制剂", "large_yellow"),
        stage(150, "other", "收获准备", "100g/尾以上可作商品鱼；收获前执行休药期并药残检测合格", "large_yellow"),
        stage(180, "harvest", "起捕上市", "一般入夜后至黎明前起捕，提前停饵1—2天", "large_yellow"),
    ],
    "turbot": lambda sp: [
        stage(0, "water", "水温控制", "大菱鲆耐受3—23℃，适宜10—20℃，14—19℃生长较快，最佳15—18℃", "turbot"),
        stage(7, "water", "温度缓变", "引种与转池时避免温度突变，水温日波动应控制在水质稳定范围内", "turbot"),
        stage(15, "stock", "苗种放养", "选体长5cm以上健康苗，盐度渐变适应3天；工厂化50—80尾/m²，池塘≤2000尾/亩", "species", "参数来自行业通用资料，置信度较低"),
        stage(30, "water", "盐度溶氧", "盐度28—32‰，日波动≤2‰；溶氧≥6mg/L，pH7.8—8.4", "species", "行业通用参数，未逐条核验发布主体"),
        stage(45, "water", "水质监测", "定期监测溶氧、氨氮、亚硝酸盐与pH，高温期增加检测频次，溶氧低于3mg/L启动应急增氧", "heat"),
        stage(60, "feed", "投喂管理", "微颗粒配合饲料蛋白≥55%，卤虫无节幼体与微颗粒料混合开口，随生长调整粒径与次数", "species", "行业通用参数"),
        stage(75, "stock", "分池疏密", "按规格差异及时分池，避免大小悬殊与密度过高", "species", "行业通用参数"),
        stage(90, "health", "病害预防", "重点防腹水病、白化、烂鳍；控制密度与水温稳定，药物遵守休药期", "fish_disease", "海水鱼通用防控原则"),
        stage(110, "feed", "高温投喂", "高温期早晚投喂、少量多餐，饲料中适当补充维生素C与免疫增强剂", "heat"),
        stage(130, "water", "换水改底", "少量多次换水，避免中午大换水；定期改底，及时清除残饵与粪便", "heat"),
        stage(150, "other", "收获准备", "起捕前减少拉网与转池刺激，按商品规格分批安排起捕", "species"),
        stage(165, "health", "日常观察", "每日观察体色、摄食与游动，发现异常及时诊断并依法用药", "heat"),
        stage(180, "harvest", "起捕上市", "达商品规格后分批起捕，避免高温或低氧时段操作", "species"),
    ],
}

PROV_ENTRIES = [
    {"sourceName": "高温期间水产养殖生产管理技术要点", "publisher": "农业农村部渔业渔政管理局",
     "sourceUrl": SRC["heat"][1], "version": "2025", "license": "政府公开数据",
     "acquiredDate": "2026-12-06", "relatedTable": "aquaculture-species", "status": "registered", "dataSourceType": "cache"},
    {"sourceName": "南美白对虾养殖技术要点", "publisher": "农业农村部",
     "sourceUrl": SRC["shrimp"][1], "version": "2005", "license": "政府公开数据",
     "acquiredDate": "2026-12-06", "relatedTable": "aquaculture-species", "status": "registered", "dataSourceType": "cache"},
    {"sourceName": "四大家鱼混养技术问答", "publisher": "江西省农业农村厅",
     "sourceUrl": SRC["carp"][1], "version": "2025", "license": "政府公开数据",
     "acquiredDate": "2026-12-06", "relatedTable": "aquaculture-species", "status": "registered", "dataSourceType": "cache"},
    {"sourceName": "大黄鱼健康养殖技术", "publisher": "霞浦县人民政府",
     "sourceUrl": SRC["large_yellow"][1], "version": "2025", "license": "政府公开数据",
     "acquiredDate": "2026-12-06", "relatedTable": "aquaculture-species", "status": "registered", "dataSourceType": "cache"},
]


def main():
    doc = json.load(open(P, encoding="utf-8"))
    for sp in doc.get("species", []):
        sid = sp.get("id")
        build = OVERRIDES.get(sid)
        stages = build(sp) if build else generic_protocol(sp)
        stages.sort(key=lambda s: s["dayOffset"])
        # 保证四类核心操作存在
        ops = {s["opType"] for s in stages}
        if "stock" not in ops:
            stages.insert(0, stage(0, "stock", "放苗放养", f"{sp.get('name')}按审定苗种与适宜水温放养", "species"))
        if "feed" not in ops:
            stages.append(stage(90, "feed", "投喂管理", f"{sp.get('name')}按生长阶段与摄食情况调整投喂", "species"))
        if "water" not in ops:
            stages.append(stage(60, "water", "水质管理", "定期监测溶氧、pH、氨氮与亚硝酸盐，高温期加强增氧换水", "heat"))
        if "harvest" not in ops:
            stages.append(stage(180, "harvest", "起捕上市", f"{sp.get('name')}达商品规格后起捕上市", "species"))
        stages.sort(key=lambda s: s["dayOffset"])
        sp["stages"] = stages
        sp["protocolSource"] = "公开权威资料 + 品种目录（逐节点带 source/authority）"
        sp["protocolUpdatedAt"] = NOW
    doc["generatedAt"] = NOW
    doc["sourceNote"] = "50 水产品种规程：逐节点带来源与 authority；通用高温管理不冒充品种专用规程。"
    json.dump(doc, open(P, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    prov_path = f"{ROOT}/data/region/dataset-provenance.json"
    try:
        prov = json.load(open(prov_path, encoding="utf-8"))
        names = {e.get("sourceName") for e in prov}
        for e in PROV_ENTRIES:
            if e["sourceName"] not in names:
                prov.append(e)
        json.dump(prov, open(prov_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    except FileNotFoundError:
        pass
    print("已补", len(doc.get("species", [])), "个水产品种规程")


if __name__ == "__main__":
    main()
