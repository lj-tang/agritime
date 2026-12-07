package com.cropcalendar.service.crop;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * F05 作业回填三统计回归：纯计算，跟随主线 *Test 的 main() 风格。
 */
public class WorkLogStatsTest {

    private static int checks = 0;

    public static void main(String[] args) {
        // 10 条：6 done（其中 4 避开坏天气）、3 delayed（其中 2 因雨）、1 无效
        List<Object> recs = new ArrayList<>();
        for (int i = 0; i < 6; i++) recs.add(rec("n" + i, "done", null, i < 4));
        recs.add(rec("d1", "delayed", "rain", false));
        recs.add(rec("d2", "delayed", "wind", false));
        recs.add(rec("d3", "delayed", "other", false));
        recs.add(rec("x1", "unknown", null, false));

        Map<String, Object> r = WorkLogStats.calc(recs);
        eq(9, r.get("sample"), "9 条有效（1 条无效不计）");
        eq(6, r.get("done"), "6 条完成");
        eq(3, r.get("delayed"), "3 条顺延");
        eq(2, r.get("delayedByWeather"), "2 条因天气顺延（rain/wind）");
        eq(4, r.get("avoidedBadWeather"), "4 条完成且避开坏天气");
        eq(0.667, r.get("planCompletionRate"), "完成率 6/9");
        eq(0.667, r.get("weatherDelayRatio"), "天气顺延占比 2/3");
        eq(0.667, r.get("avoidanceRate"), "避灾率 4/6");
        eq(true, r.get("lowSample"), "9 < 10 标样本较少");
        eq(1, r.get("invalid"), "1 条无效");

        // 满 10 条有效：不再标样本较少
        List<Object> ten = new ArrayList<>(recs);
        ten.add(rec("n6", "done", null, true));
        eq(false, WorkLogStats.calc(ten).get("lowSample"), "10 条有效不标少样本");

        // 边界：全空 / 无顺延 / 除数 0
        Map<String, Object> empty = WorkLogStats.calc(List.of());
        eq(0.0, empty.get("planCompletionRate"), "空记录完成率 0 不崩");
        eq(0.0, empty.get("weatherDelayRatio"), "无顺延时天气占比 0");
        eq(true, empty.get("lowSample"), "空记录标样本较少");
        List<Object> onlyDone = List.of(rec("a", "done", null, false));
        eq(0.0, WorkLogStats.calc(onlyDone).get("weatherDelayRatio"), "没有顺延不除零");
        eq(true, WorkLogStats.calc(null).get("lowSample"), "null 输入不崩");

        // 中文天气原因也识别
        eq(1, WorkLogStats.calc(List.of(rec("s", "skipped", null, false))).get("skipped"), "跳过三态应单独计数");
        eq(0, WorkLogStats.calc(List.of(rec("s", "skipped", null, false))).get("invalid"), "skipped 不应算无效");
        eq(1, WorkLogStats.calc(List.of(rec("r", "delayed", "大雨", false))).get("delayedByWeather"), "中文雨因识别");
        eq(0, WorkLogStats.calc(List.of(rec("r", "delayed", "忙", false))).get("delayedByWeather"), "非天气原因不识别");

        System.out.println("WorkLogStatsTest OK: " + checks + " checks");
    }

    private static Map<String, Object> rec(String id, String status, String reason, boolean avoided) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("nodeId", id);
        m.put("status", status);
        m.put("reason", reason);
        m.put("avoidedBadWeather", avoided);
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
