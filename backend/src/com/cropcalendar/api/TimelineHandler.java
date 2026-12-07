package com.cropcalendar.api;

import com.cropcalendar.config.AppConfig;
import com.cropcalendar.util.AppTime;
import com.cropcalendar.compute.ComputeStub;
import com.cropcalendar.compute.ComputeStub.MarketHint;
import com.cropcalendar.compute.ComputeStub.TermHint;
import com.cropcalendar.compute.LlmService;
import com.cropcalendar.orchestration.TimelineOrchestrator;
import com.cropcalendar.orchestration.TimelineOrchestrator.TimelineResult;
import com.cropcalendar.orchestration.TimelineOrchestrator.NodeView;
import com.cropcalendar.service.crop.CropProperties;
import com.cropcalendar.service.crop.CropRegistry;
import com.cropcalendar.service.crop.PlantingWindow;
import com.cropcalendar.util.Json;
import com.cropcalendar.util.JsonParser;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * /api/timeline —— 生成农事时间线。
 *
 * 支持两种调用方式：
 *   · POST + JSON body（前端契约 v3）：{crop, sowingDate, location:{latitude,longitude}}
 *   · GET + query params（向后兼容，curl 测试用）：?crop=&sowDate=&lat=&lon=
 *
 * 响应格式对齐 contract/api-contract.json（前端契约 v3）。
 */
public class TimelineHandler implements HttpHandler {

    private static final String EXAMPLE_GET =
            "/api/timeline?crop=dry_garlic&sowDate=" + com.cropcalendar.util.AppTime.today().plusDays(30)
                    + "&lat=" + AppConfig.defaultLat() + "&lon=" + AppConfig.defaultLon();

    private final TimelineOrchestrator orchestrator = new TimelineOrchestrator();

