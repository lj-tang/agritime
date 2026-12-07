package com.cropcalendar.api;

import com.cropcalendar.service.crop.CropRegistry;
import com.cropcalendar.service.crop.SuitabilityProfiles;
import com.cropcalendar.service.suitability.CropSuitability;
import com.cropcalendar.util.Json;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * /api/suitability —— 作物-地块适配判定（G01/G02 的公开入口）。
 *
 *   GET /api/suitability?crop=蓝莓&slopeDeg=8&moisture=0.25&ph=6.8
 *   GET /api/suitability?list=1            列出 20 个作物档案
 *
 * 参数都可以不给：不给就代表「这一维没有数据」，引擎会跳过并在证据里标未测，
 * 不会用默认值硬凑一个结论出来。
 */
public class SuitabilityHandler implements HttpHandler {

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

        if ("1".equals(q.get("list")) || "true".equals(q.get("list"))) {
            List<String> items = new ArrayList<>();
            for (SuitabilityProfiles.Profile p : SuitabilityProfiles.all()) {
                items.add(Json.obj(
                        "crop", Json.str(p.crop()),
                        "phMin", Json.num(p.phMin()),
                        "phMax", Json.num(p.phMax()),
                        "slopeMaxDeg", Json.num(p.slopeMaxDeg()),
                        "floodDays", Json.num(p.floodDays()),
                        "aquatic", Json.bool(p.aquatic()),
                        "salinityMaxDsM", Json.num(p.salinityMaxDsM()),
                        "droughtTolerant", Json.bool(p.droughtTolerant()),
                        "note", Json.str(p.note())));
            }
            HttpSupport.write(ex, 200, HttpSupport.ok(Json.obj(
                    "total", String.valueOf(items.size()),
                    "source", Json.str(SuitabilityProfiles.source()),
                    "profiles", Json.arr(items))));
            return;
        }

        String crop = HttpSupport.trimToNull(q.get("crop"));
        if (crop == null) {
            HttpSupport.write(ex, 400, HttpSupport.error(40001, "缺少参数 crop，或传 list=1 查看档案清单"));
            return;
        }
        // 别名先归一：山药蛋→马铃薯、士多啤梨→草莓，不能直接拿子串去匹配档案，
        // 否则会命中「山药」「梨」这种短名字段。
        String standard = CropRegistry.standardName(crop);
        String lookup = standard == null ? crop : standard;
        SuitabilityProfiles.Profile p = SuitabilityProfiles.find(lookup);
        Map<String, Object> result = CropSuitability.evaluate(
                p, lookup,
                num(q.get("slopeDeg")),
                num(q.get("moisture")),
                num(q.get("ph")),
                num(q.get("ec")),
                q.getOrDefault("type", "farmland"));
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.stringify(result)));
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
