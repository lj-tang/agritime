# -*- coding: utf-8 -*-
"""补充手动核实来源的 3 作物：山药、桃、烟草。"""
import json
import os
import shutil
import sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
P = os.path.join(ROOT, 'backend/crop-protocols.json')
BAK = os.path.join(ROOT, '.tmp/crop-protocols.bak14.json')
os.makedirs(os.path.dirname(BAK), exist_ok=True)
shutil.copyfile(P, BAK)
d = json.load(open(P, encoding='utf-8'))

U_YS = 'http://www.gongcheng.gov.cn/zfxxgk/fdzdgknr/jcxxgk/snfw/njtg/t27363961.shtml'
U_TAO = 'http://www.ahnw.cn/nwkx/Content/2cbae0e3-e285-4f14-bdb5-ff5faf3020b7'
U_TOB = 'http://ah.tobacco.gov.cn/wnyy/yyfw/schdd/webinfo/2024/12/1723101647619785.htm'
S_YS = '恭城瑶族自治县人民政府/全国农技推广《2026年全国山药生产技术指导意见》(2026-03-19)'
S_TAO = '安徽农网/全国农技推广《2026年春夏季桃科学施肥指导意见》(2026-03-27)'
S_TOB = '安徽省烟草专卖局《2025年度施肥指导意见》(2024-12-11)'
URL = {S_YS: U_YS, S_TAO: U_TAO, S_TOB: U_TOB}


def N(off, op, title, desc, src):
    return {'dayOffset': off, 'opType': op, 'title': title,
            'desc': desc + '〔依据：' + src + '〕',
            'authority': {'source': src, 'url': URL[src], 'level': 'government-official'}}


yam = [
    N(0, 'other', '轮作整地', '选地势较高、土层深厚、疏松肥沃、排灌便利的沙壤土或两合土；前茬不宜甘薯、马铃薯等根茎类作物，忌连作，轮作周期8—10年', S_YS),
    N(5, 'sowing', '种薯处理', '选无病斑、无破损、非畸形、无霉变健康薯段、芦头或种苗；提倡脱毒组培或零余子扩繁；播前药剂包衣或浸种并晾晒3—5天', S_YS),
    N(15, 'sowing', '适期播种', '3月中下旬至4月中下旬，耕作层地温稳定10℃以上时播种', S_YS),
    N(18, 'sowing', '栽培密度', '粉垄栽培3000—5000株/亩，沟距60—90厘米、沟深约140厘米；打孔栽培5000—8000穴/亩，行距40—70厘米、孔距16—20厘米、孔径7—9厘米、孔深100—150厘米；铁棍山药等细长型8000—10000株/亩', S_YS),
    N(25, 'sowing', '覆土覆膜', '播种后覆土5—8厘米，气温较低时覆盖透明地膜促出苗；做好内外沟系排灌', S_YS),
    N(35, 'fertilize', '基肥', '翻耕前亩施腐熟农家肥2000—4000公斤或商品生物菌肥200—400公斤、配方缓控释复合肥40—50公斤', S_YS),
    N(60, 'fertilize', '追肥', '膨大初期亩施配方复合肥15—20公斤，或滴灌追施配方水溶肥6—10次、每次5—8公斤；膨大后期叶面喷0.2%磷酸二氢钾或中微量元素肥3—5次', S_YS),
    N(75, 'irrigation', '水分管理', '出苗期浇齐苗水，生长期小水勤浇，膨大期及时排涝，雨季雨止田干；采收前15—20天停止浇水', S_YS),
    N(90, 'other', '植株调整', '出苗后及时搭架引蔓，茎蔓上架后中耕除草；膨大期喷施生长调节剂控旺，整理秧蔓加固架材，收获前采收零余子留种', S_YS),
    N(110, 'pesticide', '病虫防治', '重点防线虫病、茎基腐病、炭疽病、疫病、根腐病；发病初期交替用咪鲜胺、苯甲·嘧菌酯，间隔7—10天喷防2—3次；虫害防蛴螬、地老虎、蓟马、斜纹夜蛾', S_YS),
    N(140, 'harvest', '采收', '霜降后依种植模式机械结合人工采挖；通风遮阴处晾晒1—2天，剔除病变及受损山药后入库，避免雨天操作', S_YS),
    N(150, 'other', '贮藏', '商品薯冷库温度2—5℃、湿度70%—85%；种薯地窖堆高不超过1米、堆距0.5米，或层铺5—6厘米湿沙；块状山药先35—38℃处理4昼夜再降至15—18℃', S_YS),
]

