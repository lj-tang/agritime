package com.cropcalendar.api;

import com.cropcalendar.config.AppConfig;
import com.cropcalendar.service.crop.AgroZone;
import com.cropcalendar.service.crop.SuitabilityProfiles;
import com.cropcalendar.service.aqua.SpeciesCatalog;
import com.cropcalendar.util.AppTime;
import com.cropcalendar.util.Json;
import com.cropcalendar.util.JsonParser;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * /api/evidence —— 证据服务（S07）。
 *
 * 结论旁边那个「凭什么」按钮，背后必须是可核验的条目，而不是一句「算法算出」。
 * 支持 factorId 精确查询：找不到就返回「未知 / none」，不返回默认值。
 *
 * 数据来源分层：
 *   1. 本地切片（S04 土壤、S05 水体与土地覆盖）—— 有坐标时按最近格点取，县外明确未覆盖；
 *   2. 价格快照（S06）—— 带 market / variety / date / source，不假装实时；
 *   3. 区划与资料型证据（作物规程、适宜性档案、品种志）—— 无坐标也可查；
 *   4. 来源台账（S01/S02/S03）—— 25 条来源 + 实测 HTTP 状态 + 回退。
 */
public class EvidenceHandler implements HttpHandler {

    private static volatile List<Map<String, Object>> REGISTRY;
    private static volatile Map<String, Integer> COUNTS;
    private static final List<String> DATA_ERRORS = new ArrayList<>();
    private static final String[] DATA_PATHS = {
            "../data", "data", AppConfig.siteRoot() + "/data"
    };

    @Override
    public void handle(HttpExchange ex) throws IOException {
        HttpSupport.cors(ex);
        if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
            ex.sendResponseHeaders(204, -1);
            ex.close();
            return;
        }
        if (!HttpSupport.requireMethod(ex, "GET", "POST")) return;
        Map<String, String> q = HttpSupport.query(ex.getRequestURI().getRawQuery());
        if ("POST".equalsIgnoreCase(ex.getRequestMethod())) {
            Map<String, Object> body = HttpSupport.jsonBody(ex);
            if (body != null) body.forEach((k, v) -> q.put(k, str(v)));
        }
        double lat = HttpSupport.parseDouble(q.get("lat"), Double.NaN);
        double lon = HttpSupport.parseDouble(q.get("lon"), Double.NaN);
        String factorId = HttpSupport.trimToNull(q.get("factorId"));
        String variety = HttpSupport.trimToNull(q.get("variety"));

        List<String> items = new ArrayList<>();
        boolean havePoint = !Double.isNaN(lat) && !Double.isNaN(lon);

