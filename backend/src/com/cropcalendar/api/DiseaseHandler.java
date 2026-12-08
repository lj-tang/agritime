package com.cropcalendar.api;

import com.cropcalendar.config.AppConfig;
import com.cropcalendar.util.Json;
import com.cropcalendar.util.JsonParser;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import com.cropcalendar.service.crop.DiseasePlanner;
import com.cropcalendar.util.AppTime;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * /api/disease/detect —— 作物病害检测（T13）
 *
 * GET /api/disease/detect?crop=tomato&q=叶子有褐色斑点&hasImage=1
 *
 * 匹配方式：按症状关键词与用户描述做相似度打分，返回置信度最高的前三条。
 * 先说清楚边界：**没有接入图像识别**。传了图片只会被标记"已收到但未分析"，
 * 结论仍然来自文字描述。与其假装能看图，不如把这条说在接口返回里。
 */
public class DiseaseHandler implements HttpHandler {

    /** 相对于后端工作目录（systemd 的 WorkingDirectory=/agritime/backend） */
    private static final String LIB_PATH = "../data/disease/library.json";
    /** W05：登记药剂类别（只到类别，不含商品名/剂量/复配） */
    private static final String REG_PATH = "../data/disease/registration.json";
    private static final int TOP_N = 3;

    private static volatile List<Map<String, Object>> LIBRARY;
    private static volatile Map<String, Object> RULES;
    private static volatile Map<String, Map<String, Object>> REGISTRATION;

    @Override
    public void handle(HttpExchange ex) throws IOException {
        HttpSupport.cors(ex);
        if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
            ex.sendResponseHeaders(204, -1);
            ex.close();
            return;
        }

                if (!HttpSupport.requireMethod(ex, "GET", "POST")) return;  // bugfix：PUT/DELETE 应返 405
        String path = ex.getRequestURI().getPath();
        if (path.endsWith("/plan")) {
            plan(ex);
            return;
        }
        Map<String, String> q = HttpSupport.query(ex.getRequestURI().getRawQuery());
        String crop = HttpSupport.trimToNull(q.get("crop"));
        String text = HttpSupport.trimToNull(q.get("q"));
        boolean hasImage = "1".equals(q.get("hasImage")) || "true".equalsIgnoreCase(q.get("hasImage"));

        // T13：前端把图片缩到 64×64 后统计的颜色占比传上来（褐斑/黄化/白粉）。
        // 这不是训练模型识别，是颜色特征的规则匹配，返回里会写清楚方法。
        Double brown = parseRatio(q.get("brown"));
        Double yellow = parseRatio(q.get("yellow"));
        Double white = parseRatio(q.get("white"));
        String hint = dominantFeature(brown, yellow, white);

        if (text == null && !hasImage) {
            HttpSupport.write(ex, 400, Json.obj(
                    "code", "40001",
                    "message", Json.str("请描述症状（如：叶片有褐色斑点）或上传照片"),
                    "data", "null"));
            return;
        }
        if (text == null && crop == null) {
            HttpSupport.write(ex, 400, Json.obj(
                    "code", "40002",
                    "message", Json.str("只上传照片时，请先选择作物，否则无法给出候选病害"),
                    "data", "null"));
            return;
        }

        List<Map<String, Object>> lib;
        try {
            lib = library();
        } catch (Exception e) {
            HttpSupport.write(ex, 500, Json.obj(
                    "code", "50001",
                    "message", Json.str("病害库读取失败：" + e.getMessage()),
                    "data", "null"));
            return;
        }

        String norm = text == null ? "" : normalize(text);
        List<Scored> scored = new ArrayList<>();
        for (Map<String, Object> d : lib) {
            boolean cropHit = crop == null || matchesCrop(d, crop);
            if (!cropHit) {
                continue;
            }
            Scored s = score(d, norm, hint);
            if (s.score > 0) {
                scored.add(s);
            }
        }
        scored.sort((a, b) -> Double.compare(b.score, a.score));

