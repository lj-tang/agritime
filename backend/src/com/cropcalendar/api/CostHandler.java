package com.cropcalendar.api;

import com.cropcalendar.service.crop.CropCost;
import com.cropcalendar.util.Json;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.util.Map;

/**
 * /api/cost —— 种植业收支账与保本价（F04）。
 *
 * POST { costs:{seed,baseFertilizer,...}, yieldKgPerMu, pricePerKg, priceDate, kgToJin }
 * 返回 {code:0, message:'ok', data:CropCost.calc(...)}。
 *
 * 与渔业 /api/industry/cost 各自独立：一个是养殖模型，一个是种植八项账，口径不同。
 * 纯计算无副作用，匿名可用（数据由前端带上来）。
 */
public class CostHandler implements HttpHandler {

    @Override
    public void handle(HttpExchange ex) throws IOException {
        HttpSupport.cors(ex);
        if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
            ex.sendResponseHeaders(204, -1);
            ex.close();
            return;
        }
        if (!"POST".equalsIgnoreCase(ex.getRequestMethod())) {
            HttpSupport.write(ex, 405, HttpSupport.error(40500, "仅支持 POST"));
            return;
        }
        Map<String, Object> body = HttpSupport.jsonBody(ex);
        if (body == null) {
            HttpSupport.write(ex, 400, HttpSupport.error(40001, "请求体需为 JSON 对象"));
            return;
        }
        Object costs = body.get("costs");
        Map<String, Object> result = CropCost.calc(
                costs instanceof Map<?, ?> ? cast(costs) : Map.of(),
                body.get("yieldKgPerMu"), body.get("pricePerKg"),
                HttpSupport.field(body, "priceDate"), body.get("kgToJin"));
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.stringify(result)));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> cast(Object o) {
        Map<String, Object> out = new java.util.LinkedHashMap<>();
        ((Map<?, ?>) o).forEach((k, v) -> out.put(String.valueOf(k), v));
        return out;
    }
}
