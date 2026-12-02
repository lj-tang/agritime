package com.cropcalendar.api;

import com.cropcalendar.util.AppTime;
import com.cropcalendar.compute.ComputeStub;
import com.cropcalendar.config.AppConfig;
import com.cropcalendar.util.Json;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * GET /health —— 全队的「心跳」。
 * GET /api/health/detail —— A8: 运维详情（缓存状态、作物数、LLM 配置等）。
 */
public class HealthHandler implements HttpHandler {

    private static final DateTimeFormatter TS = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final String STARTED_AT = AppTime.now().format(TS);
    private static final String VERSION = "0.2.0";  // K14：health 与 health/detail 统一版本

    /** 核心数据快照时间：读作物属性库的 generatedAt，前端据此显示"数据截至"，不把快照说成实时。 */
    private static String dataAsOf() {
        try {
            Path p = Path.of(AppConfig.adminFsRoot(), "data/crop-base/properties.json");
            if (!Files.exists(p)) return "";
            String txt = Files.readString(p);
            int i = txt.indexOf("\"generatedAt\"");
            if (i < 0) return "";
            int a = txt.indexOf('"', i + 13);
            int b = txt.indexOf('"', a + 1);
            return (a >= 0 && b > a) ? txt.substring(a + 1, b) : "";
        } catch (Exception e) {
            return "";
        }
    }

    @Override
    public void handle(HttpExchange ex) throws IOException {
        HttpSupport.cors(ex);

        if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
            ex.sendResponseHeaders(204, -1);
            ex.close();
            return;
        }

        boolean detail = ex.getRequestURI().getPath().contains("detail");
        String body;
        if (detail) {
            int cropCount = ComputeStub.listCropInfos().size();
            int protocolCount = ComputeStub.protocolCount();
            int llmCachedCount = ComputeStub.llmCachedCount();
            body = Json.obj(
                    "status", Json.str("ok"),
                    "service", Json.str("crop-calendar-api"),
                    "version", Json.str(VERSION),
                    "computeLayer", Json.str(AppConfig.mockMode() ? "mock" : "real"),
                    "upstreamTimeoutMs", String.valueOf(AppConfig.upstreamTimeoutMs()),
                    "llmTimeoutMs", String.valueOf(AppConfig.llmTimeoutMs()),
                    "cacheTtlSeconds", String.valueOf(AppConfig.cacheTtlSeconds()),
                    "weatherWindowDays", String.valueOf(AppConfig.weatherWindowDays()),
                    "cropCount", String.valueOf(cropCount),
                    "protocolCount", String.valueOf(protocolCount),
                    "llmCachedCount", String.valueOf(llmCachedCount),
                    "llmModel", Json.str(AppConfig.llmModel()),
                    "dataAsOf", Json.str(dataAsOf()),
                    "startedAt", Json.str(STARTED_AT),
                    "now", Json.str(AppTime.now().format(TS))
            );
        } else {
            body = Json.obj(
                    "status", Json.str("ok"),
                    "service", Json.str("crop-calendar-api"),
                    "version", Json.str(VERSION),
                    "computeLayer", Json.str(AppConfig.mockMode() ? "mock（乙未交付）" : "real"),
                    "upstreamTimeoutMs", String.valueOf(AppConfig.upstreamTimeoutMs()),
                    "startedAt", Json.str(STARTED_AT),
                    "now", Json.str(AppTime.now().format(TS))
            );
        }
        HttpSupport.write(ex, 200, body);
    }
}
