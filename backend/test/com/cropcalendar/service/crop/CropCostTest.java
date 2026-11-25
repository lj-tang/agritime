package com.cropcalendar.service.crop;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * F04 收支账与保本价回归：纯计算，跟随主线 *Test 的 main() 风格。
 */
public class CropCostTest {

    private static int checks = 0;

    public static void main(String[] args) {
        // ---- 八项全填 ----
        Map<String, Object> costs = full();
        Map<String, Object> r = CropCost.calc(costs, 600, 3, "2026-11-20", null);
        // 成本 = 100+80+60+40+30+50+120+200 = 680
        eq(680.0, r.get("filledCostPerMu"), "八项成本合计 680");
        eq(0, ((List<?>) r.get("unfilledKeys")).size(), "全填没有缺项");
        eq(1800.0, r.get("revenuePerMu"), "600kg × 3元 = 1800");
        eq(1120.0, r.get("netProfitPerMu"), "1800 − 680 = 1120");
        // 保本价 = 680 / 600 / 2 = 0.5667 → 0.57
        eq(0.57, r.get("breakEvenPerJin"), "保本价按斤 0.57");
        eq(2.0, r.get("kgToJin"), "默认 1kg=2斤");
        eq("2026-11-20", r.get("priceDate"), "价格日期原样回传");

        // ---- 缺项标未填，不计入已填成本 ----
        Map<String, Object> partial = new LinkedHashMap<>();
        partial.put("seed", 100);
        partial.put("labor", 120);
        Map<String, Object> p = CropCost.calc(partial, 500, 2, null, null);
        eq(220.0, p.get("filledCostPerMu"), "只汇总已填两项");
        eq(6, ((List<?>) p.get("unfilledKeys")).size(), "缺六项");
        check(((List<?>) p.get("unfilledLabels")).contains("基肥"), "缺项带中文标签");
        eq(null, p.get("priceDate"), "没传价格日期返回 null");

        // ---- 产量 / 价格为 0 不崩 ----
        Map<String, Object> z1 = CropCost.calc(costs, 0, 3, "", null);
        eq(false, z1.get("breakEvenAvailable"), "亩产 0 时保本价不可用");
        eq(null, z1.get("breakEvenPerJin"), "保本价 null 而不是 NaN");
        eq(-680.0, z1.get("netProfitPerMu"), "没收入净亏 680");
        Map<String, Object> z2 = CropCost.calc(costs, 600, 0, "", null);
        eq(0.0, z2.get("revenuePerMu"), "价格 0 收入 0");
        eq(true, z2.get("breakEvenAvailable"), "价格 0 不影响保本价计算");
        eq(0.57, z2.get("breakEvenPerJin"), "保本价仍按成本算");

        // ---- kgToJin 可覆盖 ----
        eq(1.13, CropCost.calc(costs, 600, 3, "", 1).get("breakEvenPerJin"), "1kg=1斤时保本价翻倍");

        // ---- 空 / 非法输入不崩 ----
        Map<String, Object> empty = CropCost.calc(null, null, null, null, null);
        eq(0.0, empty.get("filledCostPerMu"), "空成本不崩");
        eq(8, ((List<?>) empty.get("items")).size(), "八项都在，标未填");

        System.out.println("CropCostTest OK: " + checks + " checks");
    }

    private static Map<String, Object> full() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("seed", 100);
        m.put("baseFertilizer", 80);
        m.put("topDressing", 60);
        m.put("pesticide", 40);
        m.put("irrigation", 30);
        m.put("machinery", 50);
        m.put("labor", 120);
        m.put("rent", 200);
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
        if (expected == null ? actual != null : !String.valueOf(expected).equals(String.valueOf(actual))) {
            throw new AssertionError(msg + "：期望 " + expected + "，实际 " + actual);
        }
    }
}
