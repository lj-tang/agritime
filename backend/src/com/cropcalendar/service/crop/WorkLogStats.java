package com.cropcalendar.service.crop;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * F05 作业回填与三统计：纯计算，不落库、可单测。
 *
 * 回填记录模型（前端传来）：
 *   { nodeId, status: done|delayed, reason: rain|wind|...|null,
 *     actualDate, plannedDate, avoidedBadWeather: bool }
 *
 * 三态口径：
 *   · done                      —— 按计划完成
 *   · delayed + rain/wind 类     —— 因天气顺延
 *   · delayed + 其他/无 reason   —— 非天气原因顺延
 *
 * 三统计：
 *   planCompletionRate  = done / 已回填样本
 *   weatherDelayRatio   = 天气顺延 / 所有顺延
 *   avoidanceRate       = 避开了坏天气的已完成 / 所有已完成
 *
 * 样本 < 10 标"样本较少"：比率仍算，但不宜当结论，前端据此显示弱提示。
 */
public final class WorkLogStats {

    private WorkLogStats() {
    }

    private static final int MIN_SAMPLE = 10;

    @SuppressWarnings("unchecked")
    public static Map<String, Object> calc(Object recordsObj) {
        List<?> records = recordsObj instanceof List<?> l ? l : List.of();
        int done = 0;
        int delayed = 0;
        int skipped = 0;
        int delayedByWeather = 0;
        int avoided = 0;
        int invalid = 0;

        for (Object o : records) {
            if (!(o instanceof Map<?, ?> m)) { invalid++; continue; }
            String status = str(m.get("status"));
            String reason = str(m.get("reason")).toLowerCase();
            boolean weather = isWeatherReason(reason);
            boolean avoidedBad = isTrue(m.get("avoidedBadWeather"));
            if ("done".equalsIgnoreCase(status)) {
                done++;
                if (avoidedBad) avoided++;
            } else if ("delayed".equalsIgnoreCase(status)) {
                delayed++;
                if (weather) delayedByWeather++;
            } else if ("skipped".equalsIgnoreCase(status)) {
                skipped++;
            } else {
                invalid++;
            }
        }

        int sample = done + delayed;
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("sample", sample);
        out.put("done", done);
        out.put("delayed", delayed);
        out.put("skipped", skipped);
        out.put("delayedByWeather", delayedByWeather);
        out.put("avoidedBadWeather", avoided);
        out.put("invalid", invalid);
        out.put("planCompletionRate", ratio(done, sample));
        out.put("weatherDelayRatio", ratio(delayedByWeather, delayed));
        out.put("avoidanceRate", ratio(avoided, done));
        out.put("lowSample", sample < MIN_SAMPLE);
        out.put("sampleHint", sample < MIN_SAMPLE
                ? "样本较少（已回填 " + sample + " 条，满 " + MIN_SAMPLE + " 条后比率更稳）"
                : "基于 " + sample + " 条回填记录");
        return out;
    }

    private static boolean isWeatherReason(String reason) {
        if (reason.isEmpty()) return false;
        return reason.contains("rain") || reason.contains("wind") || reason.contains("snow")
                || reason.contains("frost") || reason.contains("heat") || reason.contains("weather")
                || reason.contains("雨") || reason.contains("风") || reason.contains("雪")
                || reason.contains("冻") || reason.contains("高温") || reason.contains("天气");
    }

    private static double ratio(int numerator, int denominator) {
        if (denominator <= 0) return 0;
        return Math.round(numerator * 1000.0 / denominator) / 1000.0;
    }

    private static boolean isTrue(Object v) {
        return v instanceof Boolean b ? b : "true".equalsIgnoreCase(str(v));
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o).trim();
    }
}
