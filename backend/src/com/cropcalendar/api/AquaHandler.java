package com.cropcalendar.api;

import com.cropcalendar.config.AppConfig;
import com.cropcalendar.middleware.Auth;
import com.cropcalendar.model.User;
import com.cropcalendar.service.aqua.AquaSuitability;
import com.cropcalendar.service.aqua.SpeciesCatalog;
import com.cropcalendar.util.Json;
import com.cropcalendar.util.JsonParser;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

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
    private static final Object TREATMENT_LOCK = new Object();

    @Override
    public void handle(HttpExchange ex) throws IOException {
        HttpSupport.cors(ex);
        if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
            ex.sendResponseHeaders(204, -1);
            ex.close();
            return;
        }
        // D3：入口显式限制方法。以前 PUT/DELETE 会误走到 site-evaluate 返回 200。
        if (!HttpSupport.requireMethod(ex, "GET", "POST", "DELETE")) return;
        String path = ex.getRequestURI().getPath();
        if (path.endsWith("/site-evaluate")) {
            siteEvaluate(ex);
        } else if (path.endsWith("/screen")) {
            if (HttpSupport.requireMethod(ex, "GET")) screen(ex);
        } else if (path.endsWith("/treatments")) {
            treatments(ex);
        } else if (path.endsWith("/harvest-window")) {
            if (HttpSupport.requireMethod(ex, "GET")) harvestWindow(ex);
        } else if (path.endsWith("/species")) {
            if (!HttpSupport.requireMethod(ex, "GET")) return;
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
        if (!HttpSupport.requireMethod(ex, "GET", "POST")) return;
        Map<String, String> q = HttpSupport.query(ex.getRequestURI().getRawQuery());

        // POST 也支持：前端把塘口档案整体提交时字段多，放 body 更干净
        Map<String, Object> body = null;
        if ("POST".equalsIgnoreCase(ex.getRequestMethod())) {
            String raw = HttpSupport.body(ex);
            if (!raw.isBlank()) {
                try {
                    Object parsed = JsonParser.parse(raw);
                    if (!(parsed instanceof Map<?, ?>)) {
                        HttpSupport.write(ex, 400, HttpSupport.error(40001, "请求体必须是 JSON 对象"));
                        return;
                    }
                    body = (Map<String, Object>) parsed;
                } catch (Exception e) {
                    HttpSupport.write(ex, 400, HttpSupport.error(40001, "JSON 请求体解析失败：" + e.getMessage()));
                    return;
                }
            }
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

    /** 独立水产页的塘口筛选：复用同一套 AquaSuitability 结论，不另造判定逻辑。 */
    private void screen(HttpExchange ex) throws IOException {
        Map<String, String> q = HttpSupport.query(ex.getRequestURI().getRawQuery());
        String siteType = HttpSupport.trimToNull(q.get("waterType"));
        if (siteType != null) {
            siteType = com.cropcalendar.service.aqua.AquaSuitability.normalizeType(siteType);
        }
        Double salinity = num(q.get("salinity"));
        Double tempC = num(q.get("tempC"));
        Double depthM = num(q.get("depthM"));

        List<String> checks = new ArrayList<>();
        List<String> pending = new ArrayList<>();
        checks.add(check("waterType", "水型", siteType == null ? "未选" : siteType,
                siteType == null ? "先选淡水/半咸水/海水" : "塘口类型已确认",
                siteType == null ? "到塘口档案里选水型" : ""));
        if (siteType == null) pending.add("水型");
        checks.add(check("salinity", "盐度", salinity == null ? "推断" : salinity + "‰",
                salinity == null ? "未填盐度，按水型推断" : "按实测盐度判断",
                salinity == null ? "用盐度计测塘口水，或按水源类型确认" : ""));
        if (salinity == null) pending.add("盐度");
        checks.add(check("tempC", "水温", tempC == null ? "未填" : tempC + "℃",
                tempC == null ? "未填水温，只看水型适配" : "按实测水温判断",
                tempC == null ? "放苗前用温度计测当日水温" : ""));
        if (tempC == null) pending.add("水温");
        checks.add(check("depthM", "水深", depthM == null ? "未填" : depthM + "m",
                depthM == null ? "未填水深，跳过水深约束" : "按实测水深判断",
                depthM == null ? "量塘口最浅处水深" : ""));

        List<String> fit = new ArrayList<>();
        List<String> rejected = new ArrayList<>();
        String bestName = null;
        String bestVerdict = null;
        int bestScore = -1;
        for (Map<String, Object> sp : SpeciesCatalog.all()) {
            Map<String, Object> r = AquaSuitability.evaluate(sp, siteType, salinity, tempC, depthM, SpeciesCatalog.all());
            boolean ok = Boolean.TRUE.equals(r.get("applicable"));
            int score = r.get("score") instanceof Number n ? n.intValue() : 0;
            String row = Json.obj(
                    "name", Json.str(str(r.get("species"))),
                    "category", Json.str(str(sp.get("category"))),
                    "waterTypeLabel", Json.str(str(r.get("waterTypeLabel"))),
                    "salinityRange", numArray(r.get("salinityRange")),
                    "tempRange", numArray(List.of(sp.get("waterTempMin"), sp.get("waterTempMax"))),
                    "minDepthM", Json.num(SpeciesCatalog.numOf(sp, "minDepthM", 0)),
                    "score", String.valueOf(score),
                    "verdict", Json.str(str(r.get("verdict"))),
                    "note", Json.str(str(r.get("advice"))),
                    "reason", Json.str(firstFailure(r.get("failures"))),
                    "failures", Json.stringify(r.get("failures")));
            if (ok) {
                fit.add(row);
                if (score > bestScore) {
                    bestScore = score;
                    bestName = str(r.get("species"));
                    bestVerdict = str(r.get("verdict"));
                }
            } else {
                rejected.add(row);
            }
        }

        List<String> blockers = new ArrayList<>();
        if (fit.isEmpty()) blockers.add(Json.obj(
                "message", Json.str("当前塘口条件下没有可放养的登记品种，先补齐水型/盐度/水深")));

        String data = Json.obj(
                "site", Json.obj("waterType", Json.str(siteType == null ? "" : siteType),
                        "waterTypeLabel", Json.str(AquaSuitability.typeLabel(siteType))),
                "pick", bestName == null ? "null" : Json.obj(
                        "name", Json.str(bestName), "verdict", Json.str(bestVerdict)),
                "checks", Json.arr(checks),
                "pendingLabels", Json.arr(pending.stream().map(Json::str).toList()),
                "blockers", Json.arr(blockers),
                "counts", Json.obj("fit", String.valueOf(fit.size()), "rejected", String.valueOf(rejected.size())),
                "basis", Json.str("盐度/水温/水深未填时按水型推断，不冒充实测；用药休药期以药品标签为准。"),
                "fit", Json.arr(fit),
                "rejected", Json.arr(rejected));
        HttpSupport.write(ex, 200, HttpSupport.ok(data));
    }

    private static String check(String key, String label, String value, String message, String ask) {
        String status = "unknown";
        if (!"未选".equals(value) && !"推断".equals(value) && !"未填".equals(value)) status = "pass";
        return Json.obj(
                "key", Json.str(key), "label", Json.str(label), "status", Json.str(status),
                "value", Json.str(value), "message", Json.str(message), "ask", Json.str(ask));
    }

    private static String numArray(Object value) {
        if (!(value instanceof List<?> list)) return "[]";
        List<String> out = new ArrayList<>();
        for (Object o : list) out.add(o == null ? "0" : String.valueOf(o));
        return Json.arr(out);
    }

    private static String firstFailure(Object failures) {
        if (failures instanceof List<?> list && !list.isEmpty() && list.get(0) instanceof Map<?, ?> m) {
            return str(m.get("message"));
        }
        return "条件不符";
    }

    /** 用药记录：服务端留档，前端 localStorage 仍是离线兜底。 */
    private void treatments(HttpExchange ex) throws IOException {
        User me = Auth.current(ex);
        if (me == null) {
            HttpSupport.write(ex, 401, HttpSupport.error(401, "请先登录"));
            return;
        }
        Map<String, String> q = HttpSupport.query(ex.getRequestURI().getRawQuery());
        String plotId = HttpSupport.trimToNull(q.get("plotId")) == null ? "" : q.get("plotId").trim();
        Path path = treatmentsPath();
        List<Map<String, Object>> all = readTreatments(path);

        if ("GET".equalsIgnoreCase(ex.getRequestMethod())) {
            List<String> items = new ArrayList<>();
            for (Map<String, Object> r : all) {
                if (!me.id().equals(str(r.get("userId")))) continue; // 用药记录按用户隔离
                if (plotId.isEmpty() || plotId.equals(str(r.get("plotId")))) items.add(Json.stringify(r));
            }
            HttpSupport.write(ex, 200, HttpSupport.ok(Json.obj("treatments", Json.arr(items))));
            return;
        }
        if ("DELETE".equalsIgnoreCase(ex.getRequestMethod())) {
            String id = HttpSupport.trimToNull(q.get("id"));
            if (id == null) {
                HttpSupport.write(ex, 400, HttpSupport.error(40001, "缺少 id"));
                return;
            }
            final String recordId = id;
            synchronized (TREATMENT_LOCK) {
                all = readTreatmentsUnlocked(path);
                all.removeIf(r -> recordId.equals(str(r.get("id"))) && me.id().equals(str(r.get("userId"))));
                writeTreatmentsUnlocked(path, all);
            }
            HttpSupport.write(ex, 200, HttpSupport.ok(Json.obj("deleted", "true")));
            return;
        }

        Map<String, Object> body;
        try {
            Object parsed = JsonParser.parse(HttpSupport.body(ex));
            if (!(parsed instanceof Map<?, ?> m)) throw new IllegalArgumentException("请求体必须是 JSON 对象");
            body = (Map<String, Object>) m;
        } catch (Exception e) {
            HttpSupport.write(ex, 400, HttpSupport.error(40001, "JSON 请求体解析失败：" + e.getMessage()));
            return;
        }
        String agent = HttpSupport.trimToNull(str(body.get("agentCategory")));
        String date = HttpSupport.trimToNull(str(body.get("treatmentDate")));
        if (agent == null || date == null) {
            HttpSupport.write(ex, 400, HttpSupport.error(40001, "缺少 agentCategory 或 treatmentDate"));
            return;
        }
        try {
            LocalDate.parse(date);
        } catch (Exception e) {
            HttpSupport.write(ex, 400, HttpSupport.error(40001, "treatmentDate 必须是 YYYY-MM-DD"));
            return;
        }
        int days = (int) Math.max(0, Math.min(365, HttpSupport.parseDouble(str(body.get("withdrawalDays")), 0)));
        // 前端把 plotId 放在 POST body 里，不是 query；两边都要认。
        String bodyPlotId = HttpSupport.trimToNull(str(body.get("plotId")));
        if (plotId.isEmpty() && bodyPlotId != null) plotId = bodyPlotId;
        Map<String, Object> rec = new LinkedHashMap<>();
        rec.put("id", UUID.randomUUID().toString());
        rec.put("userId", me.id());
        rec.put("plotId", plotId);
        rec.put("agentCategory", agent);
        rec.put("treatmentDate", date);
        rec.put("withdrawalDays", days);
        try {
            rec.put("earliestHarvestDate", LocalDate.parse(date).plusDays(days).toString());
        } catch (Exception e) {
            rec.put("earliestHarvestDate", "");
        }
        synchronized (TREATMENT_LOCK) {
            all = readTreatmentsUnlocked(path);
            all.add(rec);
            writeTreatmentsUnlocked(path, all);
        }
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.stringify(rec)));
    }

    private void harvestWindow(HttpExchange ex) throws IOException {
        User me = Auth.current(ex);
        if (me == null) {
            HttpSupport.write(ex, 401, HttpSupport.error(401, "请先登录"));
            return;
        }
        Map<String, String> q = HttpSupport.query(ex.getRequestURI().getRawQuery());
        String plotId = HttpSupport.trimToNull(q.get("plotId")) == null ? "" : q.get("plotId").trim();
        String planned = HttpSupport.trimToNull(q.get("plannedHarvestDate"));
        List<Map<String, Object>> all = readTreatments(treatmentsPath());
        LocalDate earliest = null;
        int count = 0;
        for (Map<String, Object> r : all) {
            if (!me.id().equals(str(r.get("userId")))) continue;
            if (!plotId.isEmpty() && !plotId.equals(str(r.get("plotId")))) continue;
            String s = str(r.get("earliestHarvestDate"));
            if (s == null || s.isEmpty()) continue;
            try {
                LocalDate d = LocalDate.parse(s);
                if (earliest == null || d.isAfter(earliest)) earliest = d;
                count++;
            } catch (Exception ignored) { /* 跳过坏日期 */ }
        }
        long shift = 0;
        if (earliest != null && planned != null) {
            try {
                shift = Math.max(0, java.time.temporal.ChronoUnit.DAYS.between(LocalDate.parse(planned), earliest));
            } catch (Exception ignored) { /* 计划日期非法则不算阻塞 */ }
        }
        String data = Json.obj(
                "earliestHarvestDate", earliest == null ? "null" : Json.str(earliest.toString()),
                "plannedHarvestDate", planned == null ? "null" : Json.str(planned),
                "treatmentCount", String.valueOf(count),
                "blocked", String.valueOf(shift > 0),
                "shiftDays", String.valueOf(shift));
        HttpSupport.write(ex, 200, HttpSupport.ok(data));
    }

    private static Path treatmentsPath() throws IOException {
        Path p;
        if (Files.isDirectory(Path.of("backend"))) p = Path.of("backend/var/aqua/treatments.json");
        else if (Files.isDirectory(Path.of("../backend"))) p = Path.of("../backend/var/aqua/treatments.json");
        else p = Path.of(AppConfig.siteRoot() + "/backend/var/aqua/treatments.json");
        Path parent = p.toAbsolutePath().getParent();
        if (parent != null) Files.createDirectories(parent);
        return p;
    }

    private static List<Map<String, Object>> readTreatments(Path path) {
        synchronized (TREATMENT_LOCK) { return readTreatmentsUnlocked(path); }
    }

    private static List<Map<String, Object>> readTreatmentsUnlocked(Path path) {
        List<Map<String, Object>> out = new ArrayList<>();
        try {
            if (!Files.isReadable(path)) return out;
            Object root = JsonParser.parse(Files.readString(path, StandardCharsets.UTF_8));
            List<?> arr = root instanceof List<?> l ? l
                    : (root instanceof Map<?, ?> m && m.get("treatments") instanceof List<?> t ? t : List.of());
            for (Object o : arr) if (o instanceof Map<?, ?> m) {
                Map<String, Object> item = new LinkedHashMap<>();
                m.forEach((k, v) -> item.put(String.valueOf(k), v));
                out.add(item);
            }
        } catch (Exception ignored) { /* 坏档按空处理，不阻断页面 */ }
        return out;
    }

    private static void writeTreatmentsUnlocked(Path path, List<Map<String, Object>> all) throws IOException {
        List<String> items = new ArrayList<>();
        for (Map<String, Object> r : all) items.add(Json.stringify(r));
        Path parent = path.toAbsolutePath().getParent();
        if (parent != null) Files.createDirectories(parent);
        Path tmp = path.resolveSibling(path.getFileName() + ".tmp");
        Files.writeString(tmp, Json.arr(items), StandardCharsets.UTF_8);
        try {
            Files.move(tmp, path, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (IOException e) {
            Files.move(tmp, path, StandardCopyOption.REPLACE_EXISTING);
        }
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
