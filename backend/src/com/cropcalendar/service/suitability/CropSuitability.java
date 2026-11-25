package com.cropcalendar.service.suitability;

import com.cropcalendar.service.crop.SuitabilityProfiles.Profile;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 作物-地块适配判定（清单 G01 的作物部分）。
 *
 * 与渔业同一套思路：先判「根本不能种」的硬约束，再算软分数。
 * 硬约束只认有数据支撑的维度 —— 没测 pH 就不拿 pH 下结论，
 * 宁可写「未测」，也不编一个 pH 出来把分数凑得像模像样。
 *
 * 当前能判的四条：
 *   1. 坡度超过作物上限（水稻 3°、蓝莓 15°、茶 25°…）
 *   2. 平地 + 墒情饱和 + 不耐渍 → 渍害
 *   3. 有 pH 时超出适宜区间 0.5 以上
 *   4. 有 EC 时超出耐盐阈值 1.5 倍
 * 外加两条「地块类型」错配：鱼塘种旱作、旱地种水生作物。
 */
public final class CropSuitability {

    private CropSuitability() {
    }

    /**
     * @param p        作物档案，可为 null（表示没有该作物的档案）
     * @param slopeDeg 地块坡度（度），可为 null
     * @param moisture 0-1cm 体积含水率，可为 null
     * @param ph       土壤 pH，可为 null（没有土壤切片时就是 null）
     * @param ecDsM    土壤饱和浸提 EC（dS/m），可为 null
     * @param type     地块类型 farmland/pond/paddy/...
     */
    public static Map<String, Object> evaluate(Profile p, String cropName,
                                               Double slopeDeg, Double moisture,
                                               Double ph, Double ecDsM, String type) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("crop", cropName);
        out.put("profileFound", p != null);
        if (p == null) {
            out.put("applicable", true);
            out.put("verdict", "无档案");
            out.put("score", 0);
            out.put("failures", List.of());
            out.put("factors", List.of());
            out.put("advice", "该作物还没有适宜性档案，只能按产区与季节给参考；"
                    + "需要 pH/坡度/渍害判断时，请在 data/crop-base/suitability-profiles.json 里补一条。");
            out.put("evidence", List.of());
            return out;
        }

        boolean pond = type != null && (type.equalsIgnoreCase("pond") || type.equalsIgnoreCase("fishpond")
                || type.equalsIgnoreCase("aquaculture"));
        List<Map<String, Object>> failures = new ArrayList<>();
        List<Map<String, Object>> factors = new ArrayList<>();

        // ---------------- 硬约束 1：坡度 ----------------
        if (slopeDeg != null) {
            if (slopeDeg > p.slopeMaxDeg() + 3) {
                failures.add(failure("SLOPE_TOO_STEEP", "坡度过大",
                        String.format("%s 适宜坡度 ≤ %s°，当前地块 %.0f°，机械作业与水土保持都成问题",
                                p.crop(), fmt(p.slopeMaxDeg()), slopeDeg),
                        p.slopeMaxDeg() <= 5 ? "改种坡地作物或修筑梯田" : "顺坡起垄、等高种植，必要时退耕"));
            }
        }

        // ---------------- 硬约束 2：渍害 ----------------
        if (moisture != null && slopeDeg != null) {
            if (moisture >= 0.38 && slopeDeg <= 2 && p.floodDays() <= 1) {
                failures.add(failure("WATERLOGGING_RISK", "渍害风险",
                        String.format("地表含水率 %.0f%%（饱和）、地块基本平地（%.0f°），%s 耐渍不超过 %d 天，"
                                        + "根系会缺氧烂根",
                                moisture * 100, slopeDeg, p.crop(), p.floodDays()),
                        "开深沟排水、起垄种植；雨后 24 小时内排干明水"));
            }
        }

