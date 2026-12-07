package com.cropcalendar.api;

import com.sun.net.httpserver.HttpExchange;

import java.io.IOException;
import java.io.OutputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * HTTP 层的小工具：CORS、响应写出、query 解析。
 * 全部是骨架服务的基础设施，与业务无关。
 */
final class HttpSupport {

    /**
     * CORS：默认同源（不输出 Access-Control-Allow-Origin）。
     *
     * 站点自己的页面与 nginx 同源，根本不需要 CORS 头；以前统一放 * 是为了
     * 早期「成员1 的页面跑在 5173 端口」的场景。现在只有两种合法跨源：
     *   1. file:// 双击打开的「救生索」（Origin: null）—— 直连本地 8080 读公开数据；
     *   2. 本地跨端口调试（localhost / 127.0.0.1 的任意端口，如 dev-server 3000）；
     *   3. 显式配置的 CORS_ALLOW_ORIGIN。
     * 其余来源一律不返回 CORS 头，浏览器即拒绝跨源读取。
     * 注意：登录态是 SameSite=Lax 的 Cookie，且从不发 Allow-Credentials，
     * 跨源请求本来就带不上 Cookie，这里只是不放宽「读公开响应」的口子。
     */
    static void cors(HttpExchange ex) {
        String origin = ex.getRequestHeaders().getFirst("Origin");
        if (origin != null && originAllowed(origin)) {
            ex.getResponseHeaders().set("Access-Control-Allow-Origin", origin);
            ex.getResponseHeaders().add("Vary", "Origin");
            ex.getResponseHeaders().set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
            ex.getResponseHeaders().set("Access-Control-Allow-Headers", "Content-Type");
        }
        ex.getResponseHeaders().set("Cache-Control", "no-store");
    }

    private static boolean originAllowed(String origin) {
        // file:// 页面（双击打开）的 Origin 是字符串 "null"
        if ("null".equals(origin)) return true;
        // 本地开发：dev-server / 静态服务跑在 localhost 任意端口
        if (origin.matches("^https?://(localhost|127\\.0\\.0\\.1)(:\\d+)?$")) return true;
        String allow = com.cropcalendar.config.AppConfig.corsAllowOrigin();
        return !allow.isBlank() && allow.equals(origin);
    }

    /**
     * 统一按 UTF-8 写出 JSON。
     * 客户端提前断开（刷新、切页、超时取消）时 JDK 会抛 Broken pipe / insufficient bytes，
     * 这不是服务端错误，静默关闭即可；否则 app.err.log 会被这类堆栈刷满，
     * 真正的问题反而被淹掉。
     */
    static void write(HttpExchange ex, int status, String body) {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        try {
            ex.sendResponseHeaders(status, bytes.length);
            try (OutputStream os = ex.getResponseBody()) {
                os.write(bytes);
            }
        } catch (IOException clientGone) {
            // 连接已断，无需再回写任何内容
        } finally {
            ex.close();
        }
    }

    /**
     * D2：全站唯一的 405 出口。HTTP 状态 405，业务码统一为数字 40500。
     * 不再出现 "405" / "40500" 字符串 / {"error":...} 三种写法。
     */
    static void methodNotAllowed(HttpExchange ex, String allowed) {
        String msg = allowed == null || allowed.isBlank()
                ? "方法不允许（40500）" : "方法不允许（40500）：" + allowed;
        write(ex, 405, error(40500, msg));
    }

    /**
     * D3：Handler 入口显式限制方法。调用前请自行处理 OPTIONS 预检。
     * 返回 false 时已经写出 405，调用方应立即 return。
     */
    static boolean requireMethod(HttpExchange ex, String... allowed) {
        String method = ex.getRequestMethod().toUpperCase();
        for (String a : allowed) {
            if (a.equalsIgnoreCase(method)) return true;
        }
        methodNotAllowed(ex, String.join(" / ", allowed));
        return false;
    }