        // T16：文字问诊不再拿同作物的其他病害凑满 3 条。
        // 有命中就只给命中的；一条都没命中就直说"没匹配到"并转人工。
        // 只有"仅上传图片、没有文字"时，才按颜色特征 / 常见病害给候选，并在 note 里写明这不是匹配结果。
        // 只保留"说得出依据"的结果：要么命中至少一条典型症状，要么用户直接写了病名。
        // 光靠零散字词凑出来的低分项（覆盖率 >0 但一条症状都没对上）不给展示，
        // 否则又变成"有分数、没依据"。
        List<Scored> real = new ArrayList<>();
        for (Scored s : scored) {
            if (s.nameHit || !s.matchedSymptoms.isEmpty()) real.add(s);
        }
        boolean fallbackByImage = real.isEmpty() && hasImage;
        if (fallbackByImage) {
            java.util.Set<String> used = new java.util.HashSet<>();
            for (Map<String, Object> d : lib) {
                if (real.size() >= TOP_N) break;
                if (!used.add(str(d.get("id")))) continue;
                if (crop != null && !matchesCrop(d, crop)) continue;
                real.add(new Scored(d, 0.25, 0, List.of(), false));
            }
        }
        boolean needHuman = real.isEmpty() && !hasImage;

        List<String> items = new ArrayList<>();
        for (int i = 0; i < Math.min(TOP_N, real.size()); i++) {
            Scored s = real.get(i);
            Map<String, Object> d = s.disease;
            List<String> evidence = new ArrayList<>();
            for (String kw : s.matchedSymptoms) evidence.add(Json.str("症状：" + kw));
            if (s.nameHit) evidence.add(Json.str("病名直接命中"));
            // 匹配度是"该病害的典型症状被覆盖了多少"，与命中词条一起给出，
            // 不再只甩一个看不出由来的小数
            int matchRate = s.nameHit ? 100 : (int) Math.round(s.coverage * 100);

            // W05：登记类别 + 安全间隔期 + 最早采收日。只到「药剂类别」，
            // 商品名/剂量/复配方案一律不下发 —— 那是标签和植保站的事。
            Map<String, Object> reg = registration(str(d.get("id")));
            boolean covered = reg != null && isTrue(reg.get("covered"));
            String categoryLabel = covered ? joinCategories(reg) : null;
            // safetyInterval 缺失时用统一默认 7 天；显式写 0（生理性病害无农药）则尊重 0。
            Object rawInterval = d.get("safetyInterval");
            int interval = covered ? clampDays(dbl(reg.get("intervalDays"), 0))
                    : (rawInterval == null
                        ? clampDays(dbl(sprayRules().get("defaultIntervalDays"), 7))
                        : clampDays(dbl(rawInterval, 0)));  // bugfix：防溢出/NaN
            int minInterval = clampDays(dbl(sprayRules().get("minIntervalDays"), 3));
            if (interval > 0 && interval < minInterval) interval = minInterval;
            String earliest = interval > 0 ? AppTime.today().plusDays(interval).toString() : null;
            String level = confidenceLevel(s.score);
            String displayName = covered ? str(reg.get("target")) : shortName(d);

            items.add(Json.obj(
                    "id", Json.str(str(d.get("id"))),
                    "name", Json.str(str(d.get("name"))),
                    // 卡片标题用去掉作物前缀的防治对象名（水稻稻瘟病 → 稻瘟病）
                    "displayName", Json.str(displayName),
                    "type", Json.str(str(d.get("type"))),
                    "confidence", Json.num(s.score),
                    "confidenceLevel", Json.str(level),
                    "confidenceLabel", Json.str(confidenceLabel(level)),
                    "matchRate", String.valueOf(matchRate),
                    "matchedSymptoms", strArray(s.matchedSymptoms),
                    "evidence", Json.arr(evidence),
                    "pathogen", Json.str(str(d.get("pathogen"))),
                    "conditions", Json.str(str(d.get("conditions"))),
                    // 安全间隔期：登记类别给出时以登记为准，否则退回病害库
                    "safetyInterval", String.valueOf(interval),
                    "safetyNote", Json.str(str(d.get("safetyNote"))),
                    "covered", String.valueOf(covered),
                    "categoryLabel", categoryLabel == null ? "null" : Json.str(categoryLabel),
                    "earliestHarvest", earliest == null ? "null" : Json.str(earliest),
                    "registration", registrationJson(reg, d),
                    "scope", Json.str(str(d.get("scope"))),
                    "source", Json.str(str(d.get("source"))),
                    "symptoms", strArray(d.get("symptoms")),
                    "treatment", strArray(d.get("treatment")),
                    "prevention", strArray(d.get("prevention"))));
        }

