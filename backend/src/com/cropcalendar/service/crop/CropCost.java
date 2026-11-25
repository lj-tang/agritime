package com.cropcalendar.service.crop;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 种植业收支账与保本价（F04）。纯计算、不落库、可单测。
 *
 * 口径（与规划书一致）：
 *   八项成本：seed / baseFertilizer / topDressing / pesticide / irrigation / machinery / labor / rent
 *   filledCost = sum(已填项)；未填项不按 0 计入"已填"，但要单列出来让用户补齐
 *   revenue     = yieldKgPerMu × pricePerKg
 *   netProfit   = revenue − filledCost
 *   breakEvenPerJin = filledCost / yieldKgPerMu / kgToJin（kgToJin=2）
 *
 * 边界：产量或价格为 0 不崩——收益/利润按 0 算，保本价标记 unavailable 并说明原因。
 * 价格带日期：输入 priceDate（采集日期），原样回传，避免把旧价当成今日价。
 */
public final class CropCost {

    private CropCost() {
    }

    /** 八项成本字段，顺序即展示顺序 */
    public static final String[] ITEM_KEYS = {
            "seed", "baseFertilizer", "topDressing", "pesticide",
            "irrigation", "machinery", "labor", "rent"
    };
    private static final Map<String, String> LABELS = Map.of(
            "seed", "种子/种苗",
            "baseFertilizer", "基肥",
            "topDressing", "追肥",
            "pesticide", "农药",
            "irrigation", "灌溉",
            "machinery", "机械",
            "labor", "人工",
            "rent", "地租"
    );

    /**
     * @param costs        {seed:数字, ...} 只放已填项；null / 空串视为未填
     * @param yieldKgPerMu 亩产 kg
     * @param pricePerKg   单价 元/kg
     * @param priceDate    价格采集日期（原样回传）
     * @param kgToJin      斤/kg，默认 2
     * @return 结果 Map（值为基本类型，交给 Json.stringify 序列化）
     */
    public static Map<String, Object> calc(Map<String, Object> costs, Object yieldKgPerMu,
                                           Object pricePerKg, String priceDate, Object kgToJin) {
        Map<String, Object> safeCosts = costs instanceof Map<?, ?> m ? cast(m) : Map.of();
        double kgToJinVal = positive(kgToJin, 2);
        double yieldKg = nonNegative(yieldKgPerMu, 0);
        double price = nonNegative(pricePerKg, 0);

        double filledCost = 0;
        List<Map<String, Object>> items = new ArrayList<>();
        List<String> unfilled = new ArrayList<>();
        for (String key : ITEM_KEYS) {
            Object raw = safeCosts.get(key);
            boolean filled = raw != null && !String.valueOf(raw).isBlank();
            double value = filled ? Math.max(0, dbl(raw, 0)) : 0;
            if (filled) filledCost += value; else unfilled.add(LABELS.getOrDefault(key, key));
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("key", key);
            item.put("label", LABELS.getOrDefault(key, key));
            item.put("filled", filled);
            item.put("valuePerMu", filled ? round2(value) : null);
            items.add(item);
        }

        double revenue = round2(yieldKg * price);
        double netProfit = round2(revenue - filledCost);
        boolean canBreakeven = yieldKg > 0;
        Double breakEvenPerJin = canBreakeven ? round2(filledCost / yieldKg / kgToJinVal) : null;
        String breakEvenNote = canBreakeven
                ? "保本价 = 已填成本 ÷ 亩产 ÷ " + fmt(kgToJinVal) + "（元/斤）"
                : "亩产为 0，无法计算保本价；请先填亩产";

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("filledKeys", filledKeys(items));
        out.put("unfilledKeys", unfilledKeys(items));
        out.put("unfilledLabels", unfilled);
        out.put("filledCostPerMu", round2(filledCost));
        out.put("yieldKgPerMu", round2(yieldKg));
        out.put("pricePerKg", round2(price));
        out.put("priceDate", priceDate == null || priceDate.isBlank() ? null : priceDate);
        out.put("kgToJin", kgToJinVal);
        out.put("revenuePerMu", revenue);
        out.put("netProfitPerMu", netProfit);
        out.put("breakEvenPerJin", breakEvenPerJin);
        out.put("breakEvenAvailable", canBreakeven);
        out.put("breakEvenNote", breakEvenNote);
        out.put("note", price == 0
                ? "单价为 0，收入按 0 计；保本价仍可算，但请核对价格是否漏填"
                : "只按已填项汇总；补齐缺项后重算更接近真实成本");
        return out;
    }

    private static List<String> filledKeys(List<Map<String, Object>> items) {
        List<String> out = new ArrayList<>();
        for (Map<String, Object> i : items) if (Boolean.TRUE.equals(i.get("filled"))) out.add(String.valueOf(i.get("key")));
        return out;
    }

    private static List<String> unfilledKeys(List<Map<String, Object>> items) {
        List<String> out = new ArrayList<>();
        for (Map<String, Object> i : items) if (Boolean.FALSE.equals(i.get("filled"))) out.add(String.valueOf(i.get("key")));
        return out;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> cast(Map<?, ?> m) {
        Map<String, Object> out = new LinkedHashMap<>();
        m.forEach((k, v) -> out.put(String.valueOf(k), v));
        return out;
    }

    private static double dbl(Object o, double def) {
        if (o instanceof Number n) return n.doubleValue();
        if (o == null) return def;
        try {
            return Double.parseDouble(String.valueOf(o).trim());
        } catch (Exception e) {
            return def;
        }
    }

    private static double nonNegative(Object o, double def) {
        return Math.max(0, dbl(o, def));
    }

    private static double positive(Object o, double def) {
        double v = dbl(o, def);
        return v > 0 ? v : def;
    }

    private static double round2(double v) {
        return Math.round(v * 100) / 100.0;
    }

    private static String fmt(double v) {
        return Math.abs(v - Math.rint(v)) < 1e-9 ? String.valueOf((long) Math.rint(v)) : String.valueOf(v);
    }
}
