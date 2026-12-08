package com.cropcalendar.api;

import com.cropcalendar.config.AppConfig;
import com.cropcalendar.middleware.Auth;
import com.cropcalendar.model.User;
import com.cropcalendar.service.crop.WorkLogStats;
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
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * /api/completion —— 时间线作业回填三态（F05）的持久化端点。
 *
 * 前端 completion.js 一直在调这个路径，但服务端只注册了 /api/worklog（纯计算），
 * 导致「完成 / 延期 / 跳过」全部静默失败。这里补持久化：
 *   GET  /api/completion/list?crop=&sowDate=
 *   GET  /api/completion/stats?crop=&sowDate=&planned=
 *   POST /api/completion  {key,nodeId,status,crop,sowDate,plannedDate,reason,shiftDays,avoidedBadWeather}
 * 记录按用户隔离，不落敏感坐标。
 */
public class CompletionHandler implements HttpHandler {
    private static final Object LOCK = new Object();

    @Override
    public void handle(HttpExchange ex) throws IOException {
        HttpSupport.cors(ex);
        if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
            ex.sendResponseHeaders(204, -1);
            ex.close();
            return;
        }
        User me = Auth.current(ex);
        if (me == null) {
            HttpSupport.write(ex, 401, HttpSupport.error(401, "请先登录"));
            return;
        }
        String path = ex.getRequestURI().getPath();
        if (path.endsWith("/list")) {
            if (!HttpSupport.requireMethod(ex, "GET")) return;
            list(ex, me);
        } else if (path.endsWith("/stats")) {
            if (!HttpSupport.requireMethod(ex, "GET")) return;
            stats(ex, me);
        } else if (path.endsWith("/completion") || path.endsWith("/completion/")) {
            if (!HttpSupport.requireMethod(ex, "POST")) return;
            post(ex, me);
        } else {
            HttpSupport.write(ex, 404, HttpSupport.error(404, "接口不存在"));
        }
    }

    private void list(HttpExchange ex, User me) throws IOException {
        Map<String, String> q = HttpSupport.query(ex.getRequestURI().getRawQuery());
        String crop = HttpSupport.trimToNull(q.get("crop")) == null ? "" : q.get("crop").trim();
        String sow = HttpSupport.trimToNull(q.get("sowDate")) == null ? "" : q.get("sowDate").trim();
        List<String> items = new ArrayList<>();
        for (Map<String, Object> r : readAll()) {
            if (!me.id().equals(str(r.get("userId")))) continue;
            if (!crop.isEmpty() && !crop.equals(str(r.get("crop")))) continue;
            if (!sow.isEmpty() && !sow.equals(str(r.get("sowDate")))) continue;
            items.add(Json.stringify(publicRecord(r)));
        }
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.obj("records", Json.arr(items))));
    }

    private void stats(HttpExchange ex, User me) throws IOException {
        Map<String, String> q = HttpSupport.query(ex.getRequestURI().getRawQuery());
        String crop = HttpSupport.trimToNull(q.get("crop")) == null ? "" : q.get("crop").trim();
        String sow = HttpSupport.trimToNull(q.get("sowDate")) == null ? "" : q.get("sowDate").trim();
        List<Object> records = new ArrayList<>();
        for (Map<String, Object> r : readAll()) {
            if (!me.id().equals(str(r.get("userId")))) continue;
            if (!crop.isEmpty() && !crop.equals(str(r.get("crop")))) continue;
            if (!sow.isEmpty() && !sow.equals(str(r.get("sowDate")))) continue;
            records.add(r);
        }
        Map<String, Object> out = WorkLogStats.calc(records);
        out.put("sampleNote", out.get("sampleHint"));
        out.put("formulas", "planCompletionRate=done/sample；weatherDelayRatio=delayedByWeather/delayed；avoidanceRate=avoided/done");
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.stringify(out)));
    }

    private void post(HttpExchange ex, User me) throws IOException {
        Map<String, Object> body;
        try {
            Object parsed = JsonParser.parse(HttpSupport.body(ex));
            if (!(parsed instanceof Map<?, ?> m)) throw new IllegalArgumentException("请求体必须是 JSON 对象");
            body = (Map<String, Object>) m;
        } catch (Exception e) {
            HttpSupport.write(ex, 400, HttpSupport.error(40001, "JSON 请求体解析失败：" + e.getMessage()));
            return;
        }
        String status = str(body.get("status"));
        if (!"done".equals(status) && !"delayed".equals(status) && !"skipped".equals(status)) {
            HttpSupport.write(ex, 400, HttpSupport.error(40001, "status 只能是 done / delayed / skipped"));
            return;
        }
        String key = str(body.get("key"));
        if (key == null || key.isEmpty()) {
            key = str(body.get("crop")) + "|" + str(body.get("sowDate")) + "|"
                    + str(body.get("nodeId")) + "|" + str(body.get("plannedDate"));
        }
        Map<String, Object> rec = new LinkedHashMap<>();
        rec.put("key", key);
        rec.put("userId", me.id());
        rec.put("nodeId", str(body.get("nodeId")));
        rec.put("crop", str(body.get("crop")));
        rec.put("sowDate", str(body.get("sowDate")));
        rec.put("plannedDate", str(body.get("plannedDate")));
        rec.put("actualDate", str(body.get("actualDate")));
        rec.put("status", status);
        rec.put("reason", str(body.get("reason")));
        double shiftDays = HttpSupport.parseDouble(str(body.get("shiftDays")), 0);
        if (!Double.isFinite(shiftDays) || shiftDays < 0 || shiftDays > 3650) {
            HttpSupport.write(ex, 400, HttpSupport.error(400, "shiftDays 必须是 0~3650 的数字"));
            return;
        }
        rec.put("shiftDays", (long) shiftDays);
        rec.put("avoidedBadWeather", Boolean.TRUE.equals(body.get("avoidedBadWeather")));
        rec.put("updatedAt", AppTime.now().toString());

        final String recordKey = key;
        // 读-改-写必须整体加锁，否则两个并发回填会互相覆盖，list 也可能读到半写文件。
        synchronized (LOCK) {
            List<Map<String, Object>> all = readAll();
            all.removeIf(r -> recordKey.equals(str(r.get("key"))) && me.id().equals(str(r.get("userId"))));
            all.add(rec);
            writeAll(all);
        }
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.obj("record", Json.stringify(publicRecord(rec)))));
    }

    private static Map<String, Object> publicRecord(Map<String, Object> r) {
        Map<String, Object> out = new LinkedHashMap<>();
        for (String k : new String[]{"key", "nodeId", "crop", "sowDate", "plannedDate", "actualDate",
                "status", "reason", "shiftDays", "avoidedBadWeather", "updatedAt"}) {
            out.put(k, r.get(k));
        }
        return out;
    }

    private static Path storePath() throws IOException {
        Path p;
        if (Files.isDirectory(Path.of("backend"))) p = Path.of("backend/var/completion/records.json");
        else if (Files.isDirectory(Path.of("../backend"))) p = Path.of("../backend/var/completion/records.json");
        else p = Path.of(AppConfig.siteRoot() + "/backend/var/completion/records.json");
        Path parent = p.toAbsolutePath().getParent();
        if (parent != null) Files.createDirectories(parent);
        return p;
    }

    private static List<Map<String, Object>> readAll() throws IOException {
        synchronized (LOCK) { return readAllUnlocked(); }
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> readAllUnlocked() throws IOException {
        Path path = storePath();
        if (!Files.isReadable(path)) return new ArrayList<>();
        try {
            Object root = JsonParser.parse(Files.readString(path, StandardCharsets.UTF_8));
            List<?> arr = root instanceof List<?> l ? l
                    : (root instanceof Map<?, ?> m && m.get("records") instanceof List<?> r ? r : List.of());
            List<Map<String, Object>> out = new ArrayList<>();
            for (Object o : arr) if (o instanceof Map<?, ?> m) {
                Map<String, Object> item = new LinkedHashMap<>();
                m.forEach((k, v) -> item.put(String.valueOf(k), v));
                out.add(item);
            }
            return out;
        } catch (Exception e) {
            System.err.println("[completion] 读取记录失败：" + e.getMessage());
            return new ArrayList<>();
        }
    }

    private static void writeAll(List<Map<String, Object>> all) throws IOException {
        List<String> items = new ArrayList<>();
        for (Map<String, Object> r : all) items.add(Json.stringify(r));
        Path p = storePath();
        Path tmp = p.resolveSibling(p.getFileName() + ".tmp");
        Files.writeString(tmp, Json.obj("records", Json.arr(items)), StandardCharsets.UTF_8);
        try {
            Files.move(tmp, p, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (IOException e) {
            Files.move(tmp, p, StandardCopyOption.REPLACE_EXISTING);
        }
    }

    private static String str(Object o) {
        return o == null ? null : String.valueOf(o);
    }
}