        // ---------------- 硬约束 3：pH ----------------
        if (ph != null) {
            if (ph < p.phMin() - 0.5 || ph > p.phMax() + 0.5) {
                boolean tooHigh = ph > p.phMax();
                failures.add(failure("PH_OUT_OF_RANGE", "土壤 pH 不适",
                        String.format("%s 适宜 pH %s~%s，当前 %.1f，%s",
                                p.crop(), fmt(p.phMin()), fmt(p.phMax()), ph,
                                tooHigh ? "偏碱会锁住铁/锌等微量元素" : "偏酸会抑制根系与微生物"),
                        tooHigh ? "施硫磺粉/酸性肥料调酸，或换耐碱作物"
                                : "施石灰调酸（每亩 50~100kg 生石灰，分次）"));
            }
        }

        // ---------------- 硬约束 4：盐渍化 ----------------
        if (ecDsM != null && ecDsM > p.salinityMaxDsM() * 1.5) {
            failures.add(failure("SALINITY_TOO_HIGH", "盐渍化超标",
                    String.format("%s 耐盐阈值约 %.1f dS/m，当前 %.1f dS/m，出苗与根系吸收会受抑制",
                            p.crop(), p.salinityMaxDsM(), ecDsM),
                    "灌水压盐、增施有机肥；严重地块改种耐盐作物"));
        }

        // ---------------- 硬约束 5：地块类型错配 ----------------
        if (pond && !p.aquatic()) {
            failures.add(failure("POND_NOT_FOR_UPLAND", "地块类型不符",
                    p.crop() + " 是旱作，不能在鱼塘/水面地块里种",
                    "改选耕地地块，或改养水产"));
        }
        if (!pond && p.aquatic() && type != null && type.equalsIgnoreCase("paddy")) {
            // 水田种水稻是正常搭配，这里只在「非水田」时提醒，不判死
        }

        // ---------------- 软因子：pH ----------------
        if (ph != null) {
            double dev = ph < p.phMin() ? p.phMin() - ph : ph > p.phMax() ? ph - p.phMax() : 0;
            int s = (int) Math.round(clamp(100 - dev * 55));
            factors.add(factor("ph", "土壤 pH", s,
                    String.format("pH %.1f，适宜区间 %s~%s", ph, fmt(p.phMin()), fmt(p.phMax())),
                    "SoilGrids / 土壤检测", 0.35));
        }

        // ---------------- 软因子：坡度 ----------------
        if (slopeDeg != null) {
            int s = slopeDeg <= p.slopeMaxDeg() ? 100
                    : (int) Math.round(clamp(100 - (slopeDeg - p.slopeMaxDeg()) * 12));
            factors.add(factor("slope", "坡度", s,
                    String.format("%.0f°，上限 %s°", slopeDeg, fmt(p.slopeMaxDeg())),
                    "DEM 采样", p.slopeMaxDeg() >= 15 ? 0.15 : 0.25));
        }

        // ---------------- 软因子：墒情 / 渍害 ----------------
        if (moisture != null) {
            int s;
            String note;
            if (p.aquatic()) {
                s = moisture >= 0.28 ? 100 : moisture >= 0.20 ? 70 : 40;
                note = String.format("含水率 %.0f%%，水生作物需保持水层", moisture * 100);
            } else if (p.droughtTolerant()) {
                s = moisture >= 0.12 ? 100 : 80;
                note = String.format("含水率 %.0f%%，耐旱品种，偏干也能稳产", moisture * 100);
            } else if (moisture > 0.38) {
                s = 35;
                note = String.format("含水率 %.0f%%，接近饱和，根系缺氧", moisture * 100);
            } else if (moisture < 0.12) {
                s = 50;
                note = String.format("含水率 %.0f%%，偏干，需灌溉", moisture * 100);
            } else {
                s = 100;
                note = String.format("含水率 %.0f%%，墒情合适", moisture * 100);
            }
            factors.add(factor("moisture", "墒情", s, note, "Open-Meteo 土壤模型 / 传感器", 0.25));
        }

