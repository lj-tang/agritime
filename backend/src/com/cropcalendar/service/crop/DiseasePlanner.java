package com.cropcalendar.service.crop;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * F02 打药排期纯逻辑（无网络、无副作用、可单测）。
 *
 * 只补主线 /api/disease/plan 缺的两件事：
 *   ① 天气打分选日：扫描诊断后若干天预报，雨/风/温度各打分，选最高分日打药；
 *   ② 多采收节点后移：所有早于「最早可采收日」的采收节点，统一后移。
 *
 * 设计约束：跟随主线 spray-rules.json 的现有结构（rules + notes），
 * 不另起一套配置。天气阈值若 rules 里带 bestWeather 则以它为准，否则用内置默认。
 * 本类不改任何主线接口形状 —— 返回的是新增字段，老字段一律由 DiseaseHandler 原样透传。
 */
public final class DiseasePlanner {

    private DiseasePlanner() {
    }

    private static final double DEFAULT_RAIN_MAX_MM = 2;
    private static final double DEFAULT_WIND_MAX_MS = 4;
    private static final double DEFAULT_TEMP_MIN = 10;
    private static final double DEFAULT_TEMP_MAX = 30;

    /**
     * 从未来几天预报里选最适合打药的一天。
     *
     * 打分：雨量≤阈值 +40，风力≤阈值 +20，温度在区间内 +40，满分 100。
     * 平分时取日期更早的一天；某字段缺失则那一项不计分（不加分也不扣分）。
     *
     * @param forecastObj 预报数组 [{date:'yyyy-MM-dd', rainMm, windMs, tempC}, ...]
     * @param rules       spray-rules.json 的 rules（可含 bestWeather）
     * @param fallbackDate 没有有效预报时对外说明的原始数据
     * @return {date, score, reasons, ranked, fallbackDate}；无有效预报返回 null
     */
    @SuppressWarnings("unchecked")
    public static Map<String, Object> pickSprayDate(Object forecastObj, Map<String, Object> rules, String fallbackDate) {
        List<?> forecast = forecastObj instanceof List<?> l ? l : List.of();
        double rainMax = DEFAULT_RAIN_MAX_MM;
        double windMax = DEFAULT_WIND_MAX_MS;
        double tempMin = DEFAULT_TEMP_MIN;
        double tempMax = DEFAULT_TEMP_MAX;
        if (rules != null && rules.get("bestWeather") instanceof Map<?, ?> bw) {
            rainMax = num(bw.get("rainMaxMm"), rainMax);
            windMax = num(bw.get("windMaxMs"), windMax);
            Object tr = bw.get("tempRangeC");
            if (tr instanceof List<?> tl && tl.size() >= 2) {
                tempMin = num(tl.get(0), tempMin);
                tempMax = num(tl.get(1), tempMax);
            }
        }
        final double rMax = rainMax, wMax = windMax, tMin = tempMin, tMax = tempMax;

        List<Map<String, Object>> ranked = new ArrayList<>();
        for (Object o : forecast) {
            if (!(o instanceof Map<?, ?> m)) continue;
            String date = str(m.get("date"));
            if (date.isBlank()) continue;
            double rain = numOrNaN(m.get("rainMm"));
            double wind = numOrNaN(m.get("windMs"));
            double temp = numOrNaN(m.get("tempC"));
            int score = 0;
            List<String> reasons = new ArrayList<>();
            if (!Double.isNaN(rain) && rain <= rMax) {
                score += 40;
                reasons.add("雨量≤" + rMax + "mm");
            }
            if (!Double.isNaN(wind) && wind <= wMax) {
                score += 20;
                reasons.add("风力≤" + wMax + "m/s");
            }
            if (!Double.isNaN(temp) && temp >= tMin && temp <= tMax) {
                score += 40;
                reasons.add("温度在适宜区间");
            }
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("date", date);
            row.put("score", score);
            row.put("reasons", reasons);
            ranked.add(row);
        }
        if (ranked.isEmpty()) return null;

        Map<String, Object> best = ranked.get(0);
        for (Map<String, Object> row : ranked) {
            int s = intOf(row.get("score"));
            int bs = intOf(best.get("score"));
            String sd = str(row.get("date"));
            String bd = str(best.get("date"));
            if (s > bs || (s == bs && sd.compareTo(bd) < 0)) best = row;
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("date", best.get("date"));
        out.put("score", best.get("score"));
        out.put("reasons", best.get("reasons"));
        out.put("ranked", ranked);
        out.put("fallbackDate", fallbackDate == null ? "" : fallbackDate);
        return out;
    }

    /**
     * 把早于最早可采收日的采收节点统一后移到该日。
     *
     * @param harvestDatesObj 原计划的采收日数组（字符串）
     * @param earliestRaw     最早可采收日 yyyy-MM-dd
     * @return {earliestHarvest, checkedCount, shifts:[{originalDate,newDate,days}]}
     */
    public static Map<String, Object> shiftHarvestDates(Object harvestDatesObj, String earliestRaw) {
        List<?> dates = harvestDatesObj instanceof List<?> l ? l : List.of();
        LocalDate earliest = parse(earliestRaw);
        List<Map<String, Object>> shifts = new ArrayList<>();
        if (earliest != null) {
            for (Object o : dates) {
                String d = str(o);
                LocalDate ld = parse(d);
                if (ld != null && ld.isBefore(earliest)) {
                    Map<String, Object> s = new LinkedHashMap<>();
                    s.put("originalDate", d);
                    s.put("newDate", earliest.toString());
                    s.put("days", (int) java.time.temporal.ChronoUnit.DAYS.between(ld, earliest));
                    shifts.add(s);
                }
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("earliestHarvest", earliest == null ? "" : earliest.toString());
        out.put("checkedCount", dates.size());
        out.put("shifts", shifts);
        return out;
    }

    private static LocalDate parse(String s) {
        if (s == null || s.isBlank()) return null;
        try {
            return LocalDate.parse(s.trim());
        } catch (Exception e) {
            return null;
        }
    }

    private static double numOrNaN(Object o) {
        if (o instanceof Number n) return n.doubleValue();
        if (o == null) return Double.NaN;
        try {
            return Double.parseDouble(String.valueOf(o).trim());
        } catch (Exception e) {
            return Double.NaN;
        }
    }

    private static double num(Object o, double def) {
        double v = numOrNaN(o);
        return Double.isNaN(v) ? def : v;
    }

    private static int intOf(Object o) {
        if (o instanceof Number n) return n.intValue();
        try {
            return Integer.parseInt(String.valueOf(o));
        } catch (Exception e) {
            return 0;
        }
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o).trim();
    }
}
