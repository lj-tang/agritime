package com.cropcalendar.service.crop;

import java.time.LocalDate;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;

/**
 * 栽培方式（露地 / 大棚 / 温室）—— 时间线的第二个因子。
 *
 * 为什么必须有这个因子：规程是按"作物"排的，但同一作物在露地与保护地里的
 * 播期、温度管理、水肥和病虫害完全不是一套。此前首页让用户选"大棚"，
 * 这个选项只在表单里做了水产/作物的拦截，没有进入 /api/sow-window、
 * /api/sow-check、/api/timeline 任何一条链路 —— 于是大棚地块拿到的仍是
 * 露地规程，冬天还会被"露地难以成熟"直接拦下，这是错的。
 *
 * 口径（来自农业农村部设施蔬菜冬季生产技术指导意见）：
 *   · 大棚（塑料大棚/拱棚）—— 南方为主，"大棚+中棚+小棚"多层覆盖，棚内湿度＜85%；
 *   · 温室（日光温室/玻璃温室）—— 北方冬季生产，夜间气温≥15℃，白天 26—32℃。
 * 两者的管理参数不同，所以分开，不合并成"设施"一个模糊档。
 */
public final class Cultivation {

    public static final String OPEN = "open";
    public static final String GREENHOUSE = "greenhouse";
    public static final String FACILITY = "facility";

    /** 保护地茬口窗口：月份集合推出来的推荐日与最晚日，不套露地霜期。 */
    public record Window(List<Integer> months, String monthsText, String startDate, String endDate,
                         String recommendedDate, String latestDate, int daysFromToday, String basis) {
    }

    private Cultivation() {
    }

    /** 把前端的 plotType 归一到三种栽培方式；不认识的按露地处理（保守，不擅自当成设施）。 */
    public static String normalize(String plotType) {
        if (plotType == null) return OPEN;
        String t = plotType.trim().toLowerCase();
        return switch (t) {
            case "greenhouse", "tunnel", "plastic-tunnel", "大棚", "拱棚", "塑料大棚" -> GREENHOUSE;
            case "facility", "solar-greenhouse", "glasshouse", "greenhouse-facility",
                 "温室", "日光温室", "玻璃温室" -> FACILITY;
            default -> OPEN;
        };
    }

    public static boolean isProtected(String mode) {
        return GREENHOUSE.equals(mode) || FACILITY.equals(mode);
    }

    public static String label(String mode) {
        if (GREENHOUSE.equals(mode)) return "大棚";
        if (FACILITY.equals(mode)) return "温室";
        return "露地";
    }

    /**
     * 保护地茬口窗口。
     *
     * 有意**不套用** PlantingWindow 的霜期判断：棚内温度由覆盖与加温决定，
     * 「本地无霜期 187 天」这类露地约束在这里不成立。窗口只认作物自身的
     * 保护地茬口月份（例如温室番茄秋冬茬 8—9 月育苗、9—10 月定植）。
     */
    public static Window windowFor(List<Integer> months, LocalDate today, String basis) {
        if (months == null || months.isEmpty()) return null;
        Set<Integer> uniq = new TreeSet<>(months);
        List<Integer> ordered = new ArrayList<>(uniq);

        boolean wrap = isWrap(ordered);
        YearMonth firstMonth = null;
        YearMonth lastMonth = null;
        LocalDate start = null;
        LocalDate end = null;
        // 跨年的茬口（12—1 月）不能折成 1—12 月：起点是上一年的 12 月，
        // 终点是下一年的 1 月。否则「1—12 月」会把整年都说成播种窗口。
        if (wrap) {
            int[] bounds = wrapBounds(ordered);
            int last = bounds[0]; // 今年靠后的那一段，如 10/11/12
            int first = bounds[1]; // 明年靠前的那一段，如 1/2/3
            for (int y = today.getYear() - 1; y <= today.getYear() + 1; y++) {
                YearMonth lm = YearMonth.of(y, last);
                YearMonth fm = YearMonth.of(y + 1, first);
                LocalDate s = lm.atDay(1);
                LocalDate e = fm.atEndOfMonth();
                if (e.isBefore(today)) continue;
                firstMonth = lm;
                lastMonth = fm;
                start = s.isBefore(today) ? today : s;
                end = e;
                break;
            }
        } else {
            // 从今年往后找第一个还有效的窗口；整段都已过去就顺延到明年
            for (int y = today.getYear(); y <= today.getYear() + 1; y++) {
                YearMonth fm = YearMonth.of(y, ordered.get(0));
                YearMonth lm = YearMonth.of(y, ordered.get(ordered.size() - 1));
                LocalDate s = fm.atDay(1);
                LocalDate e = lm.atEndOfMonth();
                if (e.isBefore(today)) continue;
                firstMonth = fm;
                lastMonth = lm;
                start = s.isBefore(today) ? today : s;
                end = e;
                break;
            }
        }
        if (start == null || firstMonth == null || lastMonth == null) return null;

        LocalDate rec = start;
        for (int i = 0; i < 400; i++) {
            if (uniq.contains(rec.getMonthValue())) break;
            rec = rec.plusDays(1);
        }
        int days = (int) ChronoUnit.DAYS.between(today, rec);
        return new Window(ordered, monthsText(ordered),
                start.toString(), end.toString(), rec.toString(), end.toString(), days, basis);
    }

    /**
     * 跨年窗口的真实边界：[今年起始月, 明年结束月]。
     * 例：[1,2,10,11,12] → [10,2]，而不是只看 12→1 把 10/11/2 月丢掉。
     */
    private static int[] wrapBounds(List<Integer> months) {
        Set<Integer> set = new TreeSet<>(months);
        int end = 1;
        while (set.contains(end + 1)) end++;
        int start = 12;
        while (set.contains(start - 1)) start--;
        return new int[]{start, end};
    }

    /** 跨年茬口：含 12 月与年初月份，且不是 1—12 全月。 */
    public static boolean isWrap(List<Integer> months) {
        if (months == null || months.size() < 2) return false;
        List<Integer> sorted = new ArrayList<>(new TreeSet<>(months));
        return sorted.get(0) <= 2 && sorted.get(sorted.size() - 1) >= 12 && sorted.size() < 12;
    }

    /** 把月份写成"8—9 月""3—4、6—7 月"，与 PlantingWindow 的中文习惯一致。 */
    public static String monthsText(List<Integer> months) {
        if (months == null || months.isEmpty()) return "";
        List<Integer> sorted = new ArrayList<>(new LinkedHashSet<>(months));
        sorted.sort(Integer::compareTo);
        if (isWrap(sorted)) {
            int[] bounds = wrapBounds(sorted);
            return bounds[0] + "—" + bounds[1] + " 月";
        }
        StringBuilder sb = new StringBuilder();
        int i = 0;
        while (i < sorted.size()) {
            int start = sorted.get(i);
            int end = start;
            while (i + 1 < sorted.size() && sorted.get(i + 1) == end + 1) {
                end = sorted.get(++i);
            }
            if (sb.length() > 0) sb.append('、');
            sb.append(start);
            if (end != start) sb.append('—').append(end);
            i++;
        }
        return sb.append(" 月").toString();
    }
}
