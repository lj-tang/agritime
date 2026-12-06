package com.cropcalendar.compute;

import com.cropcalendar.compute.ComputeStub.RawNode;
import com.cropcalendar.service.crop.Cultivation;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * 栽培方式因子测试。
 *
 * 背景：首页一直能选"大棚"，但 /api/timeline 从来没接收过这个参数，
 * 大棚地块拿到的仍是露地规程 —— 用户指出"地块选大棚也用露天规程，显然不合理"。
 * 本测试盯住三件事：
 *   1) plotType 能归一到 open/greenhouse/facility，不认识的不擅自当设施；
 *   2) 大棚与温室真是两套节点（不是同一份数据换个标签）；
 *   3) 没有专用规程的作物必须如实 fallback，不能冒充。
 */
public class CultivationModeTest {
    private static int passed = 0;
    private static int failed = 0;

    public static void main(String[] args) throws Exception {
        // ---- 1. 归一 ----
        ok(Cultivation.OPEN.equals(Cultivation.normalize(null)), "不传 plotType 应按露地处理");
        ok(Cultivation.OPEN.equals(Cultivation.normalize("dryland")), "旱地应归露地");
        ok(Cultivation.OPEN.equals(Cultivation.normalize("paddy")), "水田不并入设施");
        ok(Cultivation.GREENHOUSE.equals(Cultivation.normalize("greenhouse")), "大棚应归一为 greenhouse");
        ok(Cultivation.FACILITY.equals(Cultivation.normalize("facility")), "温室应归一为 facility");
        ok(Cultivation.OPEN.equals(Cultivation.normalize("未知棚型")), "未知棚型必须退回露地，不能猜");

        // ---- 2. 数据：大棚/温室各有一套，且内容不同 ----
        Path proto = Files.isReadable(Path.of("crop-protocols.json"))
                ? Path.of("crop-protocols.json") : Path.of("backend/crop-protocols.json");
        ok(Files.readString(proto, StandardCharsets.UTF_8).contains("\"modes\""),
                "规程表应含 modes 字段");
        List<RawNode> tomatoOpen = ComputeStub.protocolNodes("tomato", Cultivation.OPEN);
        List<RawNode> tomatoGh = ComputeStub.protocolNodes("tomato", Cultivation.GREENHOUSE);
        List<RawNode> tomatoFac = ComputeStub.protocolNodes("tomato", Cultivation.FACILITY);
        ok(tomatoOpen != null && tomatoOpen.size() >= 6, "番茄露地规程应存在");
        ok(tomatoGh != null && tomatoGh.size() >= 6, "番茄应有大棚专用规程");
        ok(tomatoFac != null && tomatoFac.size() >= 6, "番茄应有温室专用规程");
        ok(tomatoGh != null && tomatoFac != null
                && !descOf(tomatoGh, 45).equals(descOf(tomatoFac, 45)),
                "大棚与温室的温度管理描述不应是同一句话");

        // ---- 3. 编排：同一作物同一日期，选大棚必须换节点 ----
        List<RawNode> asOpen = ComputeStub.buildNodes("tomato", "2026-08-20", 35.07, Cultivation.OPEN);
        List<RawNode> asGh = ComputeStub.buildNodes("tomato", "2026-08-20", 35.07, Cultivation.GREENHOUSE);
        List<RawNode> asFac = ComputeStub.buildNodes("tomato", "2026-08-20", 35.07, Cultivation.FACILITY);
        ok(asGh.size() == tomatoGh.size(), "大棚排期应等于大棚节点集");
        ok(!asOpen.isEmpty() && asGh.size() != asOpen.size() || !descOf(asGh, 45).equals(descOf(asOpen, 45)),
                "选大棚必须真的换节点，不能只换标签");
        ok(!descOf(asGh, 45).equals(descOf(asOpen, 45)), "大棚节点描述不应与露地相同");
        ok(asFac.stream().anyMatch(n -> n.desc() != null && n.desc().contains("26—32")),
                "温室温度管理应含 26—32℃ 的原文参数");
        ok(asGh.stream().anyMatch(n -> n.desc() != null
                        && (n.desc().contains("多层覆盖") || n.desc().contains("大棚+中棚+小棚"))),
                "大棚温度管理应体现多层覆盖，而不是温室的保温被");

        // ---- 4. 无专用规程必须 fallback 且不冒充 ----
        ok(ComputeStub.modePlan("wheat_winter", Cultivation.GREENHOUSE) == null,
                "冬小麦没有大棚规程，应返回 null 而不是编一套");
        List<RawNode> wheatGh = ComputeStub.buildNodes("wheat_winter", "2026-10-08", 35.07, Cultivation.GREENHOUSE);
        List<RawNode> wheatOpen = ComputeStub.buildNodes("wheat_winter", "2026-10-08", 35.07, Cultivation.OPEN);
        ok(wheatGh.size() == wheatOpen.size(), "无专用规程时应回落到露地节点集");

        // ---- 5. 大棚茬口窗口：不套露地霜期，按棚内月份给推荐日 ----
        ComputeStub.ModePlan plan = ComputeStub.modePlan("tomato", Cultivation.FACILITY);
        ok(plan != null && plan.sowMonths().contains(8), "温室番茄茬口应含 8 月");
        Cultivation.Window w = Cultivation.windowFor(plan.sowMonths(), LocalDate.of(2026, 12, 5), plan.source());
        ok(w != null && LocalDate.parse(w.recommendedDate()).getYear() == 2027,
                "12 月查温室番茄，推荐日应顺延到次年茬口而不是报不可种");
        ok(w != null && w.recommendedDate().startsWith("2027-08"), "推荐日应落在 8 月茬口内："
                + (w == null ? "null" : w.recommendedDate()));

        // ---- 5b. 第二批棚栽作物：西瓜/甜瓜/芹菜/西葫芦也必须有专用茬口 ----
        String[][] batch2 = {{"watermelon", "西瓜"}, {"C071", "甜瓜"}, {"C024", "芹菜"}, {"C039", "西葫芦"}};
        for (String[] pair : batch2) {
            String id = pair[0];
            List<RawNode> open = ComputeStub.protocolNodes(id, Cultivation.OPEN);
            List<RawNode> gh = ComputeStub.protocolNodes(id, Cultivation.GREENHOUSE);
            List<RawNode> fac = ComputeStub.protocolNodes(id, Cultivation.FACILITY);
            ok(open != null && open.size() >= 6, pair[1] + " 露地规程应存在");
            ok(gh != null && gh.size() >= 6, pair[1] + " 应有大棚专用规程");
            ok(fac != null && fac.size() >= 5, pair[1] + " 应有温室专用规程");
            ok(!descOf(gh, 0).equals(descOf(open, 0)), pair[1] + " 大棚播种节点不应照抄露地");
            ok(!descOf(gh, 0).equals(descOf(fac, 0)), pair[1] + " 大棚与温室茬口不能是同一段话");
            ComputeStub.ModePlan p = ComputeStub.modePlan(id, Cultivation.GREENHOUSE);
            ok(p != null && !p.sowMonths().isEmpty(), pair[1] + " 大棚应给出棚内茬口月份");
        }
        ComputeStub.ModePlan wmGh = ComputeStub.modePlan("watermelon", Cultivation.GREENHOUSE);
        ComputeStub.ModePlan wmFac = ComputeStub.modePlan("watermelon", Cultivation.FACILITY);
        ok(wmGh != null && wmGh.sowMonths().contains(1), "西瓜大棚早春茬应含 1 月育苗");
        ok(wmFac != null && wmFac.sowMonths().contains(12), "西瓜温室应含 12 月育苗");
        Cultivation.Window wmWin = Cultivation.windowFor(wmGh.sowMonths(), LocalDate.of(2026, 12, 20), wmGh.source());
        ok(wmWin != null && wmWin.recommendedDate().startsWith("2027-01"),
                "12 月查西瓜大棚应顺延到次年 1 月茬口：" + (wmWin == null ? "null" : wmWin.recommendedDate()));

        // ---- 5c. 第三批：叶菜与豆类。大棚为主，温室只有豇豆登记 ----
        String[][] batch3 = {{"C042", "豇豆", "2"}, {"C023", "菠菜", "1"},
                {"C027", "韭菜", "1"}, {"C025", "生菜", "1"}};
        for (String[] row : batch3) {
            String id = row[0];
            List<RawNode> open = ComputeStub.protocolNodes(id, Cultivation.OPEN);
            List<RawNode> gh = ComputeStub.protocolNodes(id, Cultivation.GREENHOUSE);
            ok(open != null && open.size() >= 6, row[1] + " 露地规程应存在");
            ok(gh != null && gh.size() >= 5, row[1] + " 应有大棚专用规程");
            ok(!descOf(gh, 0).equals(descOf(open, 0)), row[1] + " 大棚播种节点不应照抄露地");
            ComputeStub.ModePlan p = ComputeStub.modePlan(id, Cultivation.GREENHOUSE);
            ok(p != null && !p.sowMonths().isEmpty(), row[1] + " 大棚应给出棚内茬口月份");
            if ("2".equals(row[2])) {
                List<RawNode> fac = ComputeStub.protocolNodes(id, Cultivation.FACILITY);
                ok(fac != null && fac.size() >= 5, row[1] + " 应有温室专用规程");
                ok(!descOf(gh, 0).equals(descOf(fac, 0)), row[1] + " 大棚与温室茬口不能是同一段话");
            } else {
                ok(ComputeStub.modePlan(id, Cultivation.FACILITY) == null,
                        row[1] + " 未登记温室规程时应返回 null，不能编一套");
            }
        }
        ComputeStub.ModePlan cowGh = ComputeStub.modePlan("C042", Cultivation.GREENHOUSE);
        ComputeStub.ModePlan cowFac = ComputeStub.modePlan("C042", Cultivation.FACILITY);
        ok(cowGh != null && cowGh.sowMonths().contains(2), "豇豆大棚春提早应含 2 月");
        ok(cowFac != null && cowFac.sowMonths().contains(9), "豇豆温室秋延后应含 9 月");
        Cultivation.Window chWin = Cultivation.windowFor(
                ComputeStub.modePlan("C027", Cultivation.GREENHOUSE).sowMonths(),
                LocalDate.of(2026, 12, 5), "韭菜育苗");
        ok(chWin != null && chWin.recommendedDate().startsWith("2027-03"),
                "12 月查大棚韭菜应顺延到次年 3 月育苗茬口：" + (chWin == null ? "null" : chWin.recommendedDate()));

        // ---- 5d. 第四批：苦瓜/丝瓜/莴笋/菜豆。莴笋只登记大棚，温室必须返回 null ----
        String[][] batch4 = {{"C038", "苦瓜", "2"}, {"C037", "丝瓜", "2"},
                {"C058", "莴笋", "1"}, {"C322", "菜豆", "2"}};
        for (String[] row : batch4) {
            String id = row[0];
            List<RawNode> open = ComputeStub.protocolNodes(id, Cultivation.OPEN);
            List<RawNode> gh = ComputeStub.protocolNodes(id, Cultivation.GREENHOUSE);
            ok(open != null && open.size() >= 6, row[1] + " 露地规程应存在");
            ok(gh != null && gh.size() >= 5, row[1] + " 应有大棚专用规程");
            ok(!descOf(gh, 0).equals(descOf(open, 0)), row[1] + " 大棚播种节点不应照抄露地");
            ComputeStub.ModePlan p = ComputeStub.modePlan(id, Cultivation.GREENHOUSE);
            ok(p != null && !p.sowMonths().isEmpty(), row[1] + " 大棚应给出棚内茬口月份");
            if ("2".equals(row[2])) {
                List<RawNode> fac = ComputeStub.protocolNodes(id, Cultivation.FACILITY);
                ok(fac != null && fac.size() >= 5, row[1] + " 应有温室专用规程");
                ok(!descOf(gh, 0).equals(descOf(fac, 0)), row[1] + " 大棚与温室茬口不能是同一段话");
            } else {
                ok(ComputeStub.modePlan(id, Cultivation.FACILITY) == null,
                        row[1] + " 未登记温室规程时应返回 null，不能编一套");
            }
        }
        ok(ComputeStub.modePlan("C038", Cultivation.GREENHOUSE).sowMonths().contains(2),
                "苦瓜大棚早春茬应含 2 月育苗");
        ok(ComputeStub.modePlan("C038", Cultivation.FACILITY).sowMonths().contains(9),
                "苦瓜温室秋冬茬应含 9 月播种");
        ok(ComputeStub.modePlan("C037", Cultivation.GREENHOUSE).sowMonths().contains(3),
                "丝瓜春大棚应含 3 月播种");
        ok(ComputeStub.modePlan("C037", Cultivation.FACILITY).sowMonths().contains(8),
                "丝瓜温室秋冬茬应含 8 月播种");
        ok(ComputeStub.modePlan("C058", Cultivation.GREENHOUSE).sowMonths().contains(9),
                "莴笋大棚越冬茬应含 9 月播种");
        ok(ComputeStub.modePlan("C322", Cultivation.FACILITY).sowMonths().contains(10),
                "菜豆温室冬春茬应含 10 月播种");
        Cultivation.Window wsWin = Cultivation.windowFor(
                ComputeStub.modePlan("C058", Cultivation.GREENHOUSE).sowMonths(),
                LocalDate.of(2026, 12, 5), "莴笋越冬茬");
        ok(wsWin != null && wsWin.recommendedDate().startsWith("2027-09"),
                "12 月查大棚莴笋应顺延到次年 9 月越冬茬口：" + (wsWin == null ? "null" : wsWin.recommendedDate()));

        // ---- 5e. 第五批：冬瓜/南瓜/花椰菜/甘蓝/紫甘蓝，每套 >=10 节点 ----
        String[][] batch5 = {{"C035", "冬瓜", "2"}, {"C036", "南瓜", "2"},
                {"C029", "花椰菜", "1"}, {"C048", "甘蓝", "1"}, {"C113", "紫甘蓝", "F"}};
        for (String[] row : batch5) {
            String id = row[0];
            List<RawNode> open = ComputeStub.protocolNodes(id, Cultivation.OPEN);
            ok(open != null && open.size() >= 6, row[1] + " 露地规程应存在");
            if ("F".equals(row[2])) {
                List<RawNode> facOnly = ComputeStub.protocolNodes(id, Cultivation.FACILITY);
                ok(facOnly != null && facOnly.size() >= 10, row[1] + " 应有不少于 10 节点的温室专用规程");
                ok(!descOf(facOnly, 0).equals(descOf(open, 0)), row[1] + " 温室播种节点不应照抄露地");
                ok(ComputeStub.modePlan(id, Cultivation.GREENHOUSE) == null,
                        row[1] + " 未登记大棚规程时应返回 null，不能编一套");
                continue;
            }
            List<RawNode> gh = ComputeStub.protocolNodes(id, Cultivation.GREENHOUSE);
            ok(gh != null && gh.size() >= 10, row[1] + " 应有不少于 10 节点的大棚专用规程");
            ok(!descOf(gh, 0).equals(descOf(open, 0)), row[1] + " 大棚播种节点不应照抄露地");
            ComputeStub.ModePlan p = ComputeStub.modePlan(id, Cultivation.GREENHOUSE);
            ok(p != null && !p.sowMonths().isEmpty(), row[1] + " 大棚应给出棚内茬口月份");
            if ("2".equals(row[2])) {
                List<RawNode> fac = ComputeStub.protocolNodes(id, Cultivation.FACILITY);
                ok(fac != null && fac.size() >= 10, row[1] + " 应有不少于 10 节点的温室专用规程");
                ok(!descOf(gh, 0).equals(descOf(fac, 0)), row[1] + " 大棚与温室茬口不能是同一段话");
            } else {
                ok(ComputeStub.modePlan(id, Cultivation.FACILITY) == null,
                        row[1] + " 未登记温室规程时应返回 null，不能编一套");
            }
        }
        ok(ComputeStub.modePlan("C035", Cultivation.GREENHOUSE).sowMonths().contains(1),
                "冬瓜大棚早春茬应含 1 月温室育苗");
        ok(ComputeStub.modePlan("C035", Cultivation.FACILITY).sowMonths().contains(9),
                "冬瓜温室越冬一大茬应含 9 月播种");
        ok(ComputeStub.modePlan("C036", Cultivation.FACILITY).sowMonths().contains(7),
                "南瓜日光温室秋冬茬应含 7 月播种");
        ok(ComputeStub.modePlan("C113", Cultivation.FACILITY).sowMonths().contains(1),
                "紫甘蓝保护地育苗应含 1 月");

        // ---- 5g. 第六批：大白菜/胡萝卜/娃娃菜 ----
        String[][] batch6 = {{"chinese_cabbage", "大白菜", "2"}, {"C052", "胡萝卜", "2"},
                {"C122", "娃娃菜", "1"}};
        for (String[] row : batch6) {
            String id = row[0];
            List<RawNode> open = ComputeStub.protocolNodes(id, Cultivation.OPEN);
            List<RawNode> gh = ComputeStub.protocolNodes(id, Cultivation.GREENHOUSE);
            ok(open != null && open.size() >= 6, row[1] + " 露地规程应存在");
            ok(gh != null && gh.size() >= 10, row[1] + " 应有不少于 10 节点的大棚专用规程");
            ok(!descOf(gh, 0).equals(descOf(open, 0)), row[1] + " 大棚播种节点不应照抄露地");
            if ("2".equals(row[2])) {
                List<RawNode> fac = ComputeStub.protocolNodes(id, Cultivation.FACILITY);
                ok(fac != null && fac.size() >= 10, row[1] + " 应有不少于 10 节点的温室专用规程");
                ok(!descOf(gh, 0).equals(descOf(fac, 0)), row[1] + " 大棚与温室茬口不能是同一段话");
            } else {
                ok(ComputeStub.modePlan(id, Cultivation.FACILITY) == null,
                        row[1] + " 未登记温室规程时应返回 null，不能编一套");
            }
        }
        ok(ComputeStub.modePlan("C052", Cultivation.FACILITY).sowMonths().contains(1),
                "胡萝卜日光温室早春茬应含 1 月播种");
        ok(ComputeStub.modePlan("C122", Cultivation.GREENHOUSE).sowMonths().contains(12),
                "娃娃菜大棚多层覆盖育苗应含 12 月");

        // ---- 5g2. 第七批：西兰花/菜心/秋葵/洋葱，均只登记大棚，温室不得编造 ----
        String[][] batch7 = {{"C030", "西兰花", "9"}, {"C115", "菜心", "2"},
                {"C119", "秋葵", "3"}, {"C046", "洋葱", "8"}};
        for (String[] row : batch7) {
            String id = row[0];
            List<RawNode> open = ComputeStub.protocolNodes(id, Cultivation.OPEN);
            List<RawNode> gh = ComputeStub.protocolNodes(id, Cultivation.GREENHOUSE);
            ok(open != null && open.size() >= 6, row[1] + " 露地规程应存在");
            ok(gh != null && gh.size() >= 10, row[1] + " 应有不少于 10 节点的大棚专用规程");
            ok(!descOf(gh, 0).equals(descOf(open, 0)), row[1] + " 大棚播种节点不应照抄露地");
            ok(ComputeStub.modePlan(id, Cultivation.FACILITY) == null,
                    row[1] + " 未登记温室规程时应返回 null，不能编一套");
            ComputeStub.ModePlan p = ComputeStub.modePlan(id, Cultivation.GREENHOUSE);
            ok(p != null && p.sowMonths().contains(Integer.parseInt(row[2])),
                    row[1] + " 大棚茬口应含 " + row[2] + " 月");
        }

        // ---- 5g3. 第八批：小白菜/空心菜/萝卜/蒜苗；萝卜双模式，蒜苗只有温室 ----
        ok(ComputeStub.protocolNodes("C022", Cultivation.GREENHOUSE).size() >= 10,
                "小白菜应有不少于 10 节点的大棚专用规程");
        ok(ComputeStub.modePlan("C022", Cultivation.FACILITY) == null,
                "小白菜未登记温室规程时应返回 null");
        ok(ComputeStub.modePlan("C022", Cultivation.GREENHOUSE).sowMonths().contains(8),
                "小白菜大棚秋冬茬应含 8 月");

        ok(ComputeStub.protocolNodes("C026", Cultivation.GREENHOUSE).size() >= 10,
                "空心菜应有不少于 10 节点的大棚专用规程");
        ok(ComputeStub.modePlan("C026", Cultivation.FACILITY) == null,
                "空心菜未登记温室规程时应返回 null");
        ok(ComputeStub.modePlan("C026", Cultivation.GREENHOUSE).sowMonths().contains(10),
                "空心菜大棚反季节应含 10 月");

        ok(ComputeStub.protocolNodes("radish", Cultivation.GREENHOUSE).size() >= 10,
                "萝卜应有不少于 10 节点的大棚专用规程");
        ok(ComputeStub.protocolNodes("radish", Cultivation.FACILITY).size() >= 10,
                "萝卜应有不少于 10 节点的温室专用规程");
        ok(ComputeStub.modePlan("radish", Cultivation.GREENHOUSE).sowMonths().contains(2),
                "萝卜大棚春萝卜应含 2 月");
        ok(ComputeStub.modePlan("radish", Cultivation.FACILITY).sowMonths().contains(1),
                "萝卜温室早春茬应含 1 月");
        ok(!descOf(ComputeStub.protocolNodes("radish", Cultivation.GREENHOUSE), 0)
                .equals(descOf(ComputeStub.protocolNodes("radish", Cultivation.FACILITY), 0)),
                "萝卜大棚与温室茬口不能是同一段话");

        ok(ComputeStub.protocolNodes("C028", Cultivation.FACILITY).size() >= 10,
                "蒜苗应有不少于 10 节点的温室专用规程");
        ok(ComputeStub.modePlan("C028", Cultivation.GREENHOUSE) == null,
                "蒜苗未登记大棚规程时应返回 null");
        ok(ComputeStub.modePlan("C028", Cultivation.FACILITY).sowMonths().contains(11),
                "蒜苗温室秋冬茬应含 11 月");

        // ---- 5g4. 第九批：苋菜/茼蒿/生姜/豌豆（豌豆双模式） ----
        ok(ComputeStub.protocolNodes("C049", Cultivation.GREENHOUSE).size() >= 10,
                "苋菜应有不少于 10 节点的大棚专用规程");
        ok(ComputeStub.modePlan("C049", Cultivation.FACILITY) == null,
                "苋菜未登记温室规程时应返回 null");
        ok(ComputeStub.modePlan("C049", Cultivation.GREENHOUSE).sowMonths().contains(2),
                "苋菜大棚早春茬应含 2 月");

        ok(ComputeStub.protocolNodes("C050", Cultivation.FACILITY).size() >= 10,
                "茼蒿应有不少于 10 节点的温室专用规程");
        ok(ComputeStub.modePlan("C050", Cultivation.GREENHOUSE) == null,
                "茼蒿未登记大棚规程时应返回 null");
        ok(ComputeStub.modePlan("C050", Cultivation.FACILITY).sowMonths().contains(12),
                "茼蒿温室茬应含 12 月");

        ok(ComputeStub.protocolNodes("C057", Cultivation.GREENHOUSE).size() >= 10,
                "生姜应有不少于 10 节点的大棚专用规程");
        ok(ComputeStub.modePlan("C057", Cultivation.FACILITY) == null,
                "生姜未登记温室规程时应返回 null");
        ok(ComputeStub.modePlan("C057", Cultivation.GREENHOUSE).sowMonths().contains(5),
                "生姜大棚秋延迟应含 5 月播种");

        ok(ComputeStub.protocolNodes("C043", Cultivation.GREENHOUSE).size() >= 10,
                "豌豆应有不少于 10 节点的大棚/遮阳网棚规程");
        ok(ComputeStub.protocolNodes("C043", Cultivation.FACILITY).size() >= 10,
                "豌豆应有不少于 10 节点的薄膜温室规程");
        ok(ComputeStub.modePlan("C043", Cultivation.GREENHOUSE).sowMonths().contains(8),
                "豌豆遮阳网棚秋播应含 8 月");
        ok(ComputeStub.modePlan("C043", Cultivation.FACILITY).sowMonths().contains(10),
                "豌豆薄膜温室冬播应含 10 月");
        ok(!descOf(ComputeStub.protocolNodes("C043", Cultivation.GREENHOUSE), 0)
                .equals(descOf(ComputeStub.protocolNodes("C043", Cultivation.FACILITY), 0)),
                "豌豆遮阳网棚与薄膜温室茬口不能是同一段话");

        // ---- 5g5. 第十批：豆角/大葱/马铃薯/红薯育苗/芥蓝保护地 ----
        ok(ComputeStub.protocolNodes("C041", Cultivation.GREENHOUSE).size() >= 10,
                "豆角应有不少于 10 节点的大棚专用规程");
        ok(ComputeStub.modePlan("C041", Cultivation.FACILITY) == null,
                "豆角未登记温室规程时应返回 null");
        ok(ComputeStub.modePlan("C041", Cultivation.GREENHOUSE).sowMonths().contains(3),
                "豆角大棚早春茬应含 3 月育苗");

        ok(ComputeStub.protocolNodes("C101", Cultivation.GREENHOUSE).size() >= 10,
                "大葱应有不少于 10 节点的大棚育苗规程");
        ok(ComputeStub.modePlan("C101", Cultivation.FACILITY) == null,
                "大葱未登记温室规程时应返回 null");
        ok(ComputeStub.modePlan("C101", Cultivation.GREENHOUSE).sowMonths().contains(3),
                "大葱大棚育苗应含 3 月");

        ok(ComputeStub.protocolNodes("potato", Cultivation.GREENHOUSE).size() >= 10,
                "马铃薯应有不少于 10 节点的大棚专用规程");
        ok(ComputeStub.modePlan("potato", Cultivation.FACILITY) == null,
                "马铃薯未登记温室规程时应返回 null");
        ok(ComputeStub.modePlan("potato", Cultivation.GREENHOUSE).sowMonths().contains(3),
                "马铃薯大棚早春茬应含 3 月播种");

        ok(ComputeStub.protocolNodes("C012", Cultivation.FACILITY).size() >= 10,
                "红薯应有不少于 10 节点的温室育苗规程");
        ok(ComputeStub.modePlan("C012", Cultivation.GREENHOUSE) == null,
                "红薯未登记大棚规程时应返回 null");
        ok(ComputeStub.modePlan("C012", Cultivation.FACILITY).sowMonths().contains(2),
                "红薯温室育苗应含 2 月");

        ok(ComputeStub.protocolNodes("C114", Cultivation.FACILITY).size() >= 10,
                "芥蓝应有不少于 10 节点的保护地规程");
        ok(ComputeStub.modePlan("C114", Cultivation.GREENHOUSE) == null,
                "芥蓝未登记大棚规程时应返回 null");
        ok(ComputeStub.modePlan("C114", Cultivation.FACILITY).sowMonths().contains(9),
                "芥蓝保护地秋茬应含 9 月");

        // ---- 5g6. 第十一批：芦笋/茭白/香椿/芋头，详细节点 >=15 ----
        String[][] batch11 = {{"C269", "芦笋", "greenhouse", "2"},
                {"C054", "茭白", "facility", "4"},
                {"C131", "香椿", "facility", "11"},
                {"C055", "芋头", "greenhouse", "3"}};
        for (String[] row : batch11) {
            List<RawNode> ns = ComputeStub.protocolNodes(row[0], row[2]);
            ok(ns != null && ns.size() >= 15, row[1] + " 应有不少于 15 节点的详细规程");
            ok(!ns.isEmpty() && ns.get(0).desc().contains("〔依据："), row[1] + " 节点应带依据");
            ok(ComputeStub.modePlan(row[0], row[2]).sowMonths()
                    .contains(Integer.parseInt(row[3])), row[1] + " 茬口月份应含 " + row[3]);
        }
        ok(ComputeStub.modePlan("C269", Cultivation.FACILITY) == null,
                "芦笋未登记温室规程时应返回 null");
        ok(ComputeStub.modePlan("C054", Cultivation.GREENHOUSE) == null,
                "茭白未登记大棚规程时应返回 null");
        ok(ComputeStub.modePlan("C131", Cultivation.GREENHOUSE) == null,
                "香椿未登记大棚规程时应返回 null");
        ok(ComputeStub.modePlan("C055", Cultivation.FACILITY) == null,
                "芋头未登记温室规程时应返回 null");

        // ---- 5f. 全表规程详细度：每套棚型节点 >=15、有出处、dayOffset 严格递增 ----
        int sets = 0;
        for (ComputeStub.ProtocolMeta meta : ComputeStub.protocolMetas()) {
            for (String mode : new String[]{Cultivation.GREENHOUSE, Cultivation.FACILITY}) {
                List<RawNode> ns = ComputeStub.protocolNodes(meta.cropId(), mode);
                if (ns == null) continue;
                sets++;
                ok(ns.size() >= 15, meta.name() + "/" + mode + " 节点数应 >=15（实际 " + ns.size() + "）");
                int last = -1;
                for (RawNode n : ns) {
                    ok(n.dayOffset() > last, meta.name() + "/" + mode + " dayOffset 未严格递增");
                    last = n.dayOffset();
                }
                ok(ns.stream().allMatch(n -> n.desc() != null && n.desc().contains("〔依据：")),
                        meta.name() + "/" + mode + " 每个节点都应带依据");
            }
        }
        ok(sets >= 66, "至少应有 66 套棚型节点集（实际 " + sets + "）");

        // ---- 6. 水稻大棚育秧：继承露地本田管理，只改育秧阶段 ----
        List<RawNode> riceGh = ComputeStub.buildNodes("rice", "2026-04-10", 45.0, Cultivation.GREENHOUSE);
        ok(descOf(riceGh, 0).contains("插秧日提前30—35天") || descOf(riceGh, 0).contains("30—35天"),
                "大棚水稻第 0 天应是倒推 30—35 天的育秧播期");
        ok(riceGh.stream().anyMatch(n -> n.opType().equals("harvest")),
                "大棚育秧后应保留本田的收获节点");

        System.out.println("CultivationModeTest: " + passed + " PASS / " + failed + " FAIL");
        if (failed > 0) System.exit(1);
    }

    private static String descOf(List<RawNode> nodes, int offset) {
        if (nodes == null) return "";
        for (RawNode n : nodes) {
            if (n.dayOffset() == offset) return n.desc() == null ? "" : n.desc();
        }
        return "";
    }

    private static void ok(boolean cond, String msg) {
        if (cond) passed++;
        else { failed++; System.err.println("FAIL: " + msg); }
    }
}
