package com.cropcalendar.service.aqua;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 塘口-品种适配判定（清单 G01 的渔业部分）。
 *
 * 这个类只做一件事：给定「塘口条件」和「品种」，先判硬约束，再算软分数。
 *
 * 为什么必须先判硬约束：
 * 之前的 /api/pond-status 只比水温，淡水塘选大黄鱼也能算出一套投喂量，
 * 结论看起来专业、实际会死鱼。盐度不匹配不是「扣几分」，是「根本不能养」，
 * 所以这里用 failures 短路评分，前端据此把结论写成「不适用」而不是「62 分」。
 *
 * 硬约束只有三条，都能说清依据：
 *   1. 盐度区间不重叠（淡水塘 × 海水鱼）
 *   2. 水深低于品种下限（浅塘养不了大黄鱼/军曹鱼）
 *   3. 水型明确冲突且没给盐度（兜底，避免缺参数时放行）
 *
 * 水温是软因子：11 月大多数品种都低于适温，判成硬失败会让整站冬天全是红叉，
 * 但「低于适温」确实影响投喂，所以降分并给一句能执行的话。
 */
public final class AquaSuitability {

    /** 三条硬约束的失败项。message 是给农户看的人话，不是给开发看的错误码。 */
    public record Failure(String code, String label, String message, String fix) {
    }

    /** 水型 → 代表盐度（‰）。用户没填盐度时用它做保守判断。 */
    private static final Map<String, Double> TYPE_SALINITY = Map.of(
            "fresh", 0.5,
            "brackish", 15.0,
            "sea", 30.0);

    private AquaSuitability() {
    }

    public static String normalizeType(String type) {
        if (type == null || type.isBlank()) return null;
        String t = type.trim().toLowerCase();
        int dash = t.indexOf('-');
        if (dash > 0) t = t.substring(0, dash);
        // 用户在塘口档案里填的是中文，后端内部统一 fresh/brackish/sea；
        // 之前只有 site-evaluate 做了转换，screen 直接拿中文比，海水鱼会被误判为淡水可养。
        return switch (t) {
            case "淡水", "freshwater" -> "fresh";
            case "半咸水", "brackishwater" -> "brackish";
            case "海水", "seawater", "salt" -> "sea";
            default -> t;
        };
    }

    public static String typeLabel(String type) {
        String t = normalizeType(type);
        if (t == null) return "未指定";
        return switch (t) {
            case "fresh" -> "淡水";
            case "brackish" -> "半咸水";
            case "sea" -> "海水";
            default -> type;
        };
    }