        if (havePoint) {
            String region = AgroZone.regionOf(lat, lon);
            String soilType = AgroZone.soilTypeOf(region);
            items.add(item("region", "农业区划", region, "",
                    "内置区划库（data/region）", "按经纬度落入区划多边形", "县级", "high",
                    AppTime.today().toString(), null, null));
            items.add(item("soilType", "土壤类型", soilType, "",
                    "区划规则推断（非取土化验）", "区划 → 典型土壤类型映射", "县级", "low",
                    AppTime.today().toString(), null, null));

            Map<String, Object> soil = nearest(readArray("soil/soil-slices.json", "cells"), lat, lon);
            if (soil == null) {
                items.add(item("soilPH", "土壤 pH", "未覆盖", "", "本地土壤切片只覆盖三个演示县",
                        "县外不推断，不返回默认值", "250m", "none", null, "", ""));
            } else {
                String src = str(soil.get("source"));
                String cite = str(soil.get("citation"));
                String method = str(soil.get("method"));
                String res = str(soil.get("resolution"));
                String observed = str(soil.get("observedAt"));
                items.add(item("soilPH", "土壤 pH", str(soil.get("ph")), "",
                        src, method, res, conf(soil), observed, "", cite));
                items.add(item("soilSOC", "土壤有机碳", str(soil.get("socGKg")), "g/kg",
                        src, method, res, conf(soil), observed, "", cite));
                items.add(item("soilTexture", "土壤质地", str(soil.get("texture")), "",
                        src, method + "；砂/粉/黏 " + str(soil.get("sandGKg")) + "/"
                                + str(soil.get("siltGKg")) + "/" + str(soil.get("clayGKg")) + " g/kg",
                        res, conf(soil), observed, "", cite));
                items.add(item("soilBulkDensity", "土壤容重", str(soil.get("bulkDensity")), "g/cm³",
                        src, method, res, conf(soil), observed, "", cite));
            }

            Map<String, Object> wl = nearest(readArray("water/water-landcover-slices.json", "cells"), lat, lon);
            if (wl == null) {
                items.add(item("waterType", "水体类型", "未覆盖", "",
                        "本地水体切片只覆盖三个演示县", "县外不推断", "30m", "none", null, "", ""));
            } else {
                @SuppressWarnings("unchecked")
                Map<String, Object> water = wl.get("water") instanceof Map<?, ?> m
                        ? (Map<String, Object>) m : new LinkedHashMap<>();
                @SuppressWarnings("unchecked")
                Map<String, Object> lc = wl.get("landCover") instanceof Map<?, ?> m
                        ? (Map<String, Object>) m : new LinkedHashMap<>();
                @SuppressWarnings("unchecked")
                Map<String, Object> urban = wl.get("urban") instanceof Map<?, ?> m
                        ? (Map<String, Object>) m : new LinkedHashMap<>();
                String wsrc = str(water.get("source"));
                String cite = str(wl.get("citation"));
                items.add(item("waterType", "水体类型", str(water.get("type")), "",
                        wsrc, str(water.get("method")), str(wl.get("resolution")),
                        str(water.get("confidence")), str(water.get("observedAt")), "", cite));
                items.add(item("waterOccurrence", "水体出现频率", str(water.get("occurrence")), "0–1",
                        wsrc, str(water.get("method")), str(wl.get("resolution")),
                        str(water.get("confidence")), str(water.get("observedAt")), "", cite));
                items.add(item("landCover", "土地覆盖", str(lc.get("class")), "",
                        str(lc.get("source")), str(lc.get("method")), str(wl.get("resolution")),
                        str(lc.get("confidence")), str(lc.get("observedAt")), "", cite));
                items.add(item("urbanLevel", "城乡层级", str(urban.get("level")), "",
                        str(urban.get("source")), str(urban.get("method")), str(wl.get("resolution")),
                        str(urban.get("confidence")), str(lc.get("observedAt")), "", cite));
            }
        }

        items.add(item("cropProtocols", "作物规程覆盖", counts().get("protocols") + " 套 / "
                        + counts().get("crops") + " 个作物", "",
                "backend/crop-protocols.json（团队整理，参考全国农技推广服务中心资料）",
                "结构化录入 + 农事类型校验", "作物 × 节点", "high", null, "", null));
        items.add(item("cropProfiles", "作物适宜性档案", counts().get("profiles") + " 个作物", "",
                SuitabilityProfiles.source(), "pH/坡度/耐渍/耐盐区间整理", "作物", "high", null, "", null));
        items.add(item("aquaSpecies", "水产养殖品种", counts().get("species") + " 个", "",
                "data/industries/aquaculture/species.json", "品种志 + 养殖技术规范整理", "品种", "high", null, "", null));

        // S06：价格快照（低频、带日期；同一品种可能有多条，按 variety 过滤）
        Object priceRoot = readJson("price/snapshots.json");
        if (priceRoot instanceof Map<?, ?> pm) {
            Object pricesObj = pm.get("prices");
            List<String> priceItems = new ArrayList<>();
            if (pricesObj instanceof List<?> pl) {
                for (Object o : pl) {
                    if (!(o instanceof Map<?, ?> p0)) continue;
                    @SuppressWarnings("unchecked")
                    Map<String, Object> p = (Map<String, Object>) p0;
                    if (variety != null && !String.valueOf(p.get("variety")).contains(variety)) continue;
                    priceItems.add(item("price:" + p.get("variety"),
                            String.valueOf(p.get("variety")),
                            String.valueOf(p.getOrDefault("pricePerKg", "未知")), "¥/kg",
                            String.valueOf(p.getOrDefault("sourceUrl", "")),
                            "公开页面低频快照：" + p.getOrDefault("unitInfo", "") + " 原价 "
                                    + p.getOrDefault("avgPrice", ""),
                            "市场日", "medium", String.valueOf(p.getOrDefault("priceDate", "")),
                            String.valueOf(p.getOrDefault("market", "")), ""));
                    if (priceItems.size() >= 12) break;
                }
            }
            items.addAll(priceItems);
        }

