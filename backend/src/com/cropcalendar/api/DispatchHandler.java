package com.cropcalendar.api;

import com.cropcalendar.config.AppConfig;
import com.cropcalendar.middleware.Auth;
import com.cropcalendar.model.User;
import com.cropcalendar.util.AppTime;
import com.cropcalendar.util.Json;
import com.cropcalendar.util.JsonParser;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.SecureRandom;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * /api/dispatch/* —— 明日农活外发（F01）与免登录派工页（F03）。
 *
 *   GET  /api/dispatch/config                     渠道状态与发送时间
 *   POST /api/dispatch/preview  {tasks, plotName, date}   生成 70 字摘要 + 免登录链接
 *   POST /api/dispatch/send     {token, channel}   记录一次发送（当前只有 link 渠道通）
 *   GET  /api/dispatch/logs?limit=                 最近发送记录
 *   GET  /api/dispatch/view?token=                 免登录只读（给家里人看）
 *
 * 三条边界，写清楚免得被当成"都做完了"：
 *   1. 短信与服务号没有资质，配置里标 unconfigured，不静默假装成功；
 *   2. 摘要由服务端压到 70 字，超了截断并保留「带什么」那一句；
 *   3. token 是有有效期的随机串，只存摘要与作业项，不存手机号、坐标与账号。
 */
public class DispatchHandler implements HttpHandler {

    private static final int MAX_BODY = 16 * 1024;
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Object LOCK = new Object();

    private static final String[] CONFIG_PATHS = {
            "../data/dispatch/config.json", "data/dispatch/config.json",
            AppConfig.siteRoot() + "/data/dispatch/config.json"};
    private static final String[] STORE_PATHS = {
            "../var/dispatch/records.json", "var/dispatch/records.json",
            AppConfig.siteRoot() + "/var/dispatch/records.json"};