    /**
     * @param sp       species.json 里的一条品种
     * @param siteType 塘口水型 fresh/brackish/sea，可为 null
     * @param salinity 实测或估算盐度（‰），可为 null
     * @param tempC    水温（℃），可为 null
     * @param depthM   塘口水深（m），可为 null
     * @param catalog  全量品种，用来给「不适用」时推荐同水型替代
     */
    public static Map<String, Object> evaluate(Map<String, Object> sp,
                                               String siteType,
                                               Double salinity,
                                               Double tempC,
                                               Double depthM,
                                               List<Map<String, Object>> catalog) {
        String id = SpeciesCatalog.str(sp.get("id"));
        String name = SpeciesCatalog.str(sp.get("name"));
        siteType = normalizeType(siteType);

        // 品种侧参数：缺字段时按「淡水、不限水深」兜底，并在证据里标明是默认值
        String spType = normalizeType(SpeciesCatalog.str(sp.get("waterType")));
        double spMin = SpeciesCatalog.numOf(sp, "salinityPptMin", 0);
        double spMax = SpeciesCatalog.numOf(sp, "salinityPptMax", 3);
        double minDepth = SpeciesCatalog.numOf(sp, "minDepthM", 0);
        double tMin = SpeciesCatalog.numOf(sp, "waterTempMin", 0);
        double tMax = SpeciesCatalog.numOf(sp, "waterTempMax", 40);
        boolean hasWaterType = spType != null && !spType.isBlank();

        Double siteSal = salinity;
        if (siteSal == null && siteType != null) {
            siteSal = TYPE_SALINITY.get(siteType);
        }

        List<Failure> failures = new ArrayList<>();
        List<Map<String, Object>> factors = new ArrayList<>();

        // ---------------- 硬约束 1：盐度 ----------------
        if (hasWaterType && siteSal != null) {
            // 留 1‰ 容差：海水品种在河口低盐期也能撑几天，但差 20‰ 就不能含糊
            if (siteSal < spMin - 1) {
                failures.add(new Failure("SALINITY_MISMATCH", "盐度不匹配",
                        String.format("%s 适宜盐度 %s~%s‰，当前塘口约 %s‰（%s），低于下限 %.0f‰，放苗会应激死亡",
                                name, fmt(spMin), fmt(spMax), fmt(siteSal), typeLabel(siteType), spMin - siteSal),
                        spMin >= 20 ? "需要海水或半咸水源（可打咸水井/引海水），否则改养同水型品种" : "可逐步淡化驯养，但周期长、风险高"));
            } else if (siteSal > spMax + 1) {
                failures.add(new Failure("SALINITY_MISMATCH", "盐度不匹配",
                        String.format("%s 适宜盐度 %s~%s‰，当前塘口约 %s‰（%s），高于上限 %.0f‰",
                                name, fmt(spMin), fmt(spMax), fmt(siteSal), typeLabel(siteType), siteSal - spMax),
                        "加淡水稀释或换养耐高盐品种"));
            }
        } else if (hasWaterType && siteType != null) {
            // 没给盐度，只能按水型粗判：淡水品种 vs 海水塘，或反之
            boolean spFresh = spMax <= 5;
            boolean spSea = spMin >= 20;
            if (spFresh && "sea".equals(siteType)) {
                failures.add(new Failure("WATER_TYPE_MISMATCH", "水型冲突",
                        name + " 是淡水品种，当前塘口为海水，不能直接放养",
                        "改用淡水塘，或换养海水品种"));
            } else if (spSea && "fresh".equals(siteType)) {
                failures.add(new Failure("WATER_TYPE_MISMATCH", "水型冲突",
                        name + " 是海水品种，当前塘口为淡水，不能直接放养",
                        "需要海水/半咸水源，或换养淡水品种"));
            }
        }

        // ---------------- 硬约束 2：水深 ----------------
        if (depthM != null && minDepth > 0 && depthM < minDepth) {
            failures.add(new Failure("DEPTH_TOO_SHALLOW", "水深不足",
                    String.format("%s 建议水深 ≥ %sm，当前塘口 %sm，浅水会限制活动空间、加剧水温波动",
                            name, fmt(minDepth), fmt(depthM)),
                    "加深塘体或改养浅水品种"));
        }

        // ---------------- 软因子：盐度余量 ----------------
        if (siteSal != null && hasWaterType) {
            double mid = (spMin + spMax) / 2;
            double half = Math.max(0.5, (spMax - spMin) / 2);
            double dev = Math.abs(siteSal - mid) / half;
            int s = (int) Math.round(clamp(100 - Math.max(0, dev - 1) * 45));
            factors.add(factor("salinity", "盐度", s,
                    siteSal >= spMin && siteSal <= spMax
                            ? String.format("盐度 %s‰ 落在适宜区间 %s~%s‰ 内", fmt(siteSal), fmt(spMin), fmt(spMax))
                            : String.format("盐度 %s‰ 偏离适宜区间 %s~%s‰", fmt(siteSal), fmt(spMin), fmt(spMax)),
                    "species.json / 塘口实测", 0.55));
        }

        // ---------------- 软因子：水温 ----------------
        if (tempC != null) {
            int s;
            String note;
            if (tempC >= tMin && tempC <= tMax) {
                s = 100;
                note = String.format("水温 %s℃ 在适温 %s~%s℃ 内", fmt(tempC), fmt(tMin), fmt(tMax));
            } else if (tempC >= tMin - 3 && tempC <= tMax + 3) {
                s = 72;
                note = String.format("水温 %s℃ 略偏离适温 %s~%s℃，摄食会下降，投喂量按 6 成给",
                        fmt(tempC), fmt(tMin), fmt(tMax));
            } else {
                s = 38;
                note = String.format("水温 %s℃ 明显偏离适温 %s~%s℃，几乎停食，不建议放苗/加料",
                        fmt(tempC), fmt(tMin), fmt(tMax));
            }
            factors.add(factor("temperature", "水温", s, note, "塘口实测或气温模型估算", 0.35));
        }

        // ---------------- 软因子：水深 ----------------
        if (depthM != null && minDepth > 0) {
            int s = depthM >= minDepth ? 100 : (int) Math.round(clamp(100 - (minDepth - depthM) * 40));
            factors.add(factor("depth", "水深", s,
                    String.format("水深 %sm，品种下限 %sm", fmt(depthM), fmt(minDepth)), "塘口档案", 0.10));
        }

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

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("speciesId", id);
        out.put("species", name);
        out.put("waterType", spType);
        out.put("waterTypeLabel", typeLabel(spType));
        out.put("siteWaterType", siteType);
        out.put("siteWaterTypeLabel", typeLabel(siteType));
        out.put("applicable", applicable);
        out.put("verdict", verdict);
        out.put("score", score);
        out.put("salinityPpt", siteSal);
        out.put("salinityRange", List.of(spMin, spMax));
        out.put("failures", failures.stream().map(f -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("code", f.code());
            m.put("label", f.label());
            m.put("message", f.message());
            m.put("fix", f.fix());
            return m;
        }).toList());
        out.put("factors", factors);
        out.put("advice", applicable ? adviceFor(sp, score) : alternatives(sp, catalog));
        out.put("evidence", evidence(sp, siteType, siteSal, tempC, depthM));
        return out;
    }

    private static String adviceFor(Map<String, Object> sp, int score) {
        String tips = SpeciesCatalog.str(sp.get("tips"));
        if (score >= 85) return "条件匹配，可按规程放苗；" + (tips == null ? "" : tips);
        return "可以养，但有一项偏离；" + (tips == null ? "放苗前先试水 3~5 天" : tips);
    }

    /** 不适用时给同水型替代：优先盐度区间覆盖当前塘口的品种，最多 3 个。 */
    private static String alternatives(Map<String, Object> sp, List<Map<String, Object>> catalog) {
        String type = normalizeType(SpeciesCatalog.str(sp.get("waterType")));
        String self = SpeciesCatalog.str(sp.get("id"));
        List<String> names = new ArrayList<>();
        for (Map<String, Object> s : catalog) {
            if (s == null) continue;
            String id = SpeciesCatalog.str(s.get("id"));
            if (id != null && id.equals(self)) continue;
            String t = normalizeType(SpeciesCatalog.str(s.get("waterType")));
            if (t == null || type == null) continue;
            // 同水型，或至少有一段盐度区间重叠
            double a = SpeciesCatalog.numOf(s, "salinityPptMin", 0);
            double b = SpeciesCatalog.numOf(s, "salinityPptMax", 3);
            double c = SpeciesCatalog.numOf(sp, "salinityPptMin", 0);
            double d = SpeciesCatalog.numOf(sp, "salinityPptMax", 3);
            boolean overlap = a <= d && b >= c;
            if (t.equals(type) || overlap) {
                names.add(SpeciesCatalog.str(s.get("name")));
            }
            if (names.size() >= 3) break;
        }
        if (names.isEmpty()) return "当前水型下没有可替代品种，建议先确认水源";
        return "这个塘口不具备它的基本条件；同水型可考虑：" + String.join("、", names);
    }

    /** 证据条目：前端抽屉直接展示，字段与 S07 的 /api/evidence 对齐。 */
    private static List<Map<String, Object>> evidence(Map<String, Object> sp, String siteType,
                                                      Double salinity, Double tempC, Double depthM) {
        List<Map<String, Object>> list = new ArrayList<>();
        list.add(ev("品种适宜盐度", SpeciesCatalog.numOf(sp, "salinityPptMin", 0) + "~"
                        + SpeciesCatalog.numOf(sp, "salinityPptMax", 3) + "‰",
                "species.json（" + SpeciesCatalog.str(sp.get("suitabilitySource")) + "）",
                "品种志整理", "1 个区间", "high"));
        if (salinity != null) {
            list.add(ev("塘口盐度", fmt(salinity) + "‰",
                    siteType == null ? "用户输入" : "用户输入 + 水型推断（" + typeLabel(siteType) + "）",
                    "实测/估算", "0.1‰", "medium"));
        }
        if (tempC != null) {
            list.add(ev("塘口水温", fmt(tempC) + "℃", "塘口实测或气温模型估算", "实测/0.85 折减", "0.1℃", "medium"));
        }
        if (depthM != null) {
            list.add(ev("塘口水深", fmt(depthM) + "m", "塘口档案", "用户填报", "0.1m", "medium"));
        }
        return list;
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

    private static Map<String, Object> factor(String key, String label, int score, String note,
                                              String source, double weight) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("key", key);
        m.put("label", label);
        m.put("score", score);
        m.put("note", note);
        m.put("source", source);
        m.put("weight", weight);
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
