package com.cropcalendar.api;

import com.cropcalendar.service.aqua.AquaSuitability;
import com.cropcalendar.service.aqua.SpeciesCatalog;
import com.cropcalendar.util.Json;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.util.List;
import java.util.Map;

/**
 * /api/aqua/* —— 塘口与品种的适配判定（清单 G01/G05）。
 *
 *   GET /api/aqua/site-evaluate?species=large_yellow_croaker&waterType=fresh
 *       盐度/水温/水深都可选：给了就按实测算，没给就按水型推断并标明是推断。
 *
 * 为什么单独一个接口而不是塞进 /api/pond-status：
 * pond-status 是「已经养了，今天怎么投喂」；这里是「还没放苗，这塘能不能养」。
 * 两件事的输入不同、结论也不同，混在一起会让「不适用」被投喂建议冲淡。
 */
public class AquaHandler implements HttpHandler {

    @Override
    public void handle(HttpExchange ex) throws IOException {
        HttpSupport.cors(ex);
        if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
            ex.sendResponseHeaders(204, -1);
            ex.close();
            return;
        }
        // D3：入口显式限制方法。以前 PUT/DELETE 会误走到 site-evaluate 返回 200。
        if (!HttpSupport.requireMethod(ex, "GET", "POST")) return;
        String path = ex.getRequestURI().getPath();
        if (path.endsWith("/site-evaluate")) {
            siteEvaluate(ex);
        } else if (path.endsWith("/species")) {
            // 让 /api/aqua/species 与 /api/industry/species 同源，前端只记一个入口
            List<String> items = new java.util.ArrayList<>();
            for (Map<String, Object> s : SpeciesCatalog.all()) {
                items.add(Json.obj(
                        "id", Json.str(SpeciesCatalog.str(s.get("id"))),
                        "name", Json.str(SpeciesCatalog.str(s.get("name"))),
                        "waterType", Json.str(SpeciesCatalog.str(s.get("waterType"))),
                        "waterTypeLabel", Json.str(AquaSuitability.typeLabel(SpeciesCatalog.str(s.get("waterType")))),
                        "category", Json.str(SpeciesCatalog.str(s.get("category"))),
                        "stockSeason", Json.str(SpeciesCatalog.str(s.get("stockSeason")))));
            }
            HttpSupport.write(ex, 200, HttpSupport.ok(
                    Json.obj("total", String.valueOf(items.size()), "species", Json.arr(items))));
        } else {
            HttpSupport.write(ex, 404, Json.obj("code", Json.str("40400"), "message", Json.str("未知接口")));
        }
    }

    private void siteEvaluate(HttpExchange ex) throws IOException {
        Map<String, String> q = HttpSupport.query(ex.getRequestURI().getRawQuery());

        // POST 也支持：前端把塘口档案整体提交时字段多，放 body 更干净
        Map<String, Object> body = null;
        if ("POST".equalsIgnoreCase(ex.getRequestMethod())) {
            body = HttpSupport.jsonBody(ex);
        }

        String speciesId = first(q.get("species"), body == null ? null : str(body.get("species")));
        if (speciesId == null) {
            HttpSupport.write(ex, 400, HttpSupport.error(40001, "缺少参数 species（品种 id 或中文名）"));
            return;
        }
        Map<String, Object> sp = SpeciesCatalog.find(speciesId);
        if (sp == null) {
            HttpSupport.write(ex, 404, HttpSupport.error(40404, "没有这个养殖品种：" + speciesId));
            return;
        }

        String siteType = first(q.get("waterType"), body == null ? null : str(body.get("waterType")));
        if (siteType != null) {
            siteType = switch (siteType.trim().toLowerCase()) {
                case "fresh", "freshwater", "淡水" -> "fresh";
                case "brackish", "半咸水" -> "brackish";
                case "sea", "seawater", "海水" -> "sea";
                default -> siteType.trim();
            };
        }
        Double salinity = num(first(q.get("salinityPpt"), body == null ? null : str(body.get("salinityPpt"))));
        Double tempC = num(first(q.get("tempC"), body == null ? null : str(body.get("tempC"))));
        Double depthM = num(first(q.get("depthM"), body == null ? null : str(body.get("depthM"))));

        Map<String, Object> result = AquaSuitability.evaluate(
                sp, siteType, salinity, tempC, depthM, SpeciesCatalog.all());
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.stringify(result)));
    }

    private static String first(String a, String b) {
        if (a != null && !a.isBlank()) return a.trim();
        if (b != null && !b.isBlank()) return b.trim();
        return null;
    }

    private static String str(Object o) {
        return o == null ? null : String.valueOf(o);
    }

    private static Double num(String s) {
        if (s == null || s.isBlank()) return null;
        try {
            return Double.valueOf(s.trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
