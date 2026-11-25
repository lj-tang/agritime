package com.cropcalendar.service.crop;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * F07 历史记录筛选分页回归：纯计算，跟随主线 *Test 的 main() 风格。
 */
public class HistoryQueryTest {

    private static int checks = 0;

    public static void main(String[] args) {
        List<Map<String, Object>> all = new ArrayList<>();
        all.add(rec("p1", "水稻", "2026-04-01", "rice", "plant"));
        all.add(rec("p1", "水稻", "2026-05-10", "rice", "harvest"));
        all.add(rec("p2", "番茄", "2026-06-01", "tomato", "plant"));
        all.add(rec("p1", "玉米", "2025-04-20", "corn", "plant"));

        // 全量：按日期倒序
        Map<String, Object> r0 = HistoryQuery.query(all, null, null, null, null, null, 1, 20);
        eq(4, r0.get("total"), "全量 4 条");
        eq(4, ((List<?>) r0.get("items")).size(), "20 条快取装得下");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> items0 = (List<Map<String, Object>>) r0.get("items");
        eq("2026-06-01", items0.get(0).get("sowDate"), "最新日期在前");

        // 按 plotId
        eq(3, HistoryQuery.query(all, "p1", null, null, null, null, 1, 20).get("total"), "p1 有三条");
        // 按作物（模糊）
        eq(2, HistoryQuery.query(all, null, "水稻", null, null, null, 1, 20).get("total"), "水稻两条");
        eq(1, HistoryQuery.query(all, null, "tom", null, null, null, 1, 20).get("total"), "cropId 模糊命中番茄");
        // 日期区间（对 sowDate）
        eq(3, HistoryQuery.query(all, null, null, "2026-01-01", "2026-12-31", null, 1, 20).get("total"), "2026 年三条");
        // opType
        eq(3, HistoryQuery.query(all, null, null, null, null, "plant", 1, 20).get("total"), "plant 三条");
        // 组合：p1 + plant
        eq(2, HistoryQuery.query(all, "p1", null, null, null, "plant", 1, 20).get("total"), "p1 的 plant 两条");

        // 分页：size=2，第 2 页
        Map<String, Object> p2 = HistoryQuery.query(all, null, null, null, null, null, 2, 2);
        eq(4, p2.get("total"), "total 是过滤后总数");
        eq(2, p2.get("pages"), "共 2 页");
        eq(2, ((List<?>) p2.get("items")).size(), "第 2 页两条");
        Map<String, Object> p3 = HistoryQuery.query(all, null, null, null, null, null, 3, 2);
        eq(0, ((List<?>) p3.get("items")).size(), "越界页返回空不崩");

        // size 上限 + 默认值 + 脏参数
        eq(100, HistoryQuery.query(all, null, null, null, null, null, 1, 999).get("size"), "size 上限 100");
        eq(20, HistoryQuery.query(all, null, null, null, null, null, 0, 0).get("size"), "非法分页回落默认");
        eq(1, HistoryQuery.query(all, null, null, null, null, null, -1, 20).get("page"), "page 从 1 起");
        eq(0, HistoryQuery.query(null, null, null, null, null, null, 1, 20).get("total"), "null 输入不崩");

        System.out.println("HistoryQueryTest OK: " + checks + " checks");
    }

    private static Map<String, Object> rec(String plotId, String crop, String sowDate, String cropId, String opType) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("plotId", plotId);
        m.put("cropName", crop);
        m.put("cropId", cropId);
        m.put("sowDate", sowDate);
        m.put("opType", opType);
        return m;
    }

    private static void check(boolean ok, String msg) {
        checks++;
        if (!ok) throw new AssertionError("断言失败：" + msg);
    }

    private static void eq(Object expected, Object actual, String msg) {
        checks++;
        if (expected instanceof Number && actual instanceof Number) {
            double a = ((Number) expected).doubleValue();
            double b = ((Number) actual).doubleValue();
            if (Double.compare(a, b) != 0) throw new AssertionError(msg + "：期望 " + expected + "，实际 " + actual);
            return;
        }
        if (!String.valueOf(expected).equals(String.valueOf(actual))) {
            throw new AssertionError(msg + "：期望 " + expected + "，实际 " + actual);
        }
    }
}