    /** 解析 ?a=1&b=2，自动做 URL 解码（中文作物名靠它） */
    static Map<String, String> query(String rawQuery) {
        Map<String, String> m = new HashMap<>();
        if (rawQuery == null || rawQuery.isBlank()) {
            return m;
        }
        for (String pair : rawQuery.split("&")) {
            if (pair.isBlank()) continue;
            int i = pair.indexOf('=');
            if (i <= 0) continue;
            try {
                String k = URLDecoder.decode(pair.substring(0, i), StandardCharsets.UTF_8);
                String v = URLDecoder.decode(pair.substring(i + 1), StandardCharsets.UTF_8);
                m.put(k, v);
            } catch (IllegalArgumentException badEncoding) {
                // 畸形百分号编码（如 %ZZ）不应把连接直接打挂；跳过这对参数，其余照常处理。
                // 调用方会对缺失的必填参数返回 400。
            }
        }
        return m;
    }

    static String trimToNull(String s) {
        if (s == null) return null;
        String t = s.trim();
        return t.isEmpty() ? null : t;
    }

    /** 读请求体（UTF-8）。上限 64KB —— 账号接口不该有更大的载荷 */
    static String body(HttpExchange ex) throws IOException {
        return body(ex, 64 * 1024);
    }

    /** 限量读请求体（UTF-8），最多 maxBytes；超限抛 IOException("请求体过大") */
    static String body(HttpExchange ex, int maxBytes) throws IOException {
        return new String(bodyBytes(ex, maxBytes), StandardCharsets.UTF_8);
    }

    /** 限量读请求体原始字节，最多 maxBytes；超限抛 IOException("请求体过大") */
    static byte[] bodyBytes(HttpExchange ex, int maxBytes) throws IOException {
        // 先看 Content-Length：超限直接拒，不把整个 body 读进内存（防大载荷打爆内存）
        String cl = ex.getRequestHeaders().getFirst("Content-Length");
        if (cl != null && !cl.isBlank()) {
            try {
                if (Long.parseLong(cl.trim()) > maxBytes) {
                    throw new IOException("请求体过大");
                }
            } catch (NumberFormatException ignored) {
                // Content-Length 不可信（可能是分块传输），下面按实际读取兜底
            }
        }
        // 最多读 maxBytes+1：多出的那 1 字节用于判断是否超限，而不是靠 readAllBytes 全量吞下
        byte[] bytes = ex.getRequestBody().readNBytes(maxBytes + 1);
        if (bytes.length > maxBytes) {
            throw new IOException("请求体过大");
        }
        return bytes;
    }

    /** 读请求体并解析成对象；不是合法 JSON 对象时返回 null，由调用方回 400 */
    @SuppressWarnings("unchecked")
    static Map<String, Object> jsonBody(HttpExchange ex) throws IOException {
        String text = body(ex);
        if (text.isBlank()) return null;
        try {
            Object root = com.cropcalendar.util.JsonParser.parse(text);
            return root instanceof Map<?, ?> m ? (Map<String, Object>) m : null;
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    /** 取 JSON 对象里的字符串字段，缺省返回空串 */
    static String field(Map<String, Object> m, String key) {
        if (m == null) return "";
        Object v = m.get(key);
        return v instanceof String s ? s.trim() : "";
    }

    /** 统一的成功响应 */
    static String ok(String dataJson) {
        return "{\"code\":0,\"message\":\"ok\",\"data\":" + dataJson + "}";
    }

    /** 统一的错误响应 */
    static String error(int code, String message) {
        return "{\"code\":" + code + ",\"message\":"
                + com.cropcalendar.util.Json.str(message) + ",\"data\":null}";
    }

    /**
     * D1 兼容出口：部分老前端读 {"error":...}（如 my-plots.js 的错误分支），
     * 形状仍由 HttpSupport 统一生成，避免各 Handler 手写 JSON 产生漂移。
     */
    static String compatError(String message) {
        return "{\"error\":" + com.cropcalendar.util.Json.str(message) + "}";
    }

    static String compatError(String code, String message) {
        return "{\"error\":" + com.cropcalendar.util.Json.str(code)
                + ",\"message\":" + com.cropcalendar.util.Json.str(message) + "}";
    }

    static double parseDouble(String s, double fallback) {
        if (s == null || s.isBlank()) return fallback;
        try {
            double v = Double.parseDouble(s.trim());
            return Double.isFinite(v) ? v : fallback;
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private HttpSupport() {
    }
}