    /**
     * 结果缓存（性能）：同一作物 + 播种日 + 地点 + 面积的整条时间线是确定的，
     * 冷启动拉天气要 3~6 秒，重复请求没必要每次都重算编排、评分、指导。
     * key 里带日期，跨天自动失效；条数上限防止无限增长。
     */
    private static final int MAX_CACHE = 200;
    private static final Map<String, Cached> CACHE = new LinkedHashMap<>(16, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Cached> eldest) {
            return size() > MAX_CACHE;
        }
    };

    private record Cached(long at, String body) {
    }

    /** 节点 + 渲染状态，供「今日结论」的回退逻辑复用 */
    private record NodeMeta(NodeView node, String status, String certainty) {
    }

    @Override
    public void handle(HttpExchange ex) throws IOException {
        HttpSupport.cors(ex);

        if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
            ex.sendResponseHeaders(204, -1);
            ex.close();
            return;
        }

        String cropId;
        String sowDate;
        double lat;
        double lon;
        double areaMu;
        String plotType = null;
        // 地块因子：用户实测的 pH/墒情与推断土壤类型，用于给规程追加补充农事
        Double plotPh = null;
        Double plotMoisturePct = null;
        String plotSoilType = null;

        if ("POST".equalsIgnoreCase(ex.getRequestMethod())) {
            String body;
            try {
                body = HttpSupport.body(ex);
            } catch (IOException e) {
                HttpSupport.write(ex, 413, errJson("INVALID_INPUT", "请求体过大"));
                return;
            }
            // bugfix：畸形 JSON 会让 JsonParser 抛 IllegalArgumentException，
            // 不捕获会逃出 handle 导致连接重置（HTTP 000）而非 400
            Object parsed;
            try { parsed = JsonParser.parse(body); }
            catch (RuntimeException e) {
                HttpSupport.write(ex, 400, errJson("INVALID_INPUT", "请求体不是合法 JSON"));
                return;
            }
            if (!(parsed instanceof Map<?, ?> map)) {
                HttpSupport.write(ex, 400, errJson("INVALID_INPUT", "请求体不是合法 JSON"));
                return;
            }
            cropId = str(map.get("crop"));
            sowDate = str(map.get("sowingDate"));
            areaMu = num(map.get("areaMu"), 0);
            plotType = str(map.get("plotType"));
            if (map.get("ph") instanceof Number phNum) plotPh = phNum.doubleValue();
            if (map.get("soilMoisture") instanceof Number mNum) plotMoisturePct = mNum.doubleValue() * 100;
            plotSoilType = str(map.get("soilType"));
            // 兼容前端传整块地块对象：plot.type
            if (plotType == null && map.get("plot") instanceof Map<?, ?> plotObj) {
                plotType = str(plotObj.get("type"));
            }
            Object locObj = map.get("location");
            if (locObj instanceof Map<?, ?> loc) {
                lat = num(loc.get("latitude"), AppConfig.defaultLat());
                lon = num(loc.get("longitude"), AppConfig.defaultLon());
            } else {
                lat = AppConfig.defaultLat();
                lon = AppConfig.defaultLon();
            }
        } else if ("GET".equalsIgnoreCase(ex.getRequestMethod())) {
            Map<String, String> q = HttpSupport.query(ex.getRequestURI().getRawQuery());
            cropId = HttpSupport.trimToNull(q.get("crop"));
            sowDate = HttpSupport.trimToNull(q.get("sowDate"));
            lat = HttpSupport.parseDouble(q.get("lat"), AppConfig.defaultLat());
            lon = HttpSupport.parseDouble(q.get("lon"), AppConfig.defaultLon());
            areaMu = HttpSupport.parseDouble(q.get("areaMu"), 0);
            plotType = HttpSupport.trimToNull(q.get("plotType"));
            plotPh = HttpSupport.parseDouble(q.get("ph"), Double.NaN);
            if (plotPh != null && !Double.isFinite(plotPh)) plotPh = null;
            Double sm = HttpSupport.parseDouble(q.get("soilMoisture"), Double.NaN);
            if (sm != null && Double.isFinite(sm)) plotMoisturePct = sm <= 1 ? sm * 100 : sm;
            plotSoilType = HttpSupport.trimToNull(q.get("soilType"));
            if (plotType == null) plotType = HttpSupport.trimToNull(q.get("mode"));
        } else {
            HttpSupport.methodNotAllowed(ex, "只支持 GET 或 POST");
            return;
        }

        if (cropId == null || cropId.isBlank()) {
            HttpSupport.write(ex, 400, errJson("INVALID_INPUT", "缺少必填参数 crop"));
            return;
        }
        // 作物名不可能是一段话。不拦住的话，乱输入会让下游去调大模型生成规程，
        // 单请求最长阻塞 60 秒，几个并发就能把线程池占满。
        if (cropId.trim().length() > 20) {
            HttpSupport.write(ex, 400, errJson("INVALID_INPUT", "作物名称过长，请输入具体作物名（如：番茄）"));
            return;
        }

        // 面积只接受合理范围：负数/NaN 视为未填，超大值截断，避免换算出一串荒谬的总量
        if (!(areaMu > 0)) areaMu = 0;
        if (areaMu > 100000) areaMu = 100000;

        // 栽培方式：首页地块种类（大棚/温室）在这里转成规程因子。
        // 不传或无法识别都按露地处理 —— 保守方向，不会把露地用户误送进棚内规程。
        String mode = com.cropcalendar.service.crop.Cultivation.normalize(plotType);
        String standardNameEarly = CropRegistry.standardName(cropId);
        String protocolIdEarly = CropRegistry.protocolIdOf(standardNameEarly);
        String buildCropIdEarly = protocolIdEarly != null ? protocolIdEarly : standardNameEarly;
        ComputeStub.ModePlan modePlan = ComputeStub.modePlan(buildCropIdEarly, mode);
        String zone = com.cropcalendar.service.crop.CultivationRegion.zoneOf(lat, lon);

        // 播期可省略：用户只给作物和地点时，按适宜播期窗口自动取推荐日。
        // 前端新流程已经不传日期，老调用方仍可显式指定。
        // 注意：范围校验只针对「用户显式传入」的日期 —— 系统推荐的播期可能在未来
        // 几个月（如 11 月推荐水稻次年 4 月），用 30 天上限去卡它会导致默认流程全 400。
        boolean sowDateProvided = sowDate != null && !sowDate.isBlank();
        if (!sowDateProvided) {
            // 保护地优先用棚内茬口月份：露地窗口的霜期约束在棚里不成立，
            // 照搬会给出"3 月播番茄"这种与大棚实际茬口不符的推荐日。
            com.cropcalendar.service.crop.Cultivation.Window cw =
                    com.cropcalendar.service.crop.Cultivation.isProtected(mode) && modePlan != null
                            ? com.cropcalendar.service.crop.Cultivation.windowFor(
                                    com.cropcalendar.service.crop.CultivationRegion.monthsFor(
                                            modePlan.sowMonths(), zone), AppTime.today(), modePlan.source())
                            : null;
            if (cw != null && cw.recommendedDate() != null) {
                sowDate = cw.recommendedDate();
            } else {
                CropProperties.Props wp = CropProperties.of(standardNameEarly);
                PlantingWindow.Window w = PlantingWindow.of(wp, lat, lon, AppTime.today());
                if (w == null) {
                    HttpSupport.write(ex, 400, errJson("INVALID_INPUT",
                            "无法推算该作物的播期，请显式提供 sowingDate"));
                    return;
                }
                // 本地露地难成熟的作物没有推荐日：退到参考日，仍能出日历（前端已先提示过）
                sowDate = w.recommendedDate() != null ? w.recommendedDate() : w.fallbackDate();
            }
        }

        // 播期范围：近两年 ~ 未来 400 天（与 SowCheckHandler.HARD_FUTURE_DAYS 对齐）。
        // 历史下限（两年）不拦的话，用户会把「历史回放」当成系统失真；
        // 未来上限原本只放宽 30 天，但播期推算（sow-check）会推荐"下一季窗口"——
        // 比如 11 月推水稻会推荐次年 4 月，这些推荐日经 /api/sow-check 放行后
        // 被这里卡死，生成日历这一步直接 400（线上实测缺陷）。放宽到与播种计划
        // 一致的 400 天：远期日历按常年概览计算，临近播期刷新会换成真实预报。
        // 同时这里给出明确提示，而不是把 LocalDate.parse 的英文堆栈透给前端。
        LocalDate sowLocal;
        try {
            sowLocal = LocalDate.parse(sowDate.trim());
        } catch (DateTimeParseException e) {
            HttpSupport.write(ex, 400, errJson("INVALID_INPUT",
                    "sowDate 格式应为 yyyy-MM-dd，收到：" + sowDate));
            return;
        }
        LocalDate todayDate = AppTime.today();
        LocalDate minDate = todayDate.minusYears(2);
        LocalDate maxDate = todayDate.plusDays(400);
        // K15：系统推算的播期同样要校验窗口，不能因非用户提供就跳过
        if (sowLocal.isBefore(minDate) || sowLocal.isAfter(maxDate)) {
            HttpSupport.write(ex, 400, errJson("INVALID_INPUT",
                    "sowDate 只支持近两年内至未来 400 天内（" + minDate + " ~ " + maxDate
                            + "），收到：" + sowDate));
            return;
        }
        sowDate = sowLocal.toString();

        try {
            // T02：无论用户传的是「西红柿」还是「tomato」，先归一到标准名，
            // 再映射到规程 id；没有规程的作物交给下游按标准名处理。
            String standardName = CropRegistry.standardName(cropId);
            String protocolId = CropRegistry.protocolIdOf(standardName);
            String buildCropId = protocolId != null ? protocolId : standardName;

            // 结果缓存：同作物同播期同地点同面积同栽培方式的重复请求直接命中。
            // 栽培方式必须进 key：大棚与露地是两套节点集，混用缓存会串规程。
            String cacheKey = buildCropId + "|" + sowDate + "|"
                    + Math.round(lat * 100) / 100.0 + "|" + Math.round(lon * 100) / 100.0
                    + "|" + areaMu + "|" + mode + "|" + plotPh + "|" + plotMoisturePct
                    + "|" + plotSoilType + "|" + AppTime.today();
            long nowMs = System.currentTimeMillis();
            long ttlMs = Math.max(1, AppConfig.cacheTtlSeconds()) * 1000L;
            synchronized (CACHE) {
                Cached hit = CACHE.get(cacheKey);
                if (hit != null && nowMs - hit.at() < ttlMs) {
                    HttpSupport.write(ex, 200, hit.body().replace("\"cached\":false", "\"cached\":true"));
                    return;
                }
            }

            // 已经有一个后台生成任务在跑：立刻回 202，别在这里白等 LLM_WAIT_MS。
            // 否则前端每次轮询都要被阻塞约 1 秒，既拖慢进度提示也白占请求线程。
            if (ComputeStub.isGenerating(buildCropId)) {
                writeGenerating(ex);
                return;
            }

            CropProperties.Props props = CropProperties.of(buildCropId);
            TimelineResult r = orchestrator.build(buildCropId, sowDate, lat, lon, areaMu, mode);

            if (r.nodes().isEmpty()) {
                // 大模型生成要 30 秒上下，不能同步等：先告诉前端"在生成，稍后再来"，
                // 生成的 Future 留在后台，下次请求直接命中缓存。
                if (ComputeStub.isGenerating(buildCropId)) {
                    writeGenerating(ex);
                    return;
                }
                // 未知作物时给相似候选，用户不必猜名称；仍返回 422，不擅自替换作物。
                List<CropRegistry.Match> candidates = CropRegistry.search(cropId, 5);
                List<String> candidateJson = new ArrayList<>();
                for (CropRegistry.Match m : candidates) {
                    if (m.score() > 10) continue; // 编辑距离命中的弱候选不展示
                    candidateJson.add(Json.obj(
                            "canonical", Json.str(m.entry().canonical()),
                            "displayName", Json.str(m.entry().displayName()),
                            "matchedBy", Json.str(m.matchedBy())));
                }
                // 没有相似候选时给几个常见作物，至少让用户知道"能查什么"
                if (candidateJson.isEmpty()) {
                    for (CropRegistry.Entry e : CropRegistry.all()) {
                        if (candidateJson.size() >= 3) break;
                        if (CropRegistry.protocolIdOf(e.displayName()) == null) continue;
                        candidateJson.add(Json.obj(
                                "canonical", Json.str(e.canonical()),
                                "displayName", Json.str(e.displayName()),
                                "matchedBy", Json.str("supported")));
                    }
                }
                HttpSupport.write(ex, 422, Json.obj(
                        "error", Json.str("UNSUPPORTED_CROP"),
                        "message", Json.str("暂不支持该作物品种"),
                        "requestedCrop", Json.str(cropId),
                        "normalizedCrop", standardName != null && !standardName.equals(cropId)
                                ? Json.str(standardName) : "null",
                        "suggestions", Json.arr(candidateJson)));
                return;
            }

            // 地块因子：把 pH/墒情/土壤质地/常年降水转成补充节点，
            // 不改写作物规程本身 —— 规程答"正常怎么种"，补充节点答"你这地块还要多做什么"。
            String subZone = com.cropcalendar.service.crop.CultivationRegion.subZoneOf(lat, lon, zone);
            List<com.cropcalendar.service.crop.PlotFactorAdvisor.Factor> plotFactors =
                    com.cropcalendar.service.crop.PlotFactorAdvisor.advise(
                            new com.cropcalendar.service.crop.PlotFactorAdvisor.Input(
                                    standardName, zone, subZone,
                                    com.cropcalendar.service.crop.Cultivation.isProtected(mode),
                                    plotPh, plotMoisturePct, plotSoilType, sowLocal, lat, lon));
            List<com.cropcalendar.orchestration.TimelineOrchestrator.NodeView> merged =
                    new ArrayList<>(r.nodes());
            for (com.cropcalendar.service.crop.PlotFactorAdvisor.ExtraNode e
                    : com.cropcalendar.service.crop.PlotFactorAdvisor.toNodes(plotFactors, sowLocal)) {
                merged.add(new com.cropcalendar.orchestration.TimelineOrchestrator.NodeView(
                        e.dayOffset(), e.date(), e.opType(), e.title(), e.desc(),
                        "plan", "", e.desc(), "", true, "season", "", "", "", List.of()));
            }
            // 补充节点按自己的 dayOffset 插入正确位置，不要追加在收获之后。
            merged.sort(Comparator.comparingInt(NodeView::dayOffset)
                    .thenComparing(NodeView::date, Comparator.nullsLast(Comparator.naturalOrder())));
            TimelineResult enriched = new TimelineResult(
                    r.cropId(), r.sowDate(), r.generatedAt(), r.dataTime(), r.weatherStatus(),
                    r.weatherNote(), r.weatherSummary(), r.termHint(), merged, r.marketHints(),
                    r.mode(), r.modeLabel(), r.modeSource(), r.modeNote());
            List<String> factorJson = new ArrayList<>();
            for (com.cropcalendar.service.crop.PlotFactorAdvisor.Factor f : plotFactors) {
                factorJson.add(Json.obj(
                        "key", Json.str(f.key()),
                        "title", Json.str(f.title()),
                        "detail", Json.str(f.detail()),
                        "source", Json.str(f.source()),
                        "basis", Json.str(f.basis()),
                        "dayOffset", Json.num((double) f.dayOffset())));
            }
            String body = toContractJson(enriched, standardName, cropId, props, areaMu,
                    sowLocal, lat, lon, mode, modePlan, Json.arr(factorJson));
            // 注入缓存标记（toContractJson 以 } 结尾），命中时把 false 翻成 true
            body = body.substring(0, body.length() - 1) + ",\"cached\":false}";
            synchronized (CACHE) {
                CACHE.put(cacheKey, new Cached(nowMs, body));
            }
            HttpSupport.write(ex, 200, body);

        } catch (IllegalArgumentException e) {
            HttpSupport.write(ex, 400, errJson("INVALID_INPUT", e.getMessage()));
        } catch (Exception e) {
            e.printStackTrace();
            HttpSupport.write(ex, 500, errJson("INTERNAL_ERROR", String.valueOf(e.getMessage())));
        }
    }

    /**
     * 转换成前端契约 v3 格式。
     */
    private static String toContractJson(TimelineResult r) {
        return toContractJson(r, null, null, null, 0, null, 0, 0, r.mode(), null, "[]");
    }

    private static String toContractJson(TimelineResult r, String cropName, String requestedCrop,
                                         CropProperties.Props props, double areaMu,
                                         LocalDate sowDate, double lat, double lon,
                                         String mode, ComputeStub.ModePlan modePlan,
                                         String plotFactorsJson) {
        LocalDate todayDate = AppTime.today();
        String today = todayDate.toString();
        String dataSource = mapDataSource(r.weatherStatus());
        String dataTime = r.dataTime() != null ? r.dataTime() : null;

        List<String> nodesJson = new ArrayList<>();
        List<NodeMeta> metas = new ArrayList<>();
        int seq = 0;
        for (NodeView n : r.nodes()) {
            seq++;
            String status = mapStatus(n.status());
            boolean seasonal = "season".equals(n.precision());
            // 远期节点不是"预测"，是"按规程排期 + 常年气候提示"，用 planned 单独标出来，
            // 免得前端把它和"预报说那天不宜打药"混为一谈
            String certainty = seasonal ? "planned"
                    : ("certain".equals(dataSource) ? "certain" : "predicted");
            if (!seasonal && (status.equals("yellow") || status.equals("red"))) certainty = "predicted";

            String reasons = n.reason() != null && !n.reason().isBlank()
                    ? Json.arr(List.of(Json.str(n.reason())))
                    : "[]";

            // T04：未来第 5 天（含）之后的节点，天气已经是预报值，必须标注"仅供参考"
            // 远期(season)节点走的是气候概览，不属于预报，不能挂这个标签
            boolean forecastNote = false;
            if (!seasonal) {
                try {
                    forecastNote = LocalDate.parse(n.date()).isAfter(AppTime.today().plusDays(4));
                } catch (Exception ignored) {
                    // 日期异常就不标注，避免误标
                }
            }

            // W03 四段式字段推导：为什么 / 天气支持 / 可信度标签 / 劳动投入
            String why = (n.reason() != null && !n.reason().isBlank())
                    ? n.reason() : fallbackWhy(status, n.dayOffset());
            String support = buildSupport(n, seasonal);
            String confidenceTag = seasonal ? "常年概览"
                    : (n.climateNormal() ? "常年气候" : "短期预报");
            String laborJson = buildLabor(n.guidance(), n.opType());

            String nodeJson = Json.obj(
                    "nodeId", Json.str(String.valueOf(seq)),
                    "nodeSeq", String.valueOf(seq),
                    "daysAfterSowing", String.valueOf(n.dayOffset()),
                    "date", Json.str(n.date()),
                    "operationType", Json.str(n.opType()),
                    "name", Json.str(n.title()),
                    "description", Json.str(n.desc() != null ? n.desc() : ""),
                    "status", Json.str(status),
                    "copy", Json.str(n.suggest()),
                    // W03 四段式：②为什么 —— 每个节点都必须有，判定理由为空时给排期依据兜底
                    "why", Json.str(why),
                    // W03 四段式：③天气/水质支持 + 可信度标签紧跟其后
                    "support", Json.str(support),
                    "confidenceTag", Json.str(confidenceTag),
                    // W03 劳动投入：人数/时长/工具
                    "labor", laborJson,
                    "reasons", reasons,
                    "guidance", n.guidance() == null || n.guidance().isBlank()
                            ? "null" : Json.str(n.guidance()),
                    "forecastNote", String.valueOf(forecastNote),
                    "climateNormal", String.valueOf(n.climateNormal()),
                    "precision", Json.str(n.precision() == null ? "forecast" : n.precision()),
                    "outlook", n.outlook() == null || n.outlook().isBlank() ? "null" : n.outlook(),
                    "rescheduleAdvice", "null",
                    "certainty", Json.str(certainty),
                    "weatherIcon", n.weatherIcon() != null ? Json.str(n.weatherIcon()) : "null",
                    "severeWeatherAlert", severeWeatherAlert(n) == null ? "null" : Json.str(severeWeatherAlert(n)),
                    "suitability", n.suitability() != null ? Json.str(n.suitability()) : "null",
                    "weatherFactors", n.weatherFactors() != null
                            ? Json.arr(n.weatherFactors().stream().map(Json::str).toList())
                            : "[]",
                    "festivalIcon", "null");
            nodesJson.add(nodeJson);
            metas.add(new NodeMeta(n, status, certainty));
        }

        // 今日结论：只有「日期正好是今天」的节点才能说「今天该做什么」。
        // 没有当天节点时，退到「下一个农事节点」或「本季已结束」，绝不再把
        // 第一个（甚至几个月前/后的）节点当成今日建议。
        String todayConclusion = "null";
        NodeMeta ref = null;
        String conclusionCopy = null;
        int refIndex = 0;
        for (int i = 0; i < metas.size(); i++) {
            NodeMeta m = metas.get(i);
            if (m.node().date().equals(today)) {
                ref = m;
                refIndex = i + 1;
                conclusionCopy = m.node().suggest();
                break;
            }
        }
        if (ref == null) {
            for (int i = 0; i < metas.size(); i++) {
                NodeMeta m = metas.get(i);
                try {
                    LocalDate d = LocalDate.parse(m.node().date());
                    if (d.isAfter(todayDate)) {
                        ref = m;
                        refIndex = i + 1;
                        conclusionCopy = "今天不在农事节点上；下一个节点「" + m.node().title()
                                + "」还有 " + ChronoUnit.DAYS.between(todayDate, d) + " 天（"
                                + m.node().date() + "）";
                        break;
                    }
                } catch (Exception ignored) {
                    // 日期异常的节点不参与「下一个节点」判断
                }
            }
            if (ref == null && !metas.isEmpty()) {
                ref = metas.get(metas.size() - 1);
                refIndex = metas.size();
                conclusionCopy = "本季农事节点已全部过去（最后节点「" + ref.node().title()
                        + "」于 " + ref.node().date() + "）；如需新一季，请调整播期后重新生成";
            }
        }
        if (ref != null) {
            todayConclusion = Json.obj(
                    "nodeId", Json.str(String.valueOf(refIndex)),
                    "operationType", Json.str(ref.node().opType()),
                    "status", Json.str(ref.status()),
                    "copy", Json.str(conclusionCopy != null ? conclusionCopy : ref.node().suggest()),
                    "certainty", Json.str(ref.certainty()));
        }

        List<String> reminders = r.marketHints().stream().map(h -> Json.obj(
                "festivalName", Json.str(h.festival()),
                "festivalDate", h.date() == null ? "null" : Json.str(h.date().toString()),
                "windowStart", h.date() == null ? "null" : Json.str(h.date().minusDays(h.daysTo()).toString()),
                "saleWindowDays", String.valueOf(h.daysTo()),
                "reminderCopy", Json.str(h.tip())
        )).toList();

        TermHint t = r.termHint();
        if (t != null && t.name() != null) {
            reminders = new ArrayList<>(reminders);
            reminders.add(Json.obj(
                    "festivalName", Json.str(t.name()),
                    "festivalDate", Json.str(AppTime.today().plusDays(t.daysTo()).toString()),
                    "windowStart", Json.str(AppTime.today().toString()),
                    "saleWindowDays", String.valueOf(t.daysTo()),
                    "reminderCopy", Json.str(t.tip())));
        }

        return Json.obj(
                "apiVersion", Json.str("v1"),
                // T02：把归一结果回传，前端可显示「输入：西红柿 → 作物：番茄」
                "cropName", cropName != null ? Json.str(cropName) : "null",
                "requestedCrop", requestedCrop != null ? Json.str(requestedCrop) : "null",
                "cropProperties", propsJson(props),
                // T17：回传实际用于换算的面积，前端可确认"按 2 亩算"是否生效
                "areaMu", areaMu > 0 ? Json.num(areaMu) : "null",
                "dataSource", Json.str(dataSource),
                "dataTime", dataTime != null ? Json.str(dataTime) : "null",
                "weatherSummary", r.weatherSummary() != null ? Json.str(r.weatherSummary()) : "null",
                "todayConclusion", todayConclusion,
                // 栽培方式：前端据此显示「大棚规程 / 温室规程 / 露地规程」并提示是否专用
                "cultivation", Json.obj(
                        "mode", Json.str(r.mode()),
                        "label", Json.str(r.modeLabel()),
                        "source", Json.str(r.modeSource()),
                        "zone", Json.str(com.cropcalendar.service.crop.CultivationRegion.zoneOf(lat, lon)),
                        "regionBasis", Json.str(com.cropcalendar.service.crop.CultivationRegion.basis(
                                com.cropcalendar.service.crop.CultivationRegion.zoneOf(lat, lon))),
                        "regionNote", Json.str(!com.cropcalendar.service.crop.Cultivation.isProtected(mode)
                                ? "露地窗口已按农业大区分别计算"
                                : com.cropcalendar.service.crop.CultivationRegion.note(
                                        com.cropcalendar.service.crop.CultivationRegion.zoneOf(lat, lon),
                                        modePlan == null ? List.of() : modePlan.sowMonths())),
                        "note", r.modeNote() != null ? Json.str(r.modeNote()) : "null",
                        "sowMonths", Json.arr(modePlan == null ? List.of()
                                : modePlan.sowMonths().stream().map(String::valueOf).toList())),
                "subZone", Json.str(com.cropcalendar.service.crop.CultivationRegion.subZoneOf(lat, lon,
                        com.cropcalendar.service.crop.CultivationRegion.zoneOf(lat, lon))),
                "plotFactors", plotFactorsJson == null ? Json.arr(List.of()) : plotFactorsJson,
                // C1：非阻塞播期提示——作物适生区/播期窗口与用户地块的对照，不改变生成结果
                "sowWindow", sowWindowJson(props, sowDate, lat, lon, mode, modePlan),
                "nodes", Json.arr(nodesJson),
                "reminders", Json.arr(reminders));
    }

    /**
     * 按纬度（西南看经度）挑选作物的常规播期窗口，与用户填写的播期对照。
     * 只做提示，不拦截请求：作物在非典型区域也可能试种，页面需要说明"仍按你填的日期生成"。
     */
    private static String sowWindowJson(CropProperties.Props p, LocalDate sowDate, double lat, double lon,
                                       String mode, ComputeStub.ModePlan plan) {
        if (sowDate == null) return "null";

        // 保护地有茬口月份时，用棚内窗口对照，而不是露地窗口 ——
        // 两者本来就不是一回事：温室番茄秋冬茬 8—9 月育苗，露地窗口是 3—4 月。
        boolean protectedMode = com.cropcalendar.service.crop.Cultivation.isProtected(mode);
        if (protectedMode && plan != null && plan.sowMonths() != null && !plan.sowMonths().isEmpty()) {
            String zone = com.cropcalendar.service.crop.CultivationRegion.zoneOf(lat, lon);
            List<Integer> months = com.cropcalendar.service.crop.CultivationRegion.monthsFor(plan.sowMonths(), zone);
            String label = plan.label() == null || plan.label().isBlank()
                    ? com.cropcalendar.service.crop.Cultivation.label(mode) : plan.label();
            boolean inWindow = months.contains(sowDate.getMonthValue());
            String copy = "按" + zone + "·" + label + "茬口（" + monthRange(months) + "），你填的 "
                    + sowDate.getMonthValue() + " 月" + (inWindow ? "在其内。" : "不在窗口内，仍会按你填的日期生成。")
                    + "〔" + com.cropcalendar.service.crop.CultivationRegion.basis(zone) + "〕"
                    + (plan.source() != null && !plan.source().isBlank() ? "〔依据：" + plan.source() + "〕" : "");
            return Json.obj(
                    "region", Json.str(zone),
                    "regionBasis", Json.str(com.cropcalendar.service.crop.CultivationRegion.basis(zone)),
                    "regionNote", Json.str(com.cropcalendar.service.crop.CultivationRegion.note(zone, plan.sowMonths())),
                    "months", Json.arr(months.stream().map(String::valueOf).toList()),
                    "inWindow", String.valueOf(inWindow),
                    "precision", Json.str("researched"),
                    "copy", Json.str(copy));
        }
        if (p == null) return "null";
        String region = "华北";
        List<Integer> months = p.sowMonths();
        if (lon <= 105 && lat >= 26 && lat <= 34.5 && p.hasSouthwest()) {
            region = "西南";
            months = p.sowMonthsSouthwest();
        } else if (lat >= 40) {
            if (lon >= 118 && p.hasNortheast()) {
                region = "东北";
                months = p.sowMonthsNortheast();
            } else if (p.hasNorthwest()) {
                region = "西北";
                months = p.sowMonthsNorthwest();
            } else if (p.hasNortheast()) {
                region = "东北";
                months = p.sowMonthsNortheast();
            }
        } else if (lat < 32 && p.hasSouthMonths()) {
            region = "长江以南";
            months = p.sowMonthsSouth();
        }
        if (months == null || months.isEmpty()) return "null";
        boolean inWindow = months.contains(sowDate.getMonthValue());
        String copy;
        if (inWindow) {
            copy = "按" + region + "常规播期（" + monthRange(months) + "），你填的 "
                    + sowDate.getMonthValue() + " 月在其内。";
        } else {
            copy = "该作物在" + region + "的常规播期为 " + monthRange(months) + "；你填的 "
                    + sowDate.getMonthValue() + " 月不在窗口内，仍会按你填的日期生成，建议核对播期。";
        }
        if (!"researched".equals(p.precision())) {
            copy = copy + "（该播期窗口为按作物类别推定，供参考）";
        }
        if (!"长江以南".equals(region) && p.hasSouthMonths()) {
            copy = copy + " 南方（长江以南）窗口为 " + monthRange(p.sowMonthsSouth()) + "。";
        }
        if (protectedMode) {
            // 没有专用茬口就别假装有：窗口仍是露地口径，用于提示，不当作棚内推荐
            copy = copy + "（保护地栽培：该作物暂无大棚/温室专用茬口数据，此窗口按露地推算，仅供参考）";
        }
        return Json.obj(
                "region", Json.str(region),
                "months", Json.arr(months.stream().map(String::valueOf).toList()),
                "inWindow", String.valueOf(inWindow),
                "copy", Json.str(copy));
    }

    /** 把月份列表写成"4–6 月"或"3、6–7 月"，用于中文提示。 */
    private static String monthRange(List<Integer> months) {
        List<Integer> sorted = new ArrayList<>(months);
        sorted.sort(Integer::compareTo);
        StringBuilder sb = new StringBuilder();
        int i = 0;
        while (i < sorted.size()) {
            int start = sorted.get(i);
            int end = start;
            while (i + 1 < sorted.size() && sorted.get(i + 1) == end + 1) {
                end = sorted.get(++i);
            }
            if (sb.length() > 0) sb.append("、");
            sb.append(start);
            if (end != start) sb.append("–").append(end);
            i++;
        }
        return sb.append(" 月").toString();
    }

    /** 把节点天气标识映射成共享 timeline-logic 认识的恶劣天气 code。 */
    private static String severeWeatherAlert(NodeView n) {
        if (n == null) return null;
        String icon = n.weatherIcon() == null ? "" : n.weatherIcon();
        if ("heavyRain".equals(icon) || "storm".equals(icon)) return "heavyRain";
        if ("windy".equals(icon) || "gale".equals(icon)) return "gale";
        String factors = n.weatherFactors() == null ? "" : String.join(" ", n.weatherFactors());
        if (factors.contains("霜冻") || factors.contains("低温")) return "frost";
        if (factors.contains("高温") || factors.contains("热害")) return "highTemp";
        return null;
    }

    private static String lifespanLabel(String lifespan) {
        if (lifespan == null) return "";
        return switch (lifespan) {
            case "annual" -> "一年生";
            case "biennial" -> "二年生";
            case "perennial" -> "多年生";
            default -> "";
        };
    }

    /** T07：把作物属性带出去，前端可显示熟制与年限，也让"为什么有两季"有据可查 */
    private static String propsJson(CropProperties.Props p) {
        if (p == null) return "null";
        return Json.obj(
                "displayName", Json.str(p.displayName()),
                "growthCycle", Json.str(p.growthCycle()),
                "lifespan", Json.str(p.lifespan()),
                "lifespanLabel", Json.str(lifespanLabel(p.lifespan())),
                "croppingSystem", Json.str(p.croppingSystem()),
                "totalDays", String.valueOf(p.totalDays()),
                "suitableSeason", Json.str(p.suitableSeason()),
                "suitableRegion", Json.str(p.suitableRegion()),
                "tempRequirement", Json.str(p.tempRequirement()),
                "source", Json.str(p.source()));
    }

    private static String mapStatus(String s) {
        return switch (s) {
            case "ok" -> "green";
            case "plan" -> "plan";
            case "caution" -> "yellow";
            case "degraded" -> "red";
            default -> "yellow";
        };
    }

    private static String mapDataSource(String s) {
        return "ok".equals(s) ? "realtime" : "unavailable";
    }

    private static String errJson(String code, String msg) {
        return HttpSupport.compatError(code, msg);
    }

    /** 规程还在后台生成：统一的 202 响应，前端据此轮询（retryAfter 秒）。 */
    private static void writeGenerating(HttpExchange ex) throws IOException {
        HttpSupport.write(ex, 202, Json.obj(
                "code", Json.str("20201"),
                "message", Json.str("该作物的农事规程正在生成，请稍后重试"),
                "data", "null",
                "retryAfter", String.valueOf(4)));
    }

    private static String str(Object o) {
        return o == null ? null : o.toString();
    }

    private static double num(Object o, double fallback) {
        if (o instanceof Number n) return n.doubleValue();
        if (o instanceof String s) {
            try { return Double.parseDouble(s); } catch (NumberFormatException e) { return fallback; }
        }
        return fallback;
    }

    /* ============================================================
     * W03 · 节点四段式：②为什么 ③天气/水质支持 + 可信度标签 + 劳动投入
     * ============================================================ */

    /** ② 为什么：没有判定理由时给一句排期依据兜底，不允许空着 —— 用户得知道这活儿为什么排在今天 */
    private static String fallbackWhy(String status, int dayOffset) {
        if ("plan".equals(status)) return "按农事规程第 " + dayOffset + " 天排定，临近作业再看墒情微调";
        if ("green".equals(status)) return "到达规程排期日，天气在适宜作业窗口内";
        if ("yellow".equals(status)) return "天气接近适宜边界，建议关注临近预报再动手";
        if ("red".equals(status)) return "天气不在适宜作业窗口内，建议改期";
        return "按农事规程排定";
    }

    /** ③ 天气/水质支持：一句话说清当天条件撑不撑得住；远期节点诚实说按常年概览 */
    private static String buildSupport(NodeView n, boolean seasonal) {
        if (seasonal) return "超出预报期，按常年同期气候安排，作业前 7 天再看预报";
        if (n.weatherFactors() != null && !n.weatherFactors().isEmpty()) {
            StringBuilder sb = new StringBuilder();
            for (String f : n.weatherFactors()) {
                if (sb.length() > 0) sb.append("，");
                sb.append(f);
            }
            return sb.toString();
        }
        if (n.climateNormal()) return "预报未覆盖，按常年气候安排，临近再刷新";
        return "天气数据未获取，按规程默认安排";
    }

    /**
     * 劳动投入：工具取自规程 guidance.tools；人数与时长按农事类型估算，
     * 是参考值不是承诺 —— 出工前用户自己再掂量。
     */
    private static String buildLabor(String guidanceJson, String opType) {
        int people = 2;
        int hours = 3;
        if (opType != null) {
            switch (opType) {
                case "sowing": case "transplant": people = 2; hours = 4; break;
                case "watering": case "irrigation": people = 1; hours = 2; break;
                case "fertilize": people = 2; hours = 3; break;
                case "pest": case "spray": people = 1; hours = 2; break;
                case "harvest": people = 3; hours = 6; break;
                case "prune": case "thin": people = 2; hours = 3; break;
                default: break;
            }
        }
        StringBuilder tools = new StringBuilder("[");
        if (guidanceJson != null) {
            java.util.regex.Matcher m = java.util.regex.Pattern
                    .compile("\"tools\"\\s*:\\s*\\[([^\\]]*)\\]").matcher(guidanceJson);
            if (m.find()) {
                java.util.regex.Matcher q = java.util.regex.Pattern
                        .compile("\"([^\"]+)\"").matcher(m.group(1));
                while (q.find()) {
                    if (tools.length() > 1) tools.append(',');
                    tools.append(Json.str(q.group(1)));
                }
            }
        }
        tools.append(']');
        return Json.obj("people", String.valueOf(people),
                "hours", String.valueOf(hours), "tools", tools.toString());
    }
}