peach = [
    N(0, 'fertilize', '施肥原则', '旺长果园适当控氮、重钾补磷，增施钙镁与有机肥；花前补硼，硬核期追肥，防裂果流胶', S_TAO),
    N(5, 'fertilize', '萌芽前补肥', '萌芽前喷2—3次尿素，浓度依次3%、2%、1%，间隔5—7天，配施0.5%硼砂，并补钙镁铁锌硼', S_TAO),
    N(20, 'fertilize', '高产田用量', '亩产3000公斤以上：氮16—18公斤、磷10—12公斤、钾18—21公斤', S_TAO),
    N(25, 'fertilize', '中产田用量', '亩产1500—3000公斤：氮13—16公斤、磷7—10公斤、钾15—18公斤', S_TAO),
    N(30, 'fertilize', '低产田用量', '亩产1500公斤以下：氮8—10公斤、磷5—8公斤、钾10—13公斤', S_TAO),
    N(45, 'fertilize', '幼果期追肥', '中早熟品种5月中旬至6月中旬幼果期施1次，占总氮30%、总磷30%、总钾20%', S_TAO),
    N(60, 'fertilize', '膨大期追肥', '6月中旬至7月上旬施1—2次，占总氮40%、总磷30%、总钾45%；晚熟品种6月后2—3次，氮20—30%、磷20—30%、钾30—40%', S_TAO),
    N(90, 'fertilize', '采后追肥', '采收后施1次，占总氮30%、总磷40%、总钾35%，恢复树势', S_TAO),
    N(110, 'fertilize', '有机肥', '土壤有机质≥2%亩施腐熟堆肥2000—3000公斤；<2%亩施4000公斤以上；上一年秋季9月或采后尽早施', S_TAO),
    N(130, 'fertilize', '叶面肥', '萌芽后至7月中旬每7天1次，按2次尿素与1次0.3%—0.5%磷酸二氢钾顺序喷施，缺素症因缺补缺', S_TAO),
    N(150, 'fertilize', '水肥一体化', '亩产3000公斤以上氮12—13.5、磷7.5—9、钾13.5—16公斤；1500—3000公斤氮10—12、磷5—7.5、钾11—13.5公斤；分2—3次滴灌', S_TAO),
]

tobacco = [
    N(0, 'fertilize', '施肥原则', '2025年施氮水平与近3年持平；弱苗原因不是施氮不足，重点提升垄体质量、培土质量与根系发育，不盲目增肥', S_TOB),
    N(5, 'fertilize', '肥料配方', '2025年100%推广6-10-19配方颗粒状复混肥', S_TOB),
    N(10, 'fertilize', '中等肥力用量', '砂土云烟87/121复混肥≤235斤/亩、云烟97≤215斤/亩；壤土240/220斤/亩；粘土250/230斤/亩', S_TOB),
    N(15, 'fertilize', '饼肥', '全面施用50斤/亩腐熟饼肥；施用后含氮肥调整由各烟站按实际情况确定', S_TOB),
    N(20, 'fertilize', '硝酸钾追肥', '硝酸钾15斤/亩，100%预留作追肥，通过定根肥水及2次提苗肥水浇施', S_TOB),
    N(35, 'other', '品种分档', '云烟87、云烟121与云烟97按总氮水平分档：砂土14.5—15.5 vs 13.5—14.5斤/亩，壤土15.5—16.5 vs 14.5—15.5，粘土16.5—17.5 vs 15.5—16.5', S_TOB),
    N(50, 'other', '土壤分档', '按砂土、壤土、粘土分别确定复混肥用量；平整田、地势偏低田块由各站按表与实际调整', S_TOB),
    N(70, 'pesticide', '肥料管控', '控制农户私自使用市场肥料；对近几年施肥偏大的区域和农户重点管控', S_TOB),
    N(90, 'other', '培土促根', '2024年弱苗与大田前期雨水多、培土质量差、根系发育不良、肥料流失有关；2025年重点提升培土质量和根系发育', S_TOB),
    N(110, 'other', '过程跟踪', '对比跟踪购肥、移栽结束2个阶段；采烤中前期专项跟踪中棵烟比例', S_TOB),
    N(120, 'other', '配方申报', '一户涉及2个及以上品种或土壤类型时，1个品种或1种土壤类型填写1行；烟站12月18日前报技术中心', S_TOB),
]

targets = [('C056', '山药', yam), ('C061', '桃', peach), ('C016', '烟草', tobacco)]
for cid, name, nodes in targets:
    c = next((x for x in d['crops'] if x.get('cropId') == cid or x.get('name') == name), None)
    if c is None:
        raise SystemExit('missing ' + name)
    source_tags = {S_YS, S_TAO, S_TOB}
    if any(source in n.get('desc', '') for n in c['nodes'] for source in source_tags):
        print('skip', name, 'already injected')
        continue
    existing = {n.get('dayOffset') for n in c['nodes']}
    # 新节点 dayOffset 顺延到末尾之后，保持严格递增
    last = max(existing) if existing else -1
    added = []
    for n in nodes:
        last += 5
        nn = dict(n)
        nn['dayOffset'] = last
        added.append(nn)
    c['nodes'].extend(added)
    c['nodes'].sort(key=lambda n: n['dayOffset'])
    print('injected', name, len(added))

json.dump(d, open(P, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('saved')