        String note = null;
        if (hint != null) {
            note = "图片已按颜色特征参与排序（" + featureLabel(hint)
                    + " 占比最高），属规则匹配，不是训练模型识别；结论请结合文字描述与田间观察";
        } else if (fallbackByImage) {
            note = norm.isEmpty()
                    ? "没有文字描述，无法做症状匹配。以下按该作物常见病害列出候选，仅供参考，请补充症状或转人工"
                    : "文字未匹配到已知病害，以下按该作物常见病害列出候选，不代表匹配结果，请补齐症状描述或转人工";
        } else if (hasImage) {
            note = "图片未参与分析；结果来自文字描述匹配";
        } else if (needHuman) {
            note = "没有匹配到已知病害。别硬猜：补一句症状细节，或直接转人工让农技人员看";
        }

        HttpSupport.write(ex, 200, Json.obj(
                "crop", Json.str(crop),
                "query", Json.str(text),
                "imageUsed", String.valueOf(hint != null),
                "imageMethod", Json.str(hint != null ? "color-feature" : "none"),
                "note", Json.str(note),
                "needHuman", String.valueOf(needHuman),
                "humanHint", Json.str(needHuman
                        ? "未识别，建议转人工：点「转人工」把这段描述发给农技人员；也可以补一句部位、颜色、有没有霉层"
                        : null),
                "total", String.valueOf(items.size()),
                "matches", Json.arr(items)));
    }

    private Double parseRatio(String raw) {
        if (raw == null) return null;
        try {
            double v = Double.parseDouble(raw.trim());
            return (v < 0 || v > 1) ? null : v;
        } catch (Exception e) {
            return null;
        }
    }

    /** 占比超过 8% 才算显著特征，否则说明叶片大体健康 */
    private String dominantFeature(Double brown, Double yellow, Double white) {
        String best = null;
        double max = 0.08;
        if (brown != null && brown > max) { max = brown; best = "brown"; }
        if (yellow != null && yellow > max) { max = yellow; best = "yellow"; }
        if (white != null && white > max) { best = "white"; }
        return best;
    }

    private String featureLabel(String hint) {
        return switch (hint) {
            case "brown" -> "褐色病斑";
            case "yellow" -> "黄化";
            case "white" -> "白粉／霉层";
            default -> "颜色特征";
        };
    }

    /** 病斑颜色与病害症状词的对应关系，命中越多加分越多 */
    private double hintBonus(Map<String, Object> disease, String hint) {
        if (!(disease.get("symptoms") instanceof List<?> symptoms)) return 0;
        String[] keys = switch (hint) {
            case "brown" -> new String[]{"褐", "病斑", "斑", "锈", "枯"};
            case "yellow" -> new String[]{"黄", "褪绿", "枯黄"};
            case "white" -> new String[]{"白", "霉", "粉"};
            default -> new String[0];
        };
        int hit = 0;
        for (Object o : symptoms) {
            String s = str(o);
            if (s == null) continue;
            for (String k : keys) {
                if (s.contains(k)) { hit++; break; }
            }
        }
        if (hit == 0) return 0;
        return Math.min(0.12, hit * 0.03);
    }

    /**
     * 一条打分结果。
     *
     * @param coverage      典型症状被覆盖的比例（0~1），用来当"匹配度"
     * @param matchedSymptoms 命中的典型症状原文，直接展示给用户当依据
     * @param nameHit       用户是否直接写了病名
     */
    private record Scored(Map<String, Object> disease, double score, double coverage,
                          List<String> matchedSymptoms, boolean nameHit) {
    }

    /** 症状词命中度：完全包含记 1，否则按二元组覆盖率折算，避免用户措辞不同就零分 */
    private Scored score(Map<String, Object> disease, String text, String hint) {
        List<?> symptoms = disease.get("symptoms") instanceof List<?> l ? l : List.of();
        if (symptoms.isEmpty()) {
            return new Scored(disease, 0, 0, List.of(), false);
        }
        // 只有图片没有文字时，用颜色特征给同作物病害排序，而不是任意挑三条
        if (text.isEmpty()) {
            double b = hint == null ? 0 : hintBonus(disease, hint);
            return new Scored(disease, b > 0 ? 0.3 + b : 0, 0, List.of(), false);
        }
        double sum = 0;
        List<String> matched = new ArrayList<>();
        for (Object o : symptoms) {
            String raw = str(o);
            String kw = normalize(raw);
            if (kw.isEmpty()) continue;
            double r = keywordScore(text, kw);
            // 过半二元组命中就算"这条典型症状对上了"，作为展示依据；
            // 阈值不能取 1.0 —— 用户写"黄色条状孢子堆"、库里写"鲜黄色…"是很正常的事
            if (r >= 0.3) matched.add(raw);
            sum += r;
        }
        double coverage = sum / symptoms.size();
        // 名称命中额外加权：用户常常直接写"晚疫病"
        // 库里病名带作物前缀（水稻稻瘟病），用户只会写"稻瘟病"，所以整名和去前缀的短名都要认
        String name = normalize(str(disease.get("name")));
        boolean nameHit = !name.isEmpty() && text.contains(name);
        if (!nameHit) {
            String shortName = normalize(shortName(disease));
            if (shortName.length() >= 3 && text.contains(shortName)) nameHit = true;
        }
        if (nameHit) {
            coverage = Math.min(1.0, coverage + 0.35);
        }
        if (coverage < 0.12) {
            // 直接写了病名、症状一个都没对上：也要给出一条带"病名直接命中"依据的结果，
            // 而不是让用户看到"未识别"——那等于是把人对面熟知的病名当成没听说
            if (nameHit) {
                return new Scored(disease, 0.62, Math.round(coverage * 1000) / 1000.0, matched, true);
            }
            return new Scored(disease, 0, coverage, matched, false);
        }
        // 置信度压在 0.35~0.95，避免出现"99% 确诊"这种不负责任的数字
        double conf = 0.35 + 0.6 * Math.min(1.0, coverage);
        // 颜色特征只做小幅加分（最多 +0.12），不能盖过文字描述
        double bonus = hint == null ? 0 : hintBonus(disease, hint);
        conf = Math.min(0.95, conf + bonus);
        return new Scored(disease, Math.round(conf * 100) / 100.0,
                Math.round(coverage * 1000) / 1000.0, matched, nameHit);
    }

    private double keywordScore(String text, String kw) {
        if (kw.length() < 2) {
            return text.contains(kw) ? 1.0 : 0.0;
        }
        if (text.contains(kw)) {
            return 1.0;
        }
        int total = kw.length() - 1;
        int hit = 0;
        for (int i = 0; i < total; i++) {
            if (text.contains(kw.substring(i, i + 2))) hit++;
        }
        return 0.6 * hit / total;
    }

    private boolean matchesCrop(Map<String, Object> disease, String crop) {
        if (!(disease.get("crops") instanceof List<?> crops)) return false;
        String c = crop.trim().toLowerCase();
        for (Object o : crops) {
            String v = str(o).trim().toLowerCase();
            if (v.equals(c) || v.contains(c) || c.contains(v)) return true;
        }
        return false;
    }

    private String strArray(Object v) {
        List<String> out = new ArrayList<>();
        if (v instanceof List<?> l) {
            for (Object o : l) out.add(Json.str(str(o)));
        }
        return Json.arr(out);
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o);
    }

    private static String normalize(String s) {
        if (s == null) return "";
        return s.toLowerCase()
                .replaceAll("[\\s，。、；：,.;:!！?？\"'“”‘’()（）]", "");
    }

    @SuppressWarnings("unchecked")
    /**
     * POST /api/disease/plan —— 诊断之后排药与采收（F02）。
     *
     * 只做三件事：定打药日、算最早采收日、说清哪些日子不能采。
     * 不给药名剂量（那是标签和植保站的事），也不假装知道未来天气。
     */
    private void plan(HttpExchange ex) throws IOException {
        Map<String, Object> body = "POST".equalsIgnoreCase(ex.getRequestMethod())
                ? HttpSupport.jsonBody(ex) : null;
        Map<String, String> q = HttpSupport.query(ex.getRequestURI().getRawQuery());

        String diseaseId = first(q.get("diseaseId"), body == null ? null : str(body.get("diseaseId")));
        if (diseaseId == null) {
            HttpSupport.write(ex, 400, HttpSupport.error(40001, "缺少参数 diseaseId"));
            return;
        }
        Map<String, Object> disease = null;
        try {
            for (Map<String, Object> d : library()) {
                if (diseaseId.equals(str(d.get("id"))) || diseaseId.equals(str(d.get("name")))) {
                    disease = d;
                    break;
                }
            }
        } catch (Exception e) {
            HttpSupport.write(ex, 500, HttpSupport.error(50001, "病害库读取失败：" + e.getMessage()));
            return;
        }
        if (disease == null) {
            HttpSupport.write(ex, 404, HttpSupport.error(40404, "没有这个病害：" + diseaseId));
            return;
        }

        LocalDate sprayDate;
        try {
            String raw = first(q.get("sprayDate"), body == null ? null : str(body.get("sprayDate")));
            sprayDate = raw == null ? AppTime.today() : LocalDate.parse(raw);
        } catch (Exception e) {
            HttpSupport.write(ex, 400, HttpSupport.error(40002, "sprayDate 格式应为 yyyy-MM-dd"));
            return;
        }

        LocalDate harvestDate = null;
        String harvestRaw = first(q.get("harvestDate"), body == null ? null : str(body.get("harvestDate")));
        if (harvestRaw != null) {
            try {
                harvestDate = LocalDate.parse(harvestRaw);
            } catch (Exception e) {
                HttpSupport.write(ex, 400, HttpSupport.error(40003, "harvestDate 格式应为 yyyy-MM-dd"));
                return;
            }
        }

        Map<String, Object> rules = sprayRules();

        // F02 增量①：天气打分选日。只有前端传了 forecast（诊断后 5 天预报）才启用，
        // 老调用不传这个字段，sprayDate 完全按原逻辑，行为一字不变。
        // 打分只影响"推荐哪天打药"，不改安全间隔算法，也不碰任何老字段。
        String weatherPickJson = "null";
        Object forecast = body == null ? null : body.get("forecast");
        if (forecast instanceof List<?> && !((List<?>) forecast).isEmpty()) {
            Map<String, Object> pick = DiseasePlanner.pickSprayDate(forecast, rules, sprayDate.toString());
            if (pick != null && str(pick.get("date")).length() >= 10) {
                try {
                    LocalDate picked = LocalDate.parse(str(pick.get("date")));
                    // 允许在诊断日（含）之后的一段时间里选；不会选到过去
                    if (!picked.isBefore(AppTime.today()) && !picked.isAfter(sprayDate.plusDays(30))) {
                        sprayDate = picked;
                        weatherPickJson = Json.stringify(pick);
                    }
                } catch (Exception ignored) {
                    // 打分返回的日期坏了就忽略，退回前端传的 sprayDate
                }
            }
        }
        int minInterval = clampDays(dbl(rules.get("minIntervalDays"), 3));
        int defaultInterval = clampDays(dbl(rules.get("defaultIntervalDays"), 7));
        // W05：安全间隔期以「登记药剂类别」为准；没有登记记录才退回病害库。
        // 生理性病害（如脐腐病喷钙）intervalDays=0，表示没有农药安全间隔期，不再抬到 3 天。
        Map<String, Object> reg = registration(str(disease.get("id")));
        boolean covered = reg != null && isTrue(reg.get("covered"));
        int interval = covered
                ? clampDays(dbl(reg.get("intervalDays"), defaultInterval))
                : clampDays(dbl(disease.get("safetyInterval"), defaultInterval));
        if (interval > 0 && interval < minInterval) interval = minInterval;
        if (interval < 0) interval = 0;

        LocalDate earliest = sprayDate.plusDays(interval);
        int shiftDays = 0;
        boolean shifted = false;
        if (harvestDate != null && harvestDate.isBefore(earliest)) {
            shiftDays = (int) java.time.temporal.ChronoUnit.DAYS.between(harvestDate, earliest);
            shifted = true;
        }

        // F02 增量②：多采收节点后移。前端可传 harvestDates:[...]（原计划的所有采收日），
        // 统一算出需要后移的节点。老的单个 harvestDate/harvestShiftDays 保持原样。
        // 没传 harvestDates 时用单个 harvestDate 兜底，保证老调用也拿到一致结果。
        String harvestShiftsJson;
        Object harvestDatesObj = body == null ? null : body.get("harvestDates");
        if (!(harvestDatesObj instanceof List<?>)) {
            List<String> one = new ArrayList<>();
            if (harvestDate != null) one.add(harvestDate.toString());
            harvestDatesObj = one;
        }
        harvestShiftsJson = Json.stringify(DiseasePlanner.shiftHarvestDates(harvestDatesObj, earliest.toString()));

        List<String> warnings = new ArrayList<>();
        if (interval > 0) {
            warnings.add("打药后 " + interval + " 天内不能采收（安全间隔期），期间采收的农产品有农残风险");
        } else {
            warnings.add("这一条不属于农药处置（如生理性缺素），没有农药安全间隔期；按标签用量补施即可");
        }
        if (shifted) {
            warnings.add("原计划 " + harvestDate + " 采收，需后移到 " + earliest + " 之后，共推迟 " + shiftDays + " 天");
        }
        List<String> notes = new ArrayList<>();
        if (disease.get("safetyNote") != null) notes.add(String.valueOf(disease.get("safetyNote")));
        if (rules.get("notes") instanceof List<?> nl) {
            for (Object n : nl) notes.add(String.valueOf(n));
        }

        List<String> reminders = new ArrayList<>();
        reminders.add(Json.obj(
                "type", Json.str("spray"),
                "date", Json.str(sprayDate.toString()),
                "title", Json.str("打药：" + str(disease.get("name"))),
                "note", Json.str("按农药标签施用，避开 " + rules.getOrDefault("avoidHours", "10:00-16:00")
                        + "；施药后 " + interval + " 天内不采收")));
        reminders.add(Json.obj(
                "type", Json.str("harvest"),
                "date", Json.str(earliest.toString()),
                "title", Json.str("最早可采收（安全间隔到期）"),
                "note", Json.str("此前采收的作物不要上市；到期后如需再用药，重新计算")));

        HttpSupport.write(ex, 200, Json.obj(
                "diseaseId", Json.str(str(disease.get("id"))),
                "disease", Json.str(str(disease.get("name"))),
                "displayName", Json.str(covered ? str(reg.get("target")) : shortName(disease)),
                "covered", String.valueOf(covered),
                "categoryLabel", joinCategories(reg) == null ? "null" : Json.str(joinCategories(reg)),
                "sprayDate", Json.str(sprayDate.toString()),
                "safetyIntervalDays", String.valueOf(interval),
                "earliestHarvest", Json.str(earliest.toString()),
                "harvestDate", Json.str(harvestDate == null ? null : harvestDate.toString()),
                "harvestShiftDays", String.valueOf(shiftDays),
                "harvestShifted", String.valueOf(shifted),
                "warnings", Json.arr(quoted(warnings)),
                "notes", Json.arr(quoted(notes)),
                "reminders", Json.arr(reminders),
                "registration", registrationJson(reg, disease),
                "source", Json.str(str(disease.get("source"))),
                // F02 增量字段：天气打分选日依据 + 多采收节点后移。老字段全部原样保留。
                "weatherPick", Json.raw(weatherPickJson),
                "weatherNote", Json.str(weatherPickJson.equals("null")
                        ? "未提供未来天气，按诊断日排药；提供天气后可按雨/风/温度选最佳打药日"
                        : "已按未来天气打分选最佳打药日（雨≤2mm、风≤4m/s、温度适宜各计分）"),
                "harvestShifts", Json.raw(harvestShiftsJson)));
    }

    private static List<String> quoted(List<String> items) {
        List<String> out = new ArrayList<>();
        for (String s : items) out.add(Json.str(s));
        return out;
    }

    /** 打药规则只读一次；文件缺失就用内置默认值，不影响主流程。 */
    private Map<String, Object> sprayRules() {
        if (RULES != null) return RULES;
        synchronized (DiseaseHandler.class) {
            if (RULES != null) return RULES;
            Map<String, Object> rules = new LinkedHashMap<>();
            for (String p : new String[]{"../data/disease/spray-rules.json",
                    "data/disease/spray-rules.json", AppConfig.siteRoot() + "/data/disease/spray-rules.json"}) {
                try {
                    Path path = Path.of(p);
                    if (!Files.isReadable(path)) continue;
                    Object root = JsonParser.parse(Files.readString(path, StandardCharsets.UTF_8));
                    if (root instanceof Map<?, ?> m && m.get("rules") instanceof Map<?, ?> r) {
                        r.forEach((k, v) -> rules.put(String.valueOf(k), v));
                        break;
                    }
                } catch (Exception ignored) {
                    // 规则文件坏了也不能让打药排期挂掉
                }
            }
            if (rules.isEmpty()) {
                rules.put("minIntervalDays", 3);
                rules.put("defaultIntervalDays", 7);
                rules.put("avoidHours", "10:00-16:00");
            }
            RULES = rules;
            return RULES;
        }
    }

    private static String first(String a, String b) {
        if (a != null && !a.isBlank()) return a.trim();
        if (b != null && !b.isBlank()) return b.trim();
        return null;
    }

    private static double dbl(Object o, double def) {
        if (o instanceof Number n) return n.doubleValue();
        try {
            return Double.parseDouble(String.valueOf(o).trim());
        } catch (Exception e) {
            return def;
        }
    }

    /* ------------------------- W05：登记药剂类别 ------------------------- */

    /** 按病害 id 取登记记录；文件缺失时返回 null（前端按「未识别，建议转人工」处理）。 */
    private Map<String, Map<String, Object>> registrationAll() {
        Map<String, Map<String, Object>> cached = REGISTRATION;
        if (cached != null) return cached;
        synchronized (DiseaseHandler.class) {
            if (REGISTRATION != null) return REGISTRATION;
            Map<String, Map<String, Object>> out = new LinkedHashMap<>();
            for (String p : new String[]{REG_PATH, "data/disease/registration.json",
                    AppConfig.siteRoot() + "/data/disease/registration.json"}) {
                try {
                    Path path = Path.of(p);
                    if (!Files.isReadable(path)) continue;
                    Object root = JsonParser.parse(Files.readString(path, StandardCharsets.UTF_8));
                    if (root instanceof Map<?, ?> m && m.get("records") instanceof Map<?, ?> recs) {
                        for (Map.Entry<?, ?> e : recs.entrySet()) {
                            if (e.getValue() instanceof Map<?, ?> r) {
                                @SuppressWarnings("unchecked")
                                Map<String, Object> row = (Map<String, Object>) r;
                                out.put(String.valueOf(e.getKey()), row);
                            }
                        }
                    }
                    if (!out.isEmpty()) break;
                } catch (Exception ignored) {
                    // 登记库坏了不能把病害识别拖死：没有登记就按未识别处理
                }
            }
            REGISTRATION = out;
            System.out.println("[disease] 登记类别已加载：" + out.size() + " 条");
            return out;
        }
    }

    private Map<String, Object> registration(String diseaseId) {
        if (diseaseId == null || diseaseId.isBlank()) return null;
        return registrationAll().get(diseaseId);
    }

    private static boolean isTrue(Object v) {
        return v instanceof Boolean b ? b : "true".equalsIgnoreCase(String.valueOf(v));
    }

    /** 药剂类别拼成一句话：只到「三唑类杀菌剂」这一级，不出现任何商品名 */
    private static String joinCategories(Map<String, Object> reg) {
        if (reg == null || !(reg.get("categories") instanceof List<?> list) || list.isEmpty()) return null;
        List<String> names = new ArrayList<>();
        for (Object o : list) {
            String s = str(o).trim();
            if (!s.isEmpty()) names.add(s);
        }
        return names.isEmpty() ? null : String.join("、", names);
    }

    /** 置信度分档：卡片必须说清"这条结论有多可信"，而不是只给一个百分比 */
    private static String confidenceLevel(double score) {
        if (score >= 0.7) return "high";
        if (score >= 0.45) return "medium";
        return "low";
    }

    private static String confidenceLabel(String level) {
        return switch (level) {
            case "high" -> "高置信度";
            case "medium" -> "中等置信度";
            default -> "低置信度";
        };
    }

    /** 没有登记记录时，退回病害库名字并去掉作物前缀（小麦条锈病 → 条锈病） */
    private static String shortName(Map<String, Object> disease) {
        String name = str(disease.get("name"));
        if (disease.get("crops") instanceof List<?> crops) {
            for (Object c : crops) {
                String cs = str(c);
                if (cs.length() >= 2 && name.startsWith(cs) && name.length() - cs.length() >= 2) {
                    return name.substring(cs.length());
                }
            }
        }
        return name;
    }

    /** 登记信息对象：给前端「查看登记信息」抽屉用，字段全是类别级信息 */
    private static String registrationJson(Map<String, Object> reg, Map<String, Object> disease) {
        if (reg == null) {
            return Json.obj(
                    "available", "false",
                    "covered", "false",
                    "reason", Json.str("这个病害还没有核对过登记药剂类别，不猜；建议转人工确认"));
        }
        return Json.obj(
                "available", "true",
                "covered", String.valueOf(isTrue(reg.get("covered"))),
                "crop", Json.str(str(reg.get("crop"))),
                "target", Json.str(str(reg.get("target"))),
                "categories", reg.get("categories") instanceof List<?> l && !l.isEmpty()
                        ? Json.arr(l.stream().map(o -> Json.str(str(o))).toList()) : "[]",
                "intervalDays", String.valueOf(clampDays(dbl(reg.get("intervalDays"), 0))),
                "intervalNote", Json.str(str(reg.get("intervalNote"))),
                "source", Json.str(str(reg.get("source"))),
                "reason", reg.get("reason") == null ? "null" : Json.str(str(reg.get("reason"))),
                "disclaimer", Json.str("只到药剂类别：不提供商品名、剂量与复配方案；按农药标签并咨询当地植保站"),
                "librarySource", Json.str(str(disease.get("source"))));
    }

    private static List<Map<String, Object>> library() throws IOException {
        List<Map<String, Object>> cached = LIBRARY;
        if (cached != null) return cached;
        synchronized (DiseaseHandler.class) {
            if (LIBRARY != null) return LIBRARY;
            String text = Files.readString(Path.of(LIB_PATH), StandardCharsets.UTF_8);
            Object root = JsonParser.parse(text);
            if (!(root instanceof Map<?, ?> m) || !(m.get("diseases") instanceof List<?> list)) {
                throw new IOException("病害库结构不对，应为 {diseases:[...]}");
            }
            List<Map<String, Object>> out = new ArrayList<>();
            for (Object o : list) {
                if (o instanceof Map<?, ?> dm) {
                    out.add((Map<String, Object>) dm);
                }
            }
            LIBRARY = out;
            System.out.println("[disease] 病害库已加载：" + out.size() + " 条");
            return out;
        }
    }

    /** K15：安全间隔期天数换算，拒绝 NaN/Infinity 并 clamp 到 [0,365] */
    private static int clampDays(double v) {
        if (!Double.isFinite(v)) return 7;
        if (v >= 365) return 365;
        if (v <= 0) return 0;
        return (int) v;
    }
}