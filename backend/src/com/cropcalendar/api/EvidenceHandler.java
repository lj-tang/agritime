package com.cropcalendar.api;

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
 * 这里返回两类东西：
 *   1. items   —— 这一条结论用到的具体证据（值 / 来源 / 方法 / 分辨率 / 置信度 / 时间）
 *   2. registry—— 数据来源台账（出版方 / 许可 / 版本 / 获取日期 / 用途表）
 *
 * 限制要说在前面：土壤 pH、质地这类需要栅格切片的值，本地还没有切片，
 * 所以带 lat/lon 时只给「区划 + 区域土壤类型（规则推断）」，
 * 并明确标 confidence=low、method=区域规则，不冒充实测。
 */
public class EvidenceHandler implements HttpHandler {

    private static volatile List<Map<String, Object>> REGISTRY;
    private static volatile Map<String, Integer> COUNTS;

    @Override
    public void handle(HttpExchange ex) throws IOException {
        HttpSupport.cors(ex);
        if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
            ex.sendResponseHeaders(204, -1);
            ex.close();
            return;
        }
        Map<String, String> q = HttpSupport.query(ex.getRequestURI().getRawQuery());
        double lat = HttpSupport.parseDouble(q.get("lat"), Double.NaN);
        double lon = HttpSupport.parseDouble(q.get("lon"), Double.NaN);

        List<String> items = new ArrayList<>();
        if (!Double.isNaN(lat) && !Double.isNaN(lon)) {
            String region = AgroZone.regionOf(lat, lon);
            String soilType = AgroZone.soilTypeOf(region);
            items.add(item("region", "农业区划", region,
                    "内置区划库（data/region）", "按经纬度落入区划多边形", "县级", "high",
                    AppTime.today().toString()));
            items.add(item("soilType", "土壤类型", soilType,
                    "区划规则推断（非取土化验）", "区划 → 典型土壤类型映射", "县级", "low",
                    AppTime.today().toString()));
            items.add(item("soilSource", "土壤属性（pH/质地/有机质）", "暂无",
                    "SoilGrids 2.0 切片未落盘", "待 S04 切片生成后接入 250m 栅格", "250m", "none",
                    null));
            items.add(item("waterSource", "水体与灌溉可达性", "待接入",
                    "HydroRIVERS / JRC GSW 切片未落盘", "待 S05 切片生成后接入", "30m", "none", null));
        }
        items.add(item("cropProtocols", "作物规程覆盖", counts().get("protocols") + " 套 / "
                        + counts().get("crops") + " 个作物",
                "backend/crop-protocols.json（团队整理，参考全国农技推广服务中心资料）",
                "结构化录入 + 农事类型校验", "作物 × 节点", "high", null));
        items.add(item("cropProfiles", "作物适宜性档案", counts().get("profiles") + " 个作物",
                SuitabilityProfiles.source(), "pH/坡度/耐渍/耐盐区间整理", "作物", "high", null));
        items.add(item("aquaSpecies", "水产养殖品种", counts().get("species") + " 个",
                "data/industries/aquaculture/species.json", "品种志 + 养殖技术规范整理", "品种", "high", null));

        List<String> reg = new ArrayList<>();
        for (Map<String, Object> r : registry()) {
            reg.add(Json.stringify(r));
        }

        List<String> limitations = new ArrayList<>();
        limitations.add(Json.str("土壤 pH/质地/有机质：本地无栅格切片，当前只能给区划级规则推断"));
        limitations.add(Json.str("水体与土地覆盖：待 HydroRIVERS / JRC GSW / GlobeLand30 切片"));
        limitations.add(Json.str("传感器读数：接入设备后按点位上报告，未接入时一律标估算"));

        String data = Json.obj(
                "generatedAt", Json.str(AppTime.now().toString()),
                "counts", Json.obj(
                        "crops", String.valueOf(counts().get("crops")),
                        "protocols", String.valueOf(counts().get("protocols")),
                        "species", String.valueOf(counts().get("species")),
                        "profiles", String.valueOf(counts().get("profiles")),
                        "nodes", String.valueOf(counts().getOrDefault("nodes", 0))),
                "items", Json.arr(items),
                "registry", Json.arr(reg),
                "limitations", Json.arr(limitations));
        HttpSupport.write(ex, 200, HttpSupport.ok(data));
    }

    private static String item(String key, String label, String value, String source,
                               String method, String resolution, String confidence, String observedAt) {
        return Json.obj(
                "key", Json.str(key),
                "label", Json.str(label),
                "value", Json.str(value),
                "source", Json.str(source),
                "method", Json.str(method),
                "resolution", Json.str(resolution),
                "confidence", Json.str(confidence),
                "observedAt", Json.str(observedAt));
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
                    "/agritime/backend/crop-protocols.json"}) {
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
                } catch (Exception ignored) {
                    // 统计不出来不影响证据接口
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
                    "/agritime/data/region/dataset-provenance.json"}) {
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
                } catch (Exception ignored) {
                    // 台账读不到就返回空，不让证据接口 500
                }
            }
            REGISTRY = list;
            return list;
        }
    }
}
