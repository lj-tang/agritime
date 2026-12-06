package com.cropcalendar.service.crop;

import java.time.LocalDate;
import java.util.List;

/** 保护地茬口的大区因子测试：地区不同，茬口不能是同一套月份。 */
public class CultivationRegionTest {
    private static int passed = 0;
    private static int failed = 0;

    public static void main(String[] args) {
        ok("东北".equals(CultivationRegion.zoneOf(45.8, 126.5)), "哈尔滨应落东北大区");
        ok("华北".equals(CultivationRegion.zoneOf(39.9, 116.4)), "北京应落华北大区");
        ok("长江流域".equals(CultivationRegion.zoneOf(30.6, 114.3)), "武汉应落长江流域");
        ok("华南".equals(CultivationRegion.zoneOf(23.1, 113.3)), "广州应落华南大区");
        ok("境外".equals(CultivationRegion.zoneOf(48.8, 2.35)), "境外坐标不套中国大区");

        List<Integer> spring = List.of(2, 3);
        ok(CultivationRegion.monthsFor(spring, "华北").equals(spring), "华北沿用基准茬口");
        ok(CultivationRegion.monthsFor(spring, "东北").equals(List.of(3, 4)),
                "东北冬春茬应比基准顺延：实际 " + CultivationRegion.monthsFor(spring, "东北"));
        ok(CultivationRegion.monthsFor(spring, "华南").equals(List.of(1, 2)),
                "华南冬春茬应比基准提前：实际 " + CultivationRegion.monthsFor(spring, "华南"));
        ok(CultivationRegion.monthsFor(List.of(9, 10), "东北").equals(List.of(8, 9)),
                "东北秋冬茬应提前（初霜早）");
        ok(CultivationRegion.monthsFor(List.of(9, 10), "华南").equals(List.of(10, 11)),
                "华南秋冬茬应顺延");

        // 跨年茬口不能折成 1—12 月，也不能在环形移动时丢掉 12 月
        ok(CultivationRegion.monthsFor(List.of(12, 1), "东北").equals(List.of(1, 2)),
                "东北跨年茬口 12—1 应顺延为 1—2 月");
        ok(CultivationRegion.monthsFor(List.of(12, 1), "华南").equals(List.of(11, 12)),
                "华南跨年茬口 12—1 应提前为 11—12 月");
        ok(Cultivation.isWrap(List.of(12, 1)), "12—1 月应识别为跨年茬口");
        ok(!Cultivation.isWrap(List.of(1, 2, 3)), "1—3 月不是跨年茬口");
        ok("12—1 月".equals(Cultivation.monthsText(List.of(12, 1))),
                "跨年茬口文案应是 12—1 月，不能是 1—12 月");

        Cultivation.Window dec = Cultivation.windowFor(List.of(12, 1),
                LocalDate.of(2026, 12, 5), "test");
        ok(dec != null && dec.startDate().equals("2026-12-05")
                && dec.endDate().equals("2027-01-31"),
                "12 月查跨年茬口应落在当年 12 月至次年 1 月："
                        + (dec == null ? "null" : dec.startDate() + "~" + dec.endDate()));
        Cultivation.Window mar = Cultivation.windowFor(List.of(12, 1),
                LocalDate.of(2027, 3, 1), "test");
        ok(mar != null && mar.recommendedDate().startsWith("2027-12"),
                "3 月查跨年茬口应顺延到当年 12 月："
                        + (mar == null ? "null" : mar.recommendedDate()));

        ok("official-base".equals(CultivationRegion.basis("华北")), "华北基准是规程原文口径");
        ok("regional-estimate".equals(CultivationRegion.basis("东北")), "大区修正必须标成经验估算");
        ok(CultivationRegion.note("东北", spring).contains("经验估算"), "大区修正文案要说清不是当地规程");

        System.out.println("CultivationRegionTest: " + passed + " PASS / " + failed + " FAIL");
        if (failed > 0) System.exit(1);
    }

    private static void ok(boolean cond, String msg) {
        if (cond) passed++;
        else { failed++; System.err.println("FAIL: " + msg); }
    }
}
