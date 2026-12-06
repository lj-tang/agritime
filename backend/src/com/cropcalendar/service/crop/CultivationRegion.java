package com.cropcalendar.service.crop;

import java.util.ArrayList;
import java.util.List;
import java.util.TreeSet;

/**
 * 保护地茬口的「农业大区」修正层。
 *
 * 为什么需要：露地窗口已经按 华北/东北/西北/长江流域/华南/西南 分了
 * PlantingWindow.Region，但大棚/温室窗口只认作物自身的茬口月份，
 * 同一个作物在哈尔滨和广州被给出同一段茬口 —— 这显然不对。
 *
 * 修正口径是**经验估算，不是当地专用规程**：
 *   · 寒区（东北/西北/青藏高原）：早春/越冬茬比基准顺延约 1 个月，秋冬茬提前约 1 个月；
 *   · 华南：早春/越冬茬提前约 1 个月，秋冬茬顺延约 1 个月；
 *   · 长江流域/西南、华北：沿用基准茬口，西南需按海拔再校正。
 * 前端和接口都会如实标注 regionBasis=estimate，不能把它冒充成官方区域规程。
 */
public final class CultivationRegion {

    private CultivationRegion() {
    }

    /** 大区名（与 AgroZone / 露地窗口保持同一口径）。 */
    public static String zoneOf(double lat, double lon) {
        return AgroZone.isOverseas(lat, lon) ? "境外" : AgroZone.regionOf(lat, lon);
    }

    public static String group(String zone) {
        if (zone == null) return "NORTH";
        return switch (zone) {
            case "东北", "西北", "青藏高原" -> "COLD";
            case "华南" -> "SOUTH";
            case "长江流域", "西南" -> "EAST";
            case "境外" -> "OVERSEAS";
            default -> "NORTH";
        };
    }

    /** 基准茬口是否属于冬春茬（含跨年的 12—1 月）。 */
    private static boolean earlySeason(List<Integer> months) {
        if (months == null || months.isEmpty()) return false;
        for (int m : months) {
            if (m == 12 || m <= 3) return true;
        }
        return false;
    }

    private static int shift(String zone, List<Integer> months) {
        boolean early = earlySeason(months);
        return switch (group(zone)) {
            case "COLD" -> early ? 1 : -1;
            case "SOUTH" -> early ? -1 : 1;
            default -> 0;
        };
    }

    /** 按大区调整后的茬口月份；个月按 1—12 环形移动，跨年茬口不会被折成 1—12 月。 */
    public static List<Integer> monthsFor(List<Integer> base, String zone) {
        if (base == null || base.isEmpty()) return base;
        int delta = shift(zone, base);
        if (delta == 0) return new ArrayList<>(base);
        TreeSet<Integer> out = new TreeSet<>();
        for (int m : base) {
            int v = ((m - 1 + delta) % 12 + 12) % 12 + 1;
            out.add(v);
        }
        return new ArrayList<>(out);
    }

    /** 这茬口是官方区域规程还是经验估算 —— 前端据此标注，不能混为一谈。 */
    public static String basis(String zone) {
        return "NORTH".equals(group(zone)) ? "official-base" : "regional-estimate";
    }

    /** 给农户看的解释，明确是估算、需按当地气象校正。 */
    public static String note(String zone, List<Integer> base) {
        String g = group(zone);
        return switch (g) {
            case "COLD" -> zone + "属寒区，冬春茬比基准顺延约 1 个月、秋冬茬提前约 1 个月"
                    + "（经验估算，非当地专用规程，需结合棚内温度与当地气象校正）";
            case "SOUTH" -> zone + "冬暖，冬春茬比基准提前约 1 个月、秋冬茬顺延约 1 个月"
                    + "（经验估算，非当地专用规程，需结合当地气象校正）";
            case "EAST" -> "长江流域/西南按基准茬口，西南需按海拔再校正（经验估算，非当地专用规程）";
            case "OVERSEAS" -> "境外坐标不套中国大区，按规程基准茬口仅供参考";
            default -> "华北基准茬口（规程原文口径）";
        };
    }
}
