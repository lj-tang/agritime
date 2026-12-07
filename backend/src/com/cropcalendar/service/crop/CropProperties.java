package com.cropcalendar.service.crop;

import com.cropcalendar.config.AppConfig;
import com.cropcalendar.compute.ComputeStub.RawNode;
import com.cropcalendar.util.JsonParser;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 作物属性（T07）：生长周期 / 年限 / 熟制，并据此调整农事节点。
 *
 * 数据：data/crop-base/properties.json（400 种作物全覆盖）。
 * 其中 source=manual 是人工校准的常见作物，source=category-rule 是按作物类别推定的，
 * 两者都在接口里如实标注，不把推定值说成实测农艺参数。
 *
 * 对时间线的影响（只做两件确定的事，不臆造具体天数）：
 *   1. 一年多熟 / 一年多茬 → 追加一轮周期（第二季整体后移半个生育期）
 *   2. 多年生 → 追加翌年的管理节点（越冬、萌芽肥、修剪），体现"跨年"
 */
public final class CropProperties {

    public record Props(String cropId, String displayName, String growthCycle, String lifespan,
                        String croppingSystem, int totalDays, String suitableSeason,
                        String suitableRegion, String tempRequirement, String source,
                        List<Integer> sowMonths, String sowMonthsNote,
                        List<Integer> sowMonthsSouth, String sowMonthsSouthNote, int totalDaysSouth,
                        List<Integer> sowMonthsSouthwest, String sowMonthsPrecision,
                        int totalDaysSouthwest,
                        List<Integer> sowMonthsNortheast, List<Integer> sowMonthsNorthwest,
                        String sowMonthsNortheastNote, String sowMonthsNorthwestNote,
                        List<Integer> sowMonthsEast, String sowMonthsEastNote) {

        /** 是否配置了精确播期（月份）。未配置时调用方回退到 suitableSeason 的粗粒度季节。 */
        public boolean hasSowMonths() {
            return sowMonths != null && !sowMonths.isEmpty();
        }

        /** 是否有单独的南方窗口（华南/长江以南）。 */
        public boolean hasSouthMonths() {
            return sowMonthsSouth != null && !sowMonthsSouth.isEmpty();
        }

        public String southNote() {
            return sowMonthsSouthNote == null ? "" : sowMonthsSouthNote;
        }

        /** 是否有单独的西南窗口（四川/重庆/贵州/云南）。 */
        public boolean hasSouthwest() {
            return sowMonthsSouthwest != null && !sowMonthsSouthwest.isEmpty();
        }

        public String northeastNote() {
            return sowMonthsNortheastNote == null ? "" : sowMonthsNortheastNote;
        }

        public String northwestNote() {
            return sowMonthsNorthwestNote == null ? "" : sowMonthsNorthwestNote;
        }

        /** 是否有单独的华东窗口（长江中下游：沪苏浙皖赣鄂湘）。 */
        public boolean hasEast() {
            return sowMonthsEast != null && !sowMonthsEast.isEmpty();
        }

        public String eastNote() {
            return sowMonthsEastNote == null ? "" : sowMonthsEastNote;
        }

        /** 是否有单独的东北窗口（黑吉辽 + 蒙东）。 */
        public boolean hasNortheast() {
            return sowMonthsNortheast != null && !sowMonthsNortheast.isEmpty();
        }

        /** 是否有单独的西北窗口（甘肃/宁夏/新疆/内蒙西部）。 */
        public boolean hasNorthwest() {
            return sowMonthsNorthwest != null && !sowMonthsNorthwest.isEmpty();
        }

        /**
         * 播期数据的可信级别：
         *   researched —— 逐品种查过资料
         *   derived    —— 按近缘作物/品种推定（如红富士按苹果）
         */
        public String precision() {
            return sowMonthsPrecision == null || sowMonthsPrecision.isBlank()
                    ? "researched" : sowMonthsPrecision;
        }

        /** 南方（华南/长江以南）的一季生育期；0 表示沿用通用值。 */
        public int daysFor(boolean south) {
            return south && totalDaysSouth > 0 ? totalDaysSouth : totalDays;
        }

        /** 按窗口地域取一季生育期：西南/华南/华北各自可能不同。 */
        public int daysFor(String region) {
            if ("south".equals(region) && totalDaysSouth > 0) return totalDaysSouth;
            if ("southwest".equals(region) && totalDaysSouthwest > 0) return totalDaysSouthwest;
            return totalDays;
        }

        /** 播期的地区/茬口说明（如"华北秋播 9 月上中旬"），用于向用户交代依据。 */
        public String sowNote() {
            return sowMonthsNote == null ? "" : sowMonthsNote;
        }
    }