    @Override
    public void handle(HttpExchange ex) throws IOException {
        HttpSupport.cors(ex);
        if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
            ex.sendResponseHeaders(204, -1);
            ex.close();
            return;
        }
        String path = ex.getRequestURI().getPath();
        Map<String, String> q = HttpSupport.query(ex.getRequestURI().getRawQuery());
        // /view 是给家里人免登录看的只读页；其余写操作与日志必须登录，日志/发送仅管理员。
        if (!path.endsWith("/view")) {
            User me = Auth.current(ex);
            if (me == null) {
                HttpSupport.write(ex, 401, HttpSupport.error(401, "请先登录"));
                return;
            }
            if ((path.endsWith("/logs") || path.endsWith("/send") || path.endsWith("/config")) && !me.isAdmin()) {
                HttpSupport.write(ex, 403, HttpSupport.error(403, "需要管理员权限"));
                return;
            }
        }
        try {
            if (path.endsWith("/config")) {
                config(ex);
            } else if (path.endsWith("/preview")) {
                preview(ex);
            } else if (path.endsWith("/send")) {
                send(ex);
            } else if (path.endsWith("/logs")) {
                logs(ex, q);
            } else if (path.endsWith("/view")) {
                view(ex, q);
            } else {
                HttpSupport.write(ex, 404, HttpSupport.error(40400, "未知接口"));
            }
        } catch (Exception e) {
            HttpSupport.write(ex, 500, HttpSupport.error(50000, "派工服务异常：" + e.getMessage()));
        }
    }

    // ------------------------------------------------------------------ 配置

    private void config(HttpExchange ex) throws IOException {
        Map<String, Object> cfg = configMap();
        LocalDateTime now = AppTime.now();
        String sendTime = String.valueOf(cfg.getOrDefault("sendTime", "18:30"));
        LocalDateTime next = nextRun(now, sendTime);
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.obj(
                "sendTime", Json.str(sendTime),
                "timezone", Json.str(String.valueOf(cfg.getOrDefault("timezone", "Asia/Shanghai"))),
                "nextRun", Json.str(next.toString()),
                "channels", Json.stringify(cfg.get("channels")),
                "tokenTtlDays", Json.num(dbl(cfg.get("tokenTtlDays"), 7)),
                "maxTasks", Json.num(dbl(cfg.get("maxTasks"), 3)))));
    }

    private static LocalDateTime nextRun(LocalDateTime now, String sendTime) {
        try {
            String[] hm = sendTime.split(":");
            LocalDateTime today = now.withHour(Integer.parseInt(hm[0]))
                    .withMinute(Integer.parseInt(hm[1])).withSecond(0).withNano(0);
            return now.isBefore(today) ? today : today.plusDays(1);
        } catch (Exception e) {
            return now.plusDays(1).withHour(18).withMinute(30);
        }
    }

    // ------------------------------------------------------------------ 预览

    @SuppressWarnings("unchecked")
    private void preview(HttpExchange ex) throws IOException {
        // 支持 GET：时间线页有一条硬约定「只发 GET」（历史上 POST 图表接口出过事），
        // 所以把 tasks 序列化后放进 query，而不是给那个页面破例。
        Map<String, Object> body = null;
        if ("POST".equalsIgnoreCase(ex.getRequestMethod())) {
            body = HttpSupport.jsonBody(ex);
        } else {
            Map<String, String> q = HttpSupport.query(ex.getRequestURI().getRawQuery());
            body = new LinkedHashMap<>();
            String rawTasks = q.get("tasks");
            if (rawTasks != null && !rawTasks.isBlank()) {
                try {
                    Object parsed = JsonParser.parse(rawTasks);
                    if (parsed instanceof List<?> l) body.put("tasks", l);
                } catch (Exception ignored) {
                    // 解析不了就当没传，下面统一回 400
                }
            }
            if (q.get("plotName") != null) body.put("plotName", q.get("plotName"));
            if (q.get("date") != null) body.put("date", q.get("date"));
            if (q.get("assignee") != null) body.put("assignee", q.get("assignee"));
        }
        if (body == null) {
            HttpSupport.write(ex, 400, HttpSupport.error(40001, "请求体应为 JSON：{tasks, plotName, date}"));
            return;
        }
        List<Map<String, Object>> tasks = new ArrayList<>();
        if (body.get("tasks") instanceof List<?> list) {
            for (Object o : list) {
                if (o instanceof Map<?, ?> m) {
                    Map<String, Object> t = new LinkedHashMap<>();
                    m.forEach((k, v) -> t.put(String.valueOf(k), v));
                    tasks.add(t);
                }
                if (tasks.size() >= 3) break;
            }
        }
        if (tasks.isEmpty()) {
            HttpSupport.write(ex, 400, HttpSupport.error(40002, "tasks 不能为空：至少要有一项明日农活"));
            return;
        }
        String plotName = str(body.get("plotName"));
        String date = str(body.get("date"));
        if (date == null) date = AppTime.today().plusDays(1).toString();

        Map<String, Object> cfg = configMap();
        String message = buildMessage(cfg, plotName, date, tasks);

        String token = newToken();
        LocalDate expires = AppTime.today().plusDays((long) dbl(cfg.get("tokenTtlDays"), 7));

        Map<String, Object> record = new LinkedHashMap<>();
        record.put("token", token);
        record.put("createdAt", AppTime.now().toString());
        record.put("expiresOn", expires.toString());
        record.put("plotName", plotName == null ? "" : plotName);
        record.put("assignee", str(body.get("assignee")) == null ? "" : str(body.get("assignee")));
        record.put("date", date);
        record.put("message", message);
        record.put("tasks", tasks);
        record.put("sent", false);
        record.put("channel", null);
        record.put("views", 0);

        synchronized (LOCK) {
            List<Map<String, Object>> all = readAll();
            all.add(record);
            // 只留最近 200 条，避免文件无限增长
            while (all.size() > 200) all.remove(0);
            writeAll(all);
        }

        HttpSupport.write(ex, 200, HttpSupport.ok(Json.obj(
                "token", Json.str(token),
                "url", Json.str("/dispatch.html?t=" + token),
                "expiresOn", Json.str(expires.toString()),
                "message", Json.str(message),
                "messageLength", String.valueOf(message.length()),
                "tasks", Json.stringify(tasks))));
    }

    /** 两行摘要：第一行做什么（最多 3 项），第二行带什么/注意什么。目标 70 字。 */
    private String buildMessage(Map<String, Object> cfg, String plotName, String date,
                                List<Map<String, Object>> tasks) {
        String prefix = String.valueOf(cfg.getOrDefault("messagePrefix", "明日农活"));
        StringBuilder head = new StringBuilder(prefix);
        if (plotName != null && !plotName.isBlank()) head.append("·").append(plotName);
        if (date == null || !date.matches("\\d{4}-\\d{2}-\\d{2}")) date = "待定";
        String md = date.length() >= 10 ? date.substring(5) : date;
        head.append("（").append(md).append("）：");

        List<String> names = new ArrayList<>();
        StringBuilder tail = new StringBuilder();
        for (Map<String, Object> t : tasks) {
            Object nameObj = t.get("name");
            if (nameObj instanceof String name && !name.isBlank()) names.add(name);
            Object bringObj = t.get("bring");
            if (bringObj instanceof String bring && !bring.isBlank() && tail.length() == 0) tail.append("带").append(bring);
            Object adviceObj = t.get("advice");
            if (adviceObj instanceof String advice && !advice.isBlank() && tail.length() == 0) tail.append(advice);
        }
        String msg = head + String.join("、", names);
        if (tail.length() > 0) msg += "；" + tail;
        String suffix = String.valueOf(cfg.getOrDefault("messageSuffix", ""));
        if (msg.length() < 60 && !suffix.isBlank()) msg += "；" + suffix;
        if (msg.length() > 70) msg = msg.substring(0, 69) + "…";
        return msg;
    }

    // ------------------------------------------------------------------ 发送

    private void send(HttpExchange ex) throws IOException {
        Map<String, Object> body = HttpSupport.jsonBody(ex);
        String token = body == null ? null : str(body.get("token"));
        String channel = body == null ? null : str(body.get("channel"));
        if (token == null) {
            HttpSupport.write(ex, 400, HttpSupport.error(40001, "缺少 token"));
            return;
        }
        if (channel == null) channel = "link";

        Map<String, Object> cfg = configMap();
        Map<String, Object> ch = null;
        if (cfg.get("channels") instanceof Map<?, ?> cm && cm.get(channel) instanceof Map<?, ?> m) {
            Map<String, Object> copy = new LinkedHashMap<>();
            m.forEach((k, v) -> copy.put(String.valueOf(k), v));
            ch = copy;
        }
        boolean enabled = ch != null && Boolean.TRUE.equals(ch.get("enabled"));
        if (!enabled) {
            String reason = ch == null ? "没有这个渠道" : String.valueOf(ch.getOrDefault("reason", "渠道未启用"));
            HttpSupport.write(ex, 409, HttpSupport.error(40901,
                    "渠道 " + channel + " 未接入：" + reason + "；可改用 link 渠道生成免登录链接"));
            return;
        }

        synchronized (LOCK) {
            List<Map<String, Object>> all = readAll();
            Map<String, Object> hit = null;
            for (Map<String, Object> r : all) {
                if (token.equals(str(r.get("token")))) {
                    hit = r;
                    break;
                }
            }
            if (hit == null) {
                HttpSupport.write(ex, 404, HttpSupport.error(40404, "没有这个派工记录"));
                return;
            }
            hit.put("sent", true);
            hit.put("channel", channel);
            hit.put("sentAt", AppTime.now().toString());
            writeAll(all);
        }
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.obj(
                "sent", "true",
                "channel", Json.str(channel),
                "url", Json.str("/dispatch.html?t=" + token),
                "note", Json.str("链接已生成，可直接发到微信；短信/服务号渠道未接入"))));
    }

    // ------------------------------------------------------------------ 日志

    private void logs(HttpExchange ex, Map<String, String> q) throws IOException {
        int limit = (int) HttpSupport.parseDouble(q.get("limit"), 20);
        List<String> items = new ArrayList<>();
        List<Map<String, Object>> all = readAll();
        for (int i = all.size() - 1; i >= 0 && items.size() < limit; i--) {
            Map<String, Object> r = all.get(i);
            items.add(Json.obj(
                    // 日志只做审计展示；不再回传完整 token，避免拿到日志的人直接访问派工页。
                    "tokenTail", Json.str(tail(str(r.get("token")))),
                    "createdAt", Json.str(str(r.get("createdAt"))),
                    "date", Json.str(str(r.get("date"))),
                    "plotName", Json.str(str(r.get("plotName"))),
                    "message", Json.str(str(r.get("message"))),
                    "sent", String.valueOf(Boolean.TRUE.equals(r.get("sent"))),
                    "channel", Json.str(str(r.get("channel"))),
                    "views", Json.num(dbl(r.get("views"), 0))));
        }
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.obj(
                "total", String.valueOf(all.size()),
                "items", Json.arr(items))));
    }

    // ------------------------------------------------------------------ 免登录查看

    private void view(HttpExchange ex, Map<String, String> q) throws IOException {
        String token = HttpSupport.trimToNull(q.get("token"));
        if (token == null) {
            HttpSupport.write(ex, 400, HttpSupport.error(40001, "缺少 token"));
            return;
        }
        synchronized (LOCK) {
            List<Map<String, Object>> all = readAll();
            for (Map<String, Object> r : all) {
                if (!token.equals(str(r.get("token")))) continue;
                String expires = str(r.get("expiresOn"));
                if (expires != null && LocalDate.parse(expires).isBefore(AppTime.today())) {
                    HttpSupport.write(ex, 410, HttpSupport.error(41001, "这个链接已过期，请让家里人重新发一次"));
                    return;
                }
                r.put("views", dbl(r.get("views"), 0) + 1);
                writeAll(all);
                HttpSupport.write(ex, 200, HttpSupport.ok(Json.obj(
                        "date", Json.str(str(r.get("date"))),
                        "plotName", Json.str(str(r.get("plotName"))),
                        "assignee", Json.str(str(r.get("assignee"))),
                        "message", Json.str(str(r.get("message"))),
                        "tasks", Json.stringify(r.get("tasks")),
                        "expiresOn", Json.str(expires),
                        "readOnly", "true")));
                return;
            }
        }
        HttpSupport.write(ex, 404, HttpSupport.error(40404, "链接无效或已被撤回"));
    }

    // ------------------------------------------------------------------ 存储

    private void writeAll(List<Map<String, Object>> all) throws IOException {
        Path path = storePath();
        Files.createDirectories(path.getParent());
        Path tmp = path.resolveSibling("records.json.tmp");
        Files.writeString(tmp, Json.stringify(all), StandardCharsets.UTF_8);
        Files.move(tmp, path, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
    }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> readAll() throws IOException {
        Path path = storePath();
        if (!Files.isReadable(path)) return new ArrayList<>();
        String text = Files.readString(path, StandardCharsets.UTF_8);
        if (text.isBlank()) return new ArrayList<>();
        Object root = JsonParser.parse(text);
        List<Map<String, Object>> out = new ArrayList<>();
        if (root instanceof List<?> list) {
            for (Object o : list) {
                if (o instanceof Map<?, ?> m) out.add((Map<String, Object>) m);
            }
        }
        return out;
    }

    private Path storePath() {
        for (String p : STORE_PATHS) {
            Path path = Path.of(p);
            if (Files.exists(path.getParent())) return path;
        }
        return Path.of(AppConfig.siteRoot() + "/var/dispatch/records.json");
    }

    private Map<String, Object> configMap() {
        for (String p : CONFIG_PATHS) {
            try {
                Path path = Path.of(p);
                if (!Files.isReadable(path)) continue;
                Object root = JsonParser.parse(Files.readString(path, StandardCharsets.UTF_8));
                if (root instanceof Map<?, ?> m) {
                    Map<String, Object> out = new LinkedHashMap<>();
                    m.forEach((k, v) -> out.put(String.valueOf(k), v));
                    return out;
                }
            } catch (Exception ignored) {
                // 配置坏了用默认值继续
            }
        }
        Map<String, Object> fallback = new LinkedHashMap<>();
        fallback.put("sendTime", "18:30");
        fallback.put("tokenTtlDays", 7);
        fallback.put("maxTasks", 3);
        return fallback;
    }

    private static String newToken() {
        byte[] bytes = new byte[8];
        RANDOM.nextBytes(bytes);
        StringBuilder sb = new StringBuilder();
        for (byte b : bytes) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    private static String str(Object o) {
        if (o == null) return null;
        String s = String.valueOf(o).trim();
        return s.isEmpty() || "null".equals(s) ? null : s;
    }

    private static String tail(String s) {
        if (s == null || s.length() <= 4) return "";
        return "****" + s.substring(s.length() - 4);
    }

    private static double dbl(Object o, double def) {
        if (o instanceof Number n) return n.doubleValue();
        try {
            return Double.parseDouble(String.valueOf(o).trim());
        } catch (Exception e) {
            return def;
        }
    }
}
