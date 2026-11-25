package com.cropcalendar.api;

import com.cropcalendar.service.crop.WorkLogStats;
import com.cropcalendar.util.Json;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.util.Map;

/**
 * /api/worklog/stats —— 作业回填三统计（F05）。
 *
 * POST { records:[{nodeId,status,reason,actualDate,plannedDate,avoidedBadWeather}, ...] }
 * 纯计算，不落库：回填记录由前端持有一份（与 nodeDone / 改期档案一致的本地策略），
 * 需要统计时整体POST上来算。 anonymity 友好，无副作用。
 */
public class WorkLogHandler implements HttpHandler {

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
        Map<String, Object> stats = WorkLogStats.calc(body.get("records"));
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.stringify(stats)));
    }
}