    private static final String[] PATHS = {
            "../data/crop-base/properties.json",
            "data/crop-base/properties.json",
            AppConfig.siteRoot() + "/data/crop-base/properties.json"
    };

    private static volatile Map<String, Props> byName;

    private CropProperties() {
    }

    private static Map<String, Props> all() {
        Map<String, Props> local = byName;
        if (local != null) return local;
        synchronized (CropProperties.class) {
            if (byName != null) return byName;
            byName = load();
            return byName;
        }
    }

    private static Map<String, Props> load() {
        Map<String, Props> map = new LinkedHashMap<>();
        for (String p : PATHS) {
            try {
                Path path = Path.of(p);
                if (!Files.isReadable(path)) continue;
                Object root = JsonParser.parse(Files.readString(path, StandardCharsets.UTF_8));
                if (!(root instanceof Map<?, ?> rm) || !(rm.get("crops") instanceof List<?> crops)) {
                    System.err.println("[crop-props] properties.json 结构不对（缺 crops 数组）");
                    return map;
                }
                for (Object o : crops) {
                    if (!(o instanceof Map<?, ?> c)) continue;
                    String name = str(c.get("displayName"));
                    if (name == null) continue;
                    map.put(name, new Props(
                            str(c.get("cropId")),
                            name,
                            strOr(c.get("growthCycle"), "short"),
                            strOr(c.get("lifespan"), "annual"),
                            strOr(c.get("croppingSystem"), "single"),
                            intOr(c.get("totalDays"), 120),
                            strOr(c.get("suitableSeason"), ""),
                            strOr(c.get("suitableRegion"), ""),
                            strOr(c.get("tempRequirement"), ""),
                            strOr(c.get("source"), "category-rule"),
                            intList(c.get("sowMonths")),
                            strOr(c.get("sowMonthsNote"), ""),
                            intList(c.get("sowMonthsSouth")),
                            strOr(c.get("sowMonthsSouthNote"), ""),
                            intOr(c.get("totalDaysSouth"), 0),
                            intList(c.get("sowMonthsSouthwest")),
                            strOr(c.get("sowMonthsPrecision"), ""),
                            intOr(c.get("totalDaysSouthwest"), 0),
                            intList(c.get("sowMonthsNortheast")),
                            intList(c.get("sowMonthsNorthwest")),
                            strOr(c.get("sowMonthsNortheastNote"), ""),
                            strOr(c.get("sowMonthsNorthwestNote"), ""),
                            intList(c.get("sowMonthsEast")),
                            strOr(c.get("sowMonthsEastNote"), "")));
                }
                return map;
            } catch (Exception e) {
                System.err.println("[crop-props] 读取 " + p + " 失败：" + e.getMessage());
            }
        }
        System.err.println("[crop-props] 找不到 properties.json，作物属性按默认值处理");
        return map;
    }

    /** 按作物 id 或标准名查属性；查不到返回 null（调用方自行降级）。 */
    public static Props of(String cropIdOrName) {
        if (cropIdOrName == null || cropIdOrName.isBlank()) return null;
        String name = CropRegistry.standardName(cropIdOrName);
        return name == null ? null : all().get(name);
    }

