package com.cropcalendar.service.crop;

import com.cropcalendar.config.AppConfig;
import com.cropcalendar.util.JsonParser;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * 作物适宜性档案的唯一读取入口（清单 G02）。
 *
 * 以前判断「这作物喜湿吗/耐旱吗/能上坡吗」是三张硬编码的名单：
 * isWet("水稻")、isDroughtTolerant("谷子")、isSlopeCrop("茶")……
 * 名单只能覆盖想到的作物，加一个新作物就得改代码，而且说不出来源。
 *
 * 现在改成数据文件：每个作物写 pH 区间、坡度上限、耐渍天数、质地偏好、
 * 耐盐阈值。引擎只读这份档案，缺档案的作物就明说「没有档案，只给产区参考」，
 * 不再靠名字猜。
 */
public final class SuitabilityProfiles {

    public record Profile(String crop,
                          double phMin, double phMax,
                          double slopeMaxDeg,
                          int floodDays,
                          boolean aquatic,
                          List<String> textures,
                          double salinityMaxDsM,
                          boolean droughtTolerant,
                          String note,
                          String source) {
    }

    private static final String[] PATHS = {
            "../data/crop-base/suitability-profiles.json",
            "data/crop-base/suitability-profiles.json",
            AppConfig.siteRoot() + "/data/crop-base/suitability-profiles.json"
    };

    private static volatile List<Profile> cache;
    private static volatile List<List<String>> matchCache;
    private static volatile List<List<String>> excludeCache;
    private static volatile String sourceText = "";

    private SuitabilityProfiles() {
    }

    @SuppressWarnings("unchecked")
    private static void load() {
        if (cache != null) return;
        synchronized (SuitabilityProfiles.class) {
            if (cache != null) return;
            List<Profile> list = new ArrayList<>();
            List<List<String>> matches = new ArrayList<>();
            List<List<String>> excludes = new ArrayList<>();
            for (String p : PATHS) {
                try {
                    Path path = Path.of(p);
                    if (!Files.isReadable(path)) continue;
                    Object root = JsonParser.parse(Files.readString(path, StandardCharsets.UTF_8));
                    if (!(root instanceof Map<?, ?> rm)) continue;
                    sourceText = rm.get("source") == null ? "" : String.valueOf(rm.get("source"));
                    if (!(rm.get("profiles") instanceof List<?> arr)) continue;
                    for (Object o : arr) {
                        if (!(o instanceof Map<?, ?> m)) continue;
                        double[] ph = readRange(m.get("ph"));
                        list.add(new Profile(
                                str(m.get("crop")),
                                ph[0], ph[1],
                                dbl(m.get("slopeMaxDeg"), 15),
                                clampInt(dbl(m.get("floodDays"), 1)),
                                Boolean.TRUE.equals(m.get("aquatic")),
                                strList(m.get("textures")),
                                dbl(m.get("salinityMaxDsM"), 2),
                                Boolean.TRUE.equals(m.get("droughtTolerant")),
                                str(m.get("note")),
                                sourceText));
                        matches.add(strList(m.get("match")));
                        excludes.add(strList(m.get("exclude")));
                    }
                    if (!list.isEmpty()) break;
                } catch (Exception e) {
                    System.err.println("[profiles] 读取 " + p + " 失败：" + e.getMessage());
                }
            }
            matchCache = matches;
            excludeCache = excludes;
            cache = list;
        }
    }

    public static List<Profile> all() {
        load();
        return cache;
    }

    public static String source() {
        load();
        return sourceText;
    }

    /**
     * 按作物名找档案。会去掉括号后缀（"马铃薯（春播）"→"马铃薯"），
     * 并按 match 列表做最长匹配；exclude 用来挡掉「茶树菇」「葡萄柚」这类同名不同物。
     */
    public static Profile find(String cropName) {
        if (cropName == null || cropName.isBlank()) return null;
        load();
        String name = normalize(cropName);
        // 别名先归一，否则「山药蛋」会命中「山药」、「士多啤梨」会命中「梨」。
        String canonical = CropRegistry.standardName(name);
        if (canonical != null && !canonical.isBlank()) name = canonical;
        // 精确档案优先：400 作物都应有自己的档案，不能被「葡萄/柑橘」这类短别名借走。
        for (int i = 0; i < cache.size(); i++) {
            if (name.equals(cache.get(i).crop())) return cache.get(i);
        }
        int bestIdx = -1;
        int bestLen = 0;
        for (int i = 0; i < cache.size(); i++) {
            List<String> ex = excludeCache.get(i);
            boolean skip = false;
            for (String e : ex) {
                if (!e.isBlank() && name.contains(e)) {
                    skip = true;
                    break;
                }
            }
            if (skip) continue;
            for (String kw : matchCache.get(i)) {
                if (kw.isBlank()) continue;
                if (name.equals(kw) || name.contains(kw)) {
                    if (kw.length() > bestLen) {
                        bestLen = kw.length();
                        bestIdx = i;
                    }
                    break;
                }
            }
        }
        return bestIdx >= 0 ? cache.get(bestIdx) : null;
    }

    /** 去掉中英文括号及内容、空白，便于「马铃薯（春播）」这类名字归一。 */
    private static String normalize(String s) {
        String t = s.replaceAll("[（(][^）)]*[）)]", "").replaceAll("\\s+", "").trim();
        return t.isEmpty() ? s.trim() : t;
    }

    private static double[] readRange(Object o) {
        if (o instanceof List<?> l && l.size() >= 2) {
            return new double[]{dbl(l.get(0), 0), dbl(l.get(1), 14)};
        }
        return new double[]{0, 14};
    }

    private static List<String> strList(Object o) {
        List<String> out = new ArrayList<>();
        if (o instanceof List<?> l) {
            for (Object x : l) {
                if (x != null) out.add(String.valueOf(x));
            }
        }
        return out;
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o);
    }

    private static double dbl(Object o, double def) {
        if (o instanceof Number n) return n.doubleValue();
        try {
            return Double.parseDouble(String.valueOf(o).trim());
        } catch (Exception e) {
            return def;
        }
    }
    private static int clampInt(double v) {
        if (!Double.isFinite(v)) return 1;
        return (int) Math.max(0, Math.min(365, v));
    }
}