        // factorId 精确查询：找不到就给「未知」，绝不回退成某个看似合理的值
        String factor = null;
        if (factorId != null) {
            List<String> matched = new ArrayList<>();
            for (String raw : items) {
                Object parsed = JsonParser.parse(raw);
                if (!(parsed instanceof Map<?, ?> m)) continue;
                String key = String.valueOf(m.get("key"));
                if (key.equals(factorId) || key.startsWith(factorId + ":") || alias(factorId).equals(key)) {
                    matched.add(raw);
                }
            }
            if (matched.isEmpty()) {
                factor = item(factorId, factorId, "未知", "",
                        "本地没有这个因子的证据", "不返回默认值", "—", "none", null, "", null);
                items = new ArrayList<>(List.of(factor));
            } else {
                factor = matched.get(0);
                items = matched;
            }
        }

        List<String> reg = new ArrayList<>();
        for (Map<String, Object> r : registry()) reg.add(Json.stringify(r));

        Object catalog = readJson("region/dataset-catalog.json");
        Object reach = readJson("region/reachability-latest.json");

        List<String> limitations = new ArrayList<>();
        limitations.add(Json.str("土壤与水体切片只覆盖三个演示县，县外显示「未覆盖」，不推断"));
        limitations.add(Json.str("土壤 pH/质地来自 OpenLandMap 250m 预测栅格，不是取土化验；用于辅助决策"));
        limitations.add(Json.str("价格来自公开市场低频快照，带日期，不代表实时成交价"));
        limitations.add(Json.str("传感器读数：接入设备后按点位上报告，未接入时一律标估算"));

        List<String> warnings = new ArrayList<>();
        synchronized (DATA_ERRORS) {
            for (String w : DATA_ERRORS) warnings.add(Json.str(w));
        }