    /**
     * 按属性扩展节点列表。
     *
     * @param base 规程算出的基础节点（未排序）
     * @param p    作物属性，可为 null
     * @param lat  纬度：双季稻只在南方成立，北方不追加第二季
     */
    public static List<RawNode> expand(List<RawNode> base, Props p, double lat, String sowDate) {
        if (p == null || base == null || base.isEmpty()) return base;

        List<RawNode> out = new ArrayList<>(base);
        int span = base.stream().mapToInt(RawNode::dayOffset).max().orElse(0);

        boolean secondCycle = "double".equals(p.croppingSystem()) || "multi".equals(p.croppingSystem());
        // 多年生作物没有"一年两季"这回事：它的"第二季"在时间线里是翌年的管理节点，
        // 由下面的 perennial 分支补，不能再按生育期平铺一轮。
        if (secondCycle && "perennial".equals(p.lifespan())) {
            secondCycle = false;
        }
        // 水稻一年多熟只在华南/长江以南成立，北方双季稻不现实
        if (secondCycle && "水稻".equals(p.displayName()) && !(lat > 0 && lat < 32)) {
            secondCycle = false;
        }
        // 北纬 42° 以北（东北、内蒙东部、新疆北部）是一年一熟区：
        // 生育期本就不够两季，排出"第二季"只会自相矛盾
        if (secondCycle && lat >= 42) {
            secondCycle = false;
        }
        if (secondCycle) {
            // 第二季必须接在第一季收完之后，不能按"半个生育期"平移 ——
            // 那样第二季播种时第一季还没收（番茄 120 天周期、平移 90 天，
            // 会出现"采收"和"第二季播种"重叠，日历上自相矛盾）。
            // 留 7 天整地/清园，multi（一年多茬）留 3 天。
            int gap = "multi".equals(p.croppingSystem()) ? 3 : 7;
            int shift = span + gap;
            // 第二季若会跨进霜期，不耐寒作物就不排 —— 否则会排出
            // "11 月播黄瓜、次年 1 月第二季、3 月采收"这种冬天里长夏天作物的笑话。
            boolean winterRisk = false;
            if (!AgroZone.isColdHardy(p.tempRequirement()) && sowDate != null && !sowDate.isBlank()) {
                try {
                    LocalDate secondHarvest = LocalDate.parse(sowDate).plusDays((long) shift + span);
                    winterRisk = AgroZone.inFrostSeason(secondHarvest, lat);
                } catch (Exception ignored) {
                    // 播期格式非法时不做这层判断，交给上游的播期校验
                }
            }
            if (!winterRisk) {
                for (RawNode n : base) {
                    out.add(new RawNode(n.cropId(), n.opType(), n.dayOffset() + shift, "第二季·" + n.title(), n.desc()));
                }
            }
        }

        if ("perennial".equals(p.lifespan()) && span < 300) {
            // 类别模板已经铺到自然年末（含越冬/修剪），再补这三个就重复了
            String id = base.get(0).cropId();
            // 对外 opType 只能用白名单；越冬/修剪归入 other，标题保留具体农事语义。
            out.add(new RawNode(id, "other", 330, "越冬管理（清园、涂白、防冻）", null));
            out.add(new RawNode(id, "fertilize", 365, "翌年萌芽肥", null));
            out.add(new RawNode(id, "other", 395, "翌年修剪与花期管理", null));
        }
        return out;
    }

    private static String str(Object o) {
        if (o == null) return null;
        String s = String.valueOf(o).trim();
        return s.isEmpty() || "null".equals(s) ? null : s;
    }

    private static String strOr(Object o, String def) {
        String s = str(o);
        return s == null ? def : s;
    }

    private static int intOr(Object o, int def) {
        if (o instanceof Number n) return n.intValue();
        try {
            return Integer.parseInt(String.valueOf(o).trim());
        } catch (Exception e) {
            return def;
        }
    }

    /** 解析 [1,2,7,8] 这类月份数组；非法值直接忽略。 */
    private static List<Integer> intList(Object o) {
        List<Integer> out = new ArrayList<>();
        if (o instanceof List<?> arr) {
            for (Object v : arr) {
                if (v instanceof Number n) {
                    out.add(n.intValue());
                } else if (v != null) {
                    try { out.add(Integer.parseInt(String.valueOf(v).trim())); }
                    catch (NumberFormatException ignored) { /* 跳过非法值 */ }
                }
            }
        }
        return out;
    }
}
