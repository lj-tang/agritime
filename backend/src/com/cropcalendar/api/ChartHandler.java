package com.cropcalendar.api;

import com.cropcalendar.compute.LlmService;
import com.cropcalendar.util.JsonParser;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * POST /api/chart —— 异步获取大模型生成的图表数据与卡通配文。
 *
 * D1/D4：所有业务响应统一走 HttpSupport.write（自动 close、吞掉客户端断连），
 * 用 responded 标志避免「sendResponseHeaders 之后异常 → catch 再写 500」导致
 * "headers already sent"。图表 JSON 本身保持上游原样，不改形状。
 */
public class ChartHandler implements HttpHandler {

    /** A5: 同作物图表数据内存缓存，二次请求 < 0.5s */
    private static final ConcurrentHashMap<String, String> CHART_CACHE = new ConcurrentHashMap<>();

    @Override
    public void handle(HttpExchange ex) throws IOException {
        HttpSupport.cors(ex);

        if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
            ex.sendResponseHeaders(204, -1);
            ex.close();
            return;
        }
        if (!HttpSupport.requireMethod(ex, "POST")) return;

        boolean responded = false;
        try {
            String body = HttpSupport.body(ex);
            Object parsed = JsonParser.parse(body);
            String crop = "";
            int totalDays = 200;
            if (parsed instanceof Map<?, ?> m) {
                Object c = m.get("crop");
                if (c != null) crop = c.toString();
                Object d = m.get("totalDays");
                if (d instanceof Number n) totalDays = n.intValue();
            }

            String key = crop + ":" + totalDays;
            String chartJson = CHART_CACHE.get(key);
            if (chartJson == null) {
                chartJson = LlmService.generateChartData(crop, totalDays);
                if (chartJson != null) CHART_CACHE.put(key, chartJson);
            }
            if (chartJson == null) {
                HttpSupport.write(ex, 500, HttpSupport.error(50001, "大模型生成失败"));
            } else {
                HttpSupport.write(ex, 200, chartJson);
            }
            responded = true;
        } catch (Exception e) {
            if (!responded) {
                HttpSupport.write(ex, 500, HttpSupport.error(50002, "图表服务异常: " + e.getMessage()));
                responded = true;
            }
        } finally {
            if (!responded) ex.close();
        }
    }
}
