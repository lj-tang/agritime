package com.cropcalendar.service.crop;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;

/**
 * F07 历史记录筛选与分页：纯计算，跟随主线 PlotHistory 记录字段，可单测。
 *
 * 记录字段（主线）：plotId / plotName / cropId / cropName / sowDate / harvestDate / year / yield / note / createdAt
 * 筛选维度：plotId、crop（对 cropName/cropId 模糊）、from/to（对 sowDate 或 harvestDate）、
 *          opType（记录里若有该字段则精确匹配；没有该字段的记录在按 opType 过滤时排除）。
 * 分页：page 从 1 起，size 默认 20，上限 100；total 为过滤后总数。
 */
public final class HistoryQuery {

    private HistoryQuery() {
    }

    public static final int DEFAULT_SIZE = 20;
    public static final int MAX_SIZE = 100;

    @SuppressWarnings("unchecked")
    public static Map<String, Object> query(List<Map<String, Object>> all,
                                            String plotId, String crop, String from, String to,
                                            String opType, int page, int size) {
        List<Map<String, Object>> src = all == null ? List.of() : all;
        String p = nz(plotId);
        String c = nz(crop);
        String f = nz(from);
        String t = nz(to);
        String op = nz(opType);
        int pg = page < 1 ? 1 : page;
        int sz = size < 1 ? DEFAULT_SIZE : Math.min(size, MAX_SIZE);

        List<Map<String, Object>> filtered = new ArrayList<>();
        for (Map<String, Object> r : src) {
            if (r == null) continue;
            if (!p.isEmpty() && !p.equals(str(r.get("plotId")))) continue;
            if (!c.isEmpty() && !matchCrop(r, c)) continue;
            if (!f.isEmpty() && !afterOrEqual(primaryDate(r), f)) continue;
            if (!t.isEmpty() && !beforeOrEqual(primaryDate(r), t)) continue;
            if (!op.isEmpty()) {
                String recOp = str(r.get("opType"));
                if (recOp.isEmpty()) recOp = "plant";  // 老记录没有 opType，按种植处理
                if (!op.equalsIgnoreCase(recOp)) continue;
            }
            filtered.add(r);
        }
        // 新记录在前：按 sowDate 倒序，缺日期的排最后
        filtered.sort((a, b) -> {
            String da = primaryDate(a);
            String db = primaryDate(b);
            if (da.isEmpty() && db.isEmpty()) return 0;
            if (da.isEmpty()) return 1;
            if (db.isEmpty()) return -1;
            return db.compareTo(da);
        });

        int total = filtered.size();
        int fromIndex = Math.min((pg - 1) * sz, total);
        int toIndex = Math.min(fromIndex + sz, total);
        List<Map<String, Object>> pageRows = new ArrayList<>(filtered.subList(fromIndex, toIndex));

        java.util.Map<String, Object> out = new java.util.LinkedHashMap<>();
        out.put("total", total);
        out.put("page", pg);
        out.put("size", sz);
        out.put("pages", sz == 0 ? 0 : (int) Math.ceil(total / (double) sz));
        out.put("items", pageRows);
        return out;
    }

    /** 优先用 sowDate，其次 harvestDate，再退回 createdAt 的日期部分 */
    private static String primaryDate(Map<String, Object> r) {
        String d = str(r.get("sowDate"));
        if (d.isEmpty()) d = str(r.get("harvestDate"));
        if (d.isEmpty()) d = str(r.get("createdAt"));
        if (d.length() >= 10) d = d.substring(0, 10);
        return d;
    }

    private static boolean matchCrop(Map<String, Object> r, String crop) {
        String name = str(r.get("cropName"));
        String id = str(r.get("cropId"));
        return name.contains(crop) || id.contains(crop);
    }

    private static boolean afterOrEqual(String date, String from) {
        return !date.isEmpty() && date.compareTo(from) >= 0;
    }

    private static boolean beforeOrEqual(String date, String to) {
        return !date.isEmpty() && date.compareTo(to) <= 0;
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o).trim();
    }

    private static String nz(String s) {
        return s == null ? "" : s.trim();
    }
}
