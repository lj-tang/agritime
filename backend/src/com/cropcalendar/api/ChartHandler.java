package com.cropcalendar.api;

import com.cropcalendar.compute.LlmService;
import com.cropcalendar.util.JsonParser;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * POST /api/chart —— 异步获取大模型生成的图表数据与卡通配文。
 *
 * D1/D4：所有业务响应统一走 HttpSupport.write（自动 close、吞掉客户端断连），
 * 用 responded 标志避免「sendResponseHeaders 之后异常 → catch 再写 500」导致
 * "headers already sent"。图表 JSON 本身保持上游原样，不改形状。
 */
public class ChartHandler implements HttpHandler {

    /** A5: 同作物图表数据内存缓存，二次请求 < 0.5s；有上限+TTL，避免无界增长与陈旧配文。 */
    private static final int MAX_CACHE = 64;
    private static final long TTL_MS = 10 * 60 * 1000L;
    private static final LinkedHashMap<String, Cached> CHART_CACHE =
            new LinkedHashMap<>(16, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, Cached> eldest) {
                    return size() > MAX_CACHE;
                }
            };

    private record Cached(String json, long at) {
    }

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
            Object parsed;
            try {
                parsed = JsonParser.parse(body);
            } catch (RuntimeException badJson) {
                HttpSupport.write(ex, 400, HttpSupport.error(40001, "请求体不是合法 JSON"));
                responded = true;
                return;
            }
            String crop = "";
            int totalDays = 200;
            if (parsed instanceof Map<?, ?> m) {
                Object c = m.get("crop");
                if (c != null) crop = c.toString().trim();
                Object d = m.get("totalDays");
                if (d instanceof Number n) totalDays = n.intValue();
            }
            if (crop.isEmpty()) {
                HttpSupport.write(ex, 400, HttpSupport.error(40001, "缺少 crop"));
                responded = true;
                return;
            }
            totalDays = Math.max(1, Math.min(400, totalDays));

            String key = crop + ":" + totalDays;
            Cached hit;
            synchronized (CHART_CACHE) {
                hit = CHART_CACHE.get(key);
            }
            String chartJson = hit != null && System.currentTimeMillis() - hit.at() < TTL_MS ? hit.json() : null;
            if (chartJson == null) {
                chartJson = LlmService.generateChartData(crop, totalDays);
                if (chartJson != null) {
                    synchronized (CHART_CACHE) {
                        CHART_CACHE.put(key, new Cached(chartJson, System.currentTimeMillis()));
                    }
                }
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