        String data = Json.obj(
                "generatedAt", Json.str(AppTime.now().toString()),
                "factorId", Json.str(factorId),
                "factor", factor == null ? "null" : factor,
                "counts", Json.obj(
                        "crops", String.valueOf(counts().get("crops")),
                        "protocols", String.valueOf(counts().get("protocols")),
                        "species", String.valueOf(counts().get("species")),
                        "profiles", String.valueOf(counts().get("profiles")),
                        "nodes", String.valueOf(counts().getOrDefault("nodes", 0))),
                "items", Json.arr(items),
                "registry", Json.arr(reg),
                "sources", catalog == null ? "null" : Json.stringify(catalog),
                "reachability", reach == null ? "null" : Json.stringify(reach),
                "limitations", Json.arr(limitations),
                "dataWarnings", Json.arr(warnings));
        HttpSupport.write(ex, 200, HttpSupport.ok(data));
    }

    private static String alias(String id) {
        return switch (id) {
            case "ph", "soilPh", "soilph" -> "soilPH";
            case "soc", "有机碳" -> "soilSOC";
            case "texture", "质地" -> "soilTexture";
            case "water", "水体", "waterType" -> "waterType";
            case "landcover", "土地覆盖" -> "landCover";
            case "urban", "城乡" -> "urbanLevel";
            default -> id;
        };
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o);
    }

    private static String conf(Map<String, Object> m) {
        String c = str(m.get("confidence"));
        return c.isEmpty() ? "none" : c;
    }

    private static String item(String key, String label, String value, String unit, String source,
                               String method, String resolution, String confidence, String observedAt,
                               String citation) {
        return item(key, label, value, unit, source, method, resolution, confidence, observedAt, "", citation);
    }

    private static String item(String key, String label, String value, String unit, String source,
                               String method, String resolution, String confidence, String observedAt,
                               String extra, String citation) {
        return Json.obj(
                "key", Json.str(key),
                "label", Json.str(label),
                "value", Json.str(value),
                "unit", Json.str(unit),
                "source", Json.str(source),
                "method", Json.str(method),
                "resolution", Json.str(resolution),
                "confidence", Json.str(confidence),
                "observedAt", Json.str(observedAt),
                "extra", Json.str(extra),
                "citation", Json.str(citation));
    }

    private static void warn(String rel, Exception e) {
        String msg = rel + "：" + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
        synchronized (DATA_ERRORS) {
            if (DATA_ERRORS.size() < 20 && !DATA_ERRORS.contains(msg)) DATA_ERRORS.add(msg);
        }
    }

    /** 按相对路径读 JSON；运行时工作目录可能是 backend/ 或项目根。 */
    private static Object readJson(String rel) {
        for (String base : DATA_PATHS) {
            try {
                Path path = Path.of(base, rel);
                if (!Files.isReadable(path)) continue;
                return JsonParser.parse(Files.readString(path, StandardCharsets.UTF_8));
            } catch (Exception e) {
                warn(rel, e); // 证据文件坏了不让接口 500，但要在响应里如实暴露
            }
        }
        return null;
    }

    private static List<?> readArray(String rel, String field) {
        Object root = readJson(rel);
        if (!(root instanceof Map<?, ?> m)) return List.of();
        Object arr = m.get(field);
        return arr instanceof List<?> l ? l : List.of();
    }

    /** 最近格点；超过 0.2°（约 22km）视为未覆盖。 */
    @SuppressWarnings("unchecked")
    private static Map<String, Object> nearest(List<?> cells, double lat, double lon) {
        Map<String, Object> best = null;
        double bestD = Double.MAX_VALUE;
        for (Object o : cells) {
            if (!(o instanceof Map<?, ?> raw)) continue;
            double la = HttpSupport.parseDouble(String.valueOf(raw.get("lat")), Double.NaN);
            double lo = HttpSupport.parseDouble(String.valueOf(raw.get("lon")), Double.NaN);
            if (Double.isNaN(la) || Double.isNaN(lo)) continue;
            double d = Math.hypot(la - lat, (lo - lon) * Math.cos(Math.toRadians(lat)));
            if (d < bestD) {
                bestD = d;
                best = (Map<String, Object>) raw;
            }
        }
        return bestD <= 0.2 ? best : null;
    }

    private static Map<String, Integer> counts() {
        if (COUNTS != null) return COUNTS;
        synchronized (EvidenceHandler.class) {
            if (COUNTS != null) return COUNTS;
            Map<String, Integer> c = new LinkedHashMap<>();
            c.put("crops", 0);
            c.put("protocols", 0);
            c.put("species", SpeciesCatalog.all().size());
            c.put("profiles", SuitabilityProfiles.all().size());
            for (String p : new String[]{"../backend/crop-protocols.json", "crop-protocols.json",
                    AppConfig.siteRoot() + "/backend/crop-protocols.json"}) {
                try {
                    Path path = Path.of(p);
                    if (!Files.isReadable(path)) continue;
                    Object root = JsonParser.parse(Files.readString(path, StandardCharsets.UTF_8));
                    if (root instanceof Map<?, ?> m && m.get("crops") instanceof List<?> list) {
                        c.put("protocols", list.size());
                        int nodes = 0;
                        for (Object o : list) {
                            if (o instanceof Map<?, ?> cm && cm.get("nodes") instanceof List<?> nl) nodes += nl.size();
                        }
                        c.put("crops", list.size());
                        c.put("nodes", nodes);
                        break;
                    }
                } catch (Exception e) {
                    warn("crop-protocols.json", e);
                }
            }
            COUNTS = c;
            return COUNTS;
        }
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> registry() {
        if (REGISTRY != null) return REGISTRY;
        synchronized (EvidenceHandler.class) {
            if (REGISTRY != null) return REGISTRY;
            List<Map<String, Object>> list = new ArrayList<>();
            for (String p : new String[]{"../data/region/dataset-provenance.json",
                    "data/region/dataset-provenance.json",
                    AppConfig.siteRoot() + "/data/region/dataset-provenance.json"}) {
                try {
                    Path path = Path.of(p);
                    if (!Files.isReadable(path)) continue;
                    Object root = JsonParser.parse(Files.readString(path, StandardCharsets.UTF_8));
                    if (root instanceof List<?> arr) {
                        for (Object o : arr) {
                            if (o instanceof Map<?, ?> m) list.add((Map<String, Object>) m);
                        }
                        break;
                    }
                } catch (Exception e) {
                    warn("dataset-provenance.json", e);
                }
            }
            REGISTRY = list;
            return list;
        }
    }
}
