package com.cropcalendar.service.crop;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * F02 打药排期回归：天气打分选日 + 多采收节点后移。
 * 纯计算，不依赖网络与文件；跟随主线 *Test 的 main() 风格。
 */
public class DiseasePlannerTest {

    private static int checks = 0;

    public static void main(String[] args) {
        // ---- 天气打分：雨≤2mm +40，风≤4m/s +20，温度 10~30 +40 ----
        List<Object> forecast = new ArrayList<>();
        forecast.add(day("2026-11-26", 8, 2, 20));   // 雨超标：60 分
        forecast.add(day("2026-11-27", 0, 1, 22));   // 全达标：100 分
        forecast.add(day("2026-11-28", 1, 6, 25));   // 风超标：80 分
        Map<String, Object> pick = DiseasePlanner.pickSprayDate(forecast, null, "2026-11-26");
        eq("2026-11-27", pick.get("date"), "应选全达标的 11-27");
        eq(100, pick.get("score"), "满分 100");

        // 平分取更早：两天都满分，选日期靠前的
        List<Object> tie = new ArrayList<>();
        tie.add(day("2026-11-29", 0, 0, 20));
        tie.add(day("2026-11-27", 0, 0, 20));
        eq("2026-11-27", DiseasePlanner.pickSprayDate(tie, null, "").get("date"), "平分取更早");

        // 阈值可由 rules.bestWeather 覆盖
        Map<String, Object> rules = new LinkedHashMap<>();
        Map<String, Object> bw = new LinkedHashMap<>();
        bw.put("rainMaxMm", 0.5);
        bw.put("windMaxMs", 1);
        bw.put("tempRangeC", List.of(15, 25));
        rules.put("bestWeather", bw);
        List<Object> strict = new ArrayList<>();
        strict.add(day("2026-12-01", 1, 1, 20));   // 雨 1mm 超 0.5：60 分
        strict.add(day("2026-12-02", 0, 0, 10));   // 温 10 不在 15~25：60 分
        strict.add(day("2026-12-03", 0, 0, 20));   // 全达标：100 分
        eq("2026-12-03", DiseasePlanner.pickSprayDate(strict, rules, "").get("date"), "自定义阈值生效");

        // 缺字段的项不计分，也不报错
        List<Object> missing = new ArrayList<>();
        Map<String, Object> half = new LinkedHashMap<>();
        half.put("date", "2026-12-05");
        half.put("rainMm", 0);
        missing.add(half);
        eq(40, DiseasePlanner.pickSprayDate(missing, null, "").get("score"), "只有雨量项得 40 分");

        // 空预报返回 null（老调用照常按诊断日排药）
        check(DiseasePlanner.pickSprayDate(List.of(), null, "") == null, "空预报返回 null");
        check(DiseasePlanner.pickSprayDate(null, null, "") == null, "null 预报返回 null");

        // ---- 多采收节点后移 ----
        List<Object> harvests = List.of("2026-12-01", "2026-12-04", "2026-12-10");
        Map<String, Object> shifts = DiseasePlanner.shiftHarvestDates(harvests, "2026-12-08");
        eq(3, shifts.get("checkedCount"), "三个采收日都检查");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> rows = (List<Map<String, Object>>) shifts.get("shifts");
        eq(2, rows.size(), "两个早于 12-08 的节点需要后移");
        eq("2026-12-01", rows.get(0).get("originalDate"), "第一个原日期");
        eq("2026-12-08", rows.get(0).get("newDate"), "后移到最早可采收日");
        eq(7, rows.get(0).get("days"), "后移 7 天");
        eq("2026-12-04", rows.get(1).get("originalDate"), "第二个原日期");
        eq(4, rows.get(1).get("days"), "后移 4 天");

        // 全部不早于 earliest：无需后移
        eq(0, ((List<?>) DiseasePlanner.shiftHarvestDates(
                List.of("2026-12-10", "2026-12-12"), "2026-12-08").get("shifts")).size(),
                "没有早于最早采收日的节点");
        // 空输入不崩
        eq(0, ((List<?>) DiseasePlanner.shiftHarvestDates(null, null).get("shifts")).size(), "空输入返回空后移");

        System.out.println("DiseasePlannerTest OK: " + checks + " checks");
    }

    private static Map<String, Object> day(String date, double rain, double wind, double temp) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("date", date);
        m.put("rainMm", rain);
        m.put("windMs", wind);
        m.put("tempC", temp);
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
            if (Double.compare(a, b) != 0) {
                throw new AssertionError(msg + "：期望 " + expected + "，实际 " + actual);
            }
            return;
        }
        if (!String.valueOf(expected).equals(String.valueOf(actual))) {
            throw new AssertionError(msg + "：期望 " + expected + "，实际 " + actual);
        }
    }
}