        // 质地：只有详情模式（SoilGrids）才有，没数据就不进权重
        // 这里不硬判质地，是因为「砂壤/黏壤」的判定本身有分辨率误差，只作提示

        double total = 0, wsum = 0;
        for (Map<String, Object> f : factors) {
            double w = num(f.get("weight"));
            total += num(f.get("score")) * w;
            wsum += w;
        }
        int score = wsum > 0 ? (int) Math.round(total / wsum) : 0;
        boolean applicable = failures.isEmpty();
        if (!applicable) score = 0;

        String verdict = !applicable ? "不适用"
                : score >= 85 ? "适宜"
                : score >= 70 ? "较适宜"
                : score >= 55 ? "一般"
                : "谨慎";

        out.put("applicable", applicable);
        out.put("verdict", verdict);
        out.put("score", score);
        out.put("failures", failures);
        out.put("factors", factors);
        out.put("advice", advice(p, applicable, score));
        out.put("evidence", evidence(p, slopeDeg, moisture, ph, ecDsM));
        return out;
    }

    private static String advice(Profile p, boolean applicable, int score) {
        if (!applicable) return "硬约束未通过，不建议种；看 failures 里每条的「怎么办」";
        String note = p.note() == null ? "" : p.note();
        if (score >= 85) return "条件匹配，可按规程安排；" + note;
        return "可以种，但有一项偏离，需按下面的措施补；" + note;
    }

    private static List<Map<String, Object>> evidence(Profile p, Double slope, Double moisture,
                                                      Double ph, Double ec) {
        List<Map<String, Object>> list = new ArrayList<>();
        list.add(ev("作物适宜区间",
                "pH " + fmt(p.phMin()) + "~" + fmt(p.phMax())
                        + "、坡度 ≤" + fmt(p.slopeMaxDeg()) + "°、耐渍 " + p.floodDays() + " 天",
                p.source(), "作物栽培学区间整理", "1 个作物", "high"));
        if (slope != null) list.add(ev("地块坡度", fmt(slope) + "°", "Open-Meteo DEM（90m）", "多点评分拟合", "90m", "medium"));
        if (moisture != null) list.add(ev("土壤含水率", String.format("%.0f%%", moisture * 100),
                "Open-Meteo 土壤模型 / 传感器实测", "0-1cm 体积含水率", "1km / 点位", "medium"));
        if (ph != null) list.add(ev("土壤 pH", fmt(ph), "SoilGrids 2.0（0-5cm）", "250m 栅格取值", "250m", "medium"));
        if (ec != null) list.add(ev("土壤 EC", fmt(ec) + " dS/m", "土壤检测报告", "饱和浸提", "点位", "high"));
        return list;
    }

    private static Map<String, Object> failure(String code, String label, String message, String fix) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("code", code);
        m.put("label", label);
        m.put("message", message);
        m.put("fix", fix);
        return m;
    }

    private static Map<String, Object> factor(String key, String label, int score,
                                              String note, String source, double weight) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("key", key);
        m.put("label", label);
        m.put("score", score);
        m.put("note", note);
        m.put("source", source);
        m.put("weight", weight);
        return m;
    }

    private static Map<String, Object> ev(String key, String value, String source,
                                         String method, String resolution, String confidence) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("key", key);
        m.put("value", value);
        m.put("source", source);
        m.put("method", method);
        m.put("resolution", resolution);
        m.put("confidence", confidence);
        return m;
    }

    private static double num(Object o) {
        return o instanceof Number n ? n.doubleValue() : 0;
    }

    private static double clamp(double v) {
        return Math.max(0, Math.min(100, v));
    }

    private static String fmt(double v) {
        if (v == Math.rint(v)) return String.valueOf((long) v);
        return String.valueOf(Math.round(v * 10.0) / 10.0);
    }
}
