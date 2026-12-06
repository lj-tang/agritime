package com.cropcalendar.api;

import com.cropcalendar.config.AppConfig;

import com.cropcalendar.util.AppTime;
import com.cropcalendar.service.crop.AgroZone;
import com.cropcalendar.service.crop.CropProperties;
import com.cropcalendar.service.crop.CropRegistry;
import com.cropcalendar.service.crop.PlantingWindow;
import com.cropcalendar.service.plot.PlotHistory;
import com.cropcalendar.util.Json;
import com.cropcalendar.util.JsonParser;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * /api/sow-check —— 播种前的常识拦截
 *
 * 原来的日历对输入照单全收：输入"水稻 + 12 月 + 哈尔滨"照样生成一整条时间线，
 * 用户看到的是排得整整齐齐的假计划。真实农户不会这么干，系统也不该配合。
 *
 * 这里按农事常识做三级判定：
 *   block —— 明显不成立，必须改（作物区域不符、播季不符、日期已过收获期、未来太远）
 *   warn  —— 能种但不建议（播期擦边、生育期撞霜冻、积温可能不足）
 *   ok    —— 放行
 *
 * T19 起支持 POST：把地块 id 与该用户已有的作物记录一起传上来，
 * 追加"同地块茬口重叠（阻断）/ 连作（提醒）/ 跨地块农忙重叠（提醒）"三类判定。
 * GET 仍保留，供 curl 与旧前端使用（无地块记录，只做常识判定）。
 *
 * 判定只依赖作物属性库、经纬度常年气候与用户自己录的记录，不臆造"今年一定怎样"的结论。
 */
public class SowCheckHandler implements HttpHandler {

    /**
     * 播种计划的合理提前量。
     * 秋播、育苗移栽常常提前一两个月安排，所以 60 天内属于正常计划范畴；
     * 超过 60 天才算"明显不合理"，因为茬口和天气都还没定。
     */
    private static final int PLANNED_FUTURE_DAYS = 60;
    /**
     * 超过这个天数连计划都谈不上。
     *
     * V5.3 起放宽到 400 天：用户不再填日期，系统会自己推荐"下一季窗口"——
     * 比如 11 月查大蒜，推荐的是次年 9~10 月（约 300 天后）。若仍按 120 天拦，
     * 系统推荐的日期会被自己判死，主流程直接走不通。
     */
    private static final int HARD_FUTURE_DAYS = 400;

    @Override
    public void handle(HttpExchange ex) throws IOException {
        HttpSupport.cors(ex);
        if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
            ex.sendResponseHeaders(204, -1);
            ex.close();
            return;
        }
        if (!HttpSupport.requireMethod(ex, "GET", "POST")) return;  // bugfix：PUT/DELETE 应返 405
        String crop;
        String sowRaw;
        double lat;
        double lon;
        String plotId = null;
        String plotType = null;
        List<Map<String, Object>> records = List.of();

        if ("POST".equalsIgnoreCase(ex.getRequestMethod())) {
            String body;
            try {
                body = HttpSupport.body(ex);
            } catch (IOException e) {
                HttpSupport.write(ex, 413, HttpSupport.compatError("请求体过大"));
                return;
            }
            // bugfix：畸形 JSON 抛 IllegalArgumentException 会逃出 handle 导致 HTTP 000
            Object parsed;
            try { parsed = JsonParser.parse(body); }
            catch (RuntimeException e) {
                HttpSupport.write(ex, 400, HttpSupport.compatError("请求体不是合法 JSON"));
                return;
            }
            if (!(parsed instanceof Map<?, ?> map)) {
                HttpSupport.write(ex, 400, HttpSupport.compatError("请求体不是合法 JSON"));
                return;
            }
            crop = HttpSupport.trimToNull(str(map.get("crop")));
            sowRaw = HttpSupport.trimToNull(str(map.get("sowDate")));
            lat = num(map.get("lat"), AppConfig.defaultLat());
            lon = num(map.get("lon"), AppConfig.defaultLon());
            plotId = HttpSupport.trimToNull(str(map.get("plotId")));
            plotType = HttpSupport.trimToNull(str(map.get("plotType")));
            records = recordsOf(map.get("records"));
        } else {
            Map<String, String> q = HttpSupport.query(ex.getRequestURI().getRawQuery());
            crop = HttpSupport.trimToNull(q.get("crop"));
            sowRaw = HttpSupport.trimToNull(q.get("sowDate"));
            lat = HttpSupport.parseDouble(q.get("lat"), AppConfig.defaultLat());
            lon = HttpSupport.parseDouble(q.get("lon"), AppConfig.defaultLon());
            plotId = HttpSupport.trimToNull(q.get("plotId"));
            plotType = HttpSupport.trimToNull(q.get("plotType"));
        }

        if (crop == null) {
            HttpSupport.write(ex, 400, HttpSupport.compatError("缺少 crop"));
            return;
        }
        // 先看是不是精确认识这个作物。standardName 对认不出的输入会原样返回，
        // 所以不能用它判空 —— 那样"冬小麦"会被当成已知作物放行，白白生成一份假日历。
        List<CropRegistry.Match> hits = CropRegistry.search(crop, 5);
        boolean exact = !hits.isEmpty() && hits.get(0).score() <= 2;
        CropProperties.Props props = exact ? CropProperties.of(hits.get(0).entry().displayName()) : null;
        String standard = props != null ? hits.get(0).entry().displayName() : CropRegistry.standardName(crop);

        if (props == null) {
            // 认不出就不给"能种"的结论。宁可让用户多点一下确认，也不排一份错的日历。
            List<String> cands = new ArrayList<>();
            for (CropRegistry.Match m : hits) {
                cands.add(Json.obj("name", Json.str(m.entry().displayName()), "score", Json.num(m.score())));
            }
            String detail = cands.isEmpty()
                    ? "作物库里没有「" + crop + "」，无法判断播期是否合理"
                    : "作物库里没有「" + crop + "」这个品种，但有相近的：" + joinNames(cands);
            List<String> items = new ArrayList<>();
            items.add(Json.obj(
                    "level", Json.str("block"),
                    "code", Json.str("unknown-crop"),
                    "title", Json.str("未识别到该作物"),
                    "detail", Json.str(detail),
                    "suggestion", Json.str(cands.isEmpty()
                            ? "换个标准名试试（如「水稻」「小麦」「玉米」）"
                            : "点上面的候选确认，或改用标准名")));
            HttpSupport.write(ex, 200, Json.obj(
                    "verdict", Json.str("block"),
                    "crop", Json.str(crop),
                    "items", Json.arr(items),
                    "candidates", Json.arr(cands)));
            return;
        }

        LocalDate today = AppTime.today();
        LocalDate sow;
        try {
            sow = sowRaw == null ? null : LocalDate.parse(sowRaw);
        } catch (Exception e) {
            HttpSupport.write(ex, 400, HttpSupport.compatError("sowDate 格式应为 yyyy-MM-dd"));
            return;
        }

        String region = AgroZone.regionOf(lat, lon);
        List<String> items = new ArrayList<>();

        // ---- 0. 栽培方式：大棚/温室不是露地的替代品，霜期与播季判定必须换一套 ----
        String mode = com.cropcalendar.service.crop.Cultivation.normalize(plotType);
        boolean protectedMode = com.cropcalendar.service.crop.Cultivation.isProtected(mode);
        String modeLabel = com.cropcalendar.service.crop.Cultivation.label(mode);
        // 属性库的 cropId 是 C031 这类编号，规程表用的是 tomato 这类 id，
        // 直接拿 props.cropId() 查会永远查不到棚型规程（实测把大棚判成 fallback）。
        String protocolId = com.cropcalendar.service.crop.CropRegistry.protocolIdOf(standard);
        com.cropcalendar.compute.ComputeStub.ModePlan modePlan =
                com.cropcalendar.compute.ComputeStub.modePlan(
                        protocolId != null ? protocolId : props.cropId(), mode);
        boolean modeOfficial = protectedMode && modePlan != null && modePlan.hasNodes();

        // ---- 1. 区域是否对口 ----
        //
        // 这条不能一刀切判死：水稻的主产区写的是"华南、长江流域"，但华北有小站稻、
        // 东北有盘锦稻，直接 block 会误伤真实种植。只有跨气候带（热带/南亚热带作物
        // 跑到东北、西北）才拦，其余降级为提醒，让用户自己确认品种适应性。
        if (!AgroZone.regionMatches(props.suitableRegion(), region)) {
            boolean crossZone = isCrossClimateZone(props.suitableRegion(), region);
            items.add(item(crossZone ? "block" : "warn",
                    "region-mismatch",
                    crossZone ? "该作物与本地气候带不符" : "该作物主产区不在本地",
                    standard + " 的主产区是「" + props.suitableRegion() + "」，当前地块在「" + region + "」。"
                            + (crossZone ? "跨气候带种植，积温与无霜期都难以满足。" : "本地若有引种成功的品种仍可种植。"),
                    crossZone ? "换成适合" + region + "的品种，或确认地块坐标是否正确"
                            : "建议先小面积试种，并向当地农技部门确认品种适应性"));
        }

        // ---- 2. 日期本身的合理性 ----
        if (sow != null) {
            long delta = ChronoUnit.DAYS.between(today, sow);
            if (delta > HARD_FUTURE_DAYS) {
                items.add(item("block", "too-far", "播种日期太远，排不出有意义的日历",
                        "距离今天还有 " + delta + " 天。茬口和前作都还没定，日历只能靠猜。",
                        "等进入 " + HARD_FUTURE_DAYS + " 天以内再生成；现在可以先在「我的地块」记下计划"));
            } else if (delta > PLANNED_FUTURE_DAYS) {
                items.add(item("warn", "plan-only", "属于远期计划",
                        "距离今天还有 " + delta + " 天。可以按计划播期排农事节点，"
                                + "但这段时间的天气结论只能给常年概览，不能当作预报。",
                        "日历生成后，临近播种前 10 天再刷新一次，会换成真实预报"));
            }
            int total = props.totalDays() > 0 ? props.totalDays() : 120;
            // 过去太久的播期排出来也没有农事意义，但"看历史复盘"是合理需求，
            // 所以只拦两年以上的，其余降级为提醒。
            if (delta < -730) {
                items.add(item("block", "too-old", "这个日期太久远",
                        "距今已 " + Math.abs(delta) + " 天，超出可查询范围。",
                        "改到近两年内；若只是想回顾，可用时间线上的历史查询"));
            } else if (delta < 0 && Math.abs(delta) > total) {
                items.add(item("warn", "past-maturity", "已过理论成熟期",
                        standard + " 全生育期约 " + total + " 天，从 " + sow + " 算起已经 " + Math.abs(delta)
                                + " 天，理论上早已收获。",
                        "可以生成日历用于复盘；若要安排下一季，请改用新的播期"));
            }

            // ---- 3. 播季是否对口 ----
            // 与 /api/sow-window 共用 PlantingWindow.monthsFor：推荐日和校验必须是同一套规则，
            // 否则会出现"系统推荐的日期，自己校验不通过"这种自相矛盾。
            boolean modeSeason = protectedMode && modePlan != null && !modePlan.sowMonths().isEmpty();
            Set<Integer> months = modeSeason
                    ? new java.util.LinkedHashSet<>(com.cropcalendar.service.crop.CultivationRegion.monthsFor(
                            modePlan.sowMonths(), region))
                    : PlantingWindow.monthsFor(props, lat, lon);
            if (modeSeason && !months.contains(sow.getMonthValue())) {
                // 棚内可以人为造温，播期本就可跨季；只说"与棚内常规茬口不同"，不判死
                items.add(item("warn", "facility-season",
                        "不在" + modeLabel + "常规茬口内",
                        modeLabel + "常规茬口为 " + AgroZone.monthsText(months) + "，你选的是 "
                                + sow.getMonthValue() + " 月。棚内温度可控，仍可安排，但要确认加温/保温能力。",
                        "建议按棚内茬口安排；若确实要做反季节，确认夜间最低温能达到作物要求"));
            }
            String seasonText = props.hasSowMonths()
                    ? AgroZone.monthsText(months) + "（精确播期）"
                    : "「" + props.suitableSeason() + "」（约 " + AgroZone.monthsText(months) + "）";
            // 保护地走上面的 facility-season 分支；这里只处理露地口径。
            // 露地无专用茬口时，保护地也降级为提醒 —— 棚内能调温，直接判死是错的。
            if (!modeSeason && !months.isEmpty() && !months.contains(sow.getMonthValue())) {
                boolean nearEdge = months.contains(sow.getMonthValue() - 1) || months.contains(sow.getMonthValue() + 1)
                        || months.contains(sow.getMonthValue() + 11) || months.contains(sow.getMonthValue() - 11);
                if (nearEdge || protectedMode) {
                    items.add(item("warn", "season-edge", "播期贴近适播窗口边缘",
                            standard + " 的露地适播期是" + seasonText + "，你选的 " + sow.getMonthValue() + " 月 "
                                    + sow.getDayOfMonth() + " 日" + (nearEdge ? "在窗口外沿" : "不在窗口内")
                                    + (protectedMode ? "；保护地可调温，仍可安排。" : "。"),
                            protectedMode ? "棚内安排反季节生产，需确认保温与加温能力"
                                    : "窗口外沿播种风险可控，但建议加盖地膜或改用早熟品种"));
                } else {
                    items.add(item("block", "season-mismatch", "播期不在适播季",
                            standard + " 的适播期是" + seasonText + "，你选的是 " + sow.getMonthValue() + " 月。",
                            "改到适播期内，或换一个适合" + AgroZone.seasonName(sow.getMonth()) + "季播种的作物"));
                }
            }

            // ---- 4. 霜期 / 越冬 ----
            // 只有明确「耐寒/越冬」的作物才允许播在霜期、或让收获跨进霜期。
            // 喜温作物霜前收不了就是不能种；喜冷凉作物能耐轻霜，只提醒不强拦。
            // 多年生作物跳过：它的 totalDays 是"几年投产"（如苹果 3650），
            // 拿去和 187 天无霜期比毫无意义，而且春季定植本来就常安排在终霜前后。
            // 保护地跳过霜期判定：棚内温度由覆盖、加温和放风决定，
            // 拿"本地无霜期 187 天"去判大棚番茄能不能种，本身就是错的。
            if (!protectedMode
                    && !AgroZone.isColdHardy(props.tempRequirement())
                    && !"perennial".equals(props.lifespan())) {
                int ff = AgroZone.frostFreeDays(lat);
                boolean warm = AgroZone.isWarmLoving(props.tempRequirement());

                if (props.hasSowMonths()) {
                    // 精确播期本身就包含「此时能否播种」的判断（如番茄 1~2 月是保护地育苗），
                    // 所以这里不再因为"播种当天有霜"就拦，只检查收获日会不会落进霜期。
                    LocalDate harvest = sow.plusDays(Math.max(1, total));
                    // 喜冷凉作物能耐轻霜：大白菜 11 月初收是正常的，
                    // 不能因为"已过初霜日"就提示难以成熟
                    int grace = PlantingWindow.frostGraceDays(props.tempRequirement());
                    boolean tooLate = harvest.isAfter(AgroZone.firstAutumnFrost(harvest.getYear(), lat).plusDays(grace));
                    if (AgroZone.inFrostSeason(harvest, lat) && tooLate) {
                        items.add(item(warm ? "block" : "warn", "overwinter-risk",
                                "收获期落在常年霜期内",
                                standard + " 按这个播期约 " + harvest + " 收获，而本地 "
                                        + harvest.getMonthValue() + " 月已进入常年霜期（无霜期约 " + ff
                                        + " 天），露地难以正常成熟，更谈不上越冬。",
                                warm ? "提前播种或改用温室/大棚；否则请换一个能在霜前收获的作物"
                                        : "选早熟品种、适当提前播种，或准备防霜措施"));
                    }
                } else {
                    if (AgroZone.inFrostSeason(sow, lat)) {
                        items.add(item("block", "sow-in-frost", "播种时正处常年霜期",
                                standard + " 不耐越冬，而 " + sow + " 落在本地常年霜期内（无霜期约 " + ff + " 天），"
                                        + "露地播种难以出苗，出苗也会被冻死。",
                                "等终霜过后再播；若确需此时种，请改用温室/大棚"));
                    } else {
                        LocalDate frost = AgroZone.firstFrostWithin(sow, total, lat);
                        if (frost != null) {
                            items.add(item(warm ? "block" : "warn", "overwinter-risk", "生育期会跨入霜期",
                                    standard + " 需要约 " + total + " 天，而 " + frost + " 前后本地进入常年霜期"
                                            + "（无霜期约 " + ff + " 天），收获前就会遇霜，不能露地越冬。",
                                    warm ? "提前播种、改早熟品种，或改用设施栽培"
                                            : "选早熟品种或提前播种，必要时准备防霜措施"));
                        }
                    }
                }
            }

            // ---- 5. 积温是否够 ----
            // 多年生不比：totalDays 是投产年限（苹果 3650 天），不是一季生育期
            int ff = AgroZone.frostFreeDays(lat);
            if (!protectedMode && total > ff && !AgroZone.isColdHardy(props.tempRequirement())
                    && !"perennial".equals(props.lifespan())) {
                items.add(item("warn", "gdd-short", "生育期长于本地无霜期",
                        standard + " 需要 " + total + " 天，本地无霜期约 " + ff + " 天，积温可能不足以正常成熟。",
                        "改种早熟品种，或采用育苗移栽争取 15~20 天"));
            }
        } else {
            // 没给日期：只给建议窗口，不算通过也不算阻断
            Set<Integer> months = PlantingWindow.monthsFor(props, lat, lon);
            items.add(item("ok", "suggest-window", "建议播种窗口",
                    months.isEmpty() ? "该作物未限定播季" : standard + " 适播期约 " + AgroZone.monthsText(months),
                    months.isEmpty() ? "可直接生成日历" : "点「按节气推荐」可自动填入最近的可播日期"));
        }

        if (protectedMode) {
            String detail = modeOfficial && modePlan != null
                    ? modeLabel + "按专用规程排期，不受露地霜期与露地播季限制"
                        + (modePlan.note() == null || modePlan.note().isBlank() ? "" : "；" + modePlan.note())
                    : "该作物暂无" + modeLabel + "专用规程，日历仍按露地规程排期，棚内温湿度与放风需另行把握";
            items.add(item("ok", "facility-mode",
                    modeLabel + "栽培", detail,
                    modeOfficial ? "可直接生成日历" : "可生成日历，但请以棚内实际温度为准调整"));
        }

        // ---- 6. 茬口冲突（T19）：同地块重叠阻断、连作与跨地块农忙提醒 ----
        //
        // 只有传了 plotId 才校验：没关联地块就没有"这块地"的概念，
        // 硬拿别的记录去比会误报（T19 验收第 4 条）。
        String plotVerdict = "pass";
        String plotEarliest = null;
        if (plotId != null) {
            PlotHistory.ScheduleCheck pc = PlotHistory.checkSchedule(
                    standard, sow == null ? null : sow.toString(), plotId,
                    props.totalDays(), records);
            plotVerdict = pc.verdict();
            plotEarliest = pc.earliestSowDate();
            for (PlotHistory.Item it : pc.items()) {
                items.add(item(it.level(), it.code(), it.title(), it.detail(), it.suggestion()));
            }
        }

        String verdict = "ok";
        for (String it : items) {
            if (it.contains("\"level\":\"block\"")) { verdict = "block"; break; }
        }
        if (!"block".equals(verdict)) {
            for (String it : items) {
                if (it.contains("\"level\":\"warn\"")) { verdict = "warn"; break; }
            }
        }
        if (items.isEmpty()) {
            items.add(item("ok", "pass", "播期合理",
                    standard + " 在 " + region + " 的 " + (sow == null ? "当前" : sow.getMonthValue() + " 月")
                            + " 播种符合常识", "可以生成日历"));
        }

        // 给一个可执行的替代日期：最近一个落在适播期内的日子；
        // 若地块还被上一季占着，取两者中更晚的那个 —— 早于腾地日期等于没建议
        String seasonSuggested = null;
        // 建议日期也要跟着栽培方式走：大棚的"下一個合适日子"不该是露地窗口
        Set<Integer> months = protectedMode && modePlan != null && !modePlan.sowMonths().isEmpty()
                ? new java.util.LinkedHashSet<>(com.cropcalendar.service.crop.CultivationRegion.monthsFor(
                        modePlan.sowMonths(), region))
                : PlantingWindow.monthsFor(props, lat, lon);
        if (sow != null && !months.isEmpty() && !months.contains(sow.getMonthValue())) {
            seasonSuggested = nearestSowDate(sow, months, today).toString();
        }
        String suggested = laterDate(seasonSuggested, plotEarliest);

        List<String> js = new ArrayList<>(items);
        HttpSupport.write(ex, 200, Json.obj(
                "verdict", Json.str(verdict),
                "crop", Json.str(standard),
                "cropId", Json.str(props.cropId()),
                "sowDate", Json.str(sow == null ? null : sow.toString()),
                "region", Json.str(region),
                "suitableSeason", Json.str(props.suitableSeason()),
                "suitableRegion", Json.str(props.suitableRegion()),
                "totalDays", Json.num((double) (props.totalDays() > 0 ? props.totalDays() : 120)),
                "frostFreeDays", Json.num((double) AgroZone.frostFreeDays(lat)),
                "plotId", Json.str(plotId),
                "plotVerdict", Json.str(plotVerdict),
                "cultivation", Json.obj(
                        "mode", Json.str(mode),
                        "label", Json.str(modeLabel),
                        "source", Json.str(!protectedMode ? "open-field"
                                : (modeOfficial ? "official" : "fallback")),
                        "zone", Json.str(region),
                        "regionBasis", Json.str(com.cropcalendar.service.crop.CultivationRegion.basis(region)),
                        "regionNote", Json.str(!protectedMode ? "露地窗口已按农业大区分别计算"
                                : com.cropcalendar.service.crop.CultivationRegion.note(region,
                                        modePlan == null ? List.of() : modePlan.sowMonths()))),
                "suggestedSowDate", Json.str(suggested),
                "items", Json.arr(js)));
    }

    /** 取两个 yyyy-MM-dd 里更晚的一个，空值忽略。 */
    private static String laterDate(String a, String b) {
        if (a == null) return b;
        if (b == null) return a;
        return a.compareTo(b) >= 0 ? a : b;
    }

    /** 解析前端上传的作物记录数组；结构不对就当作没传，不让校验因此 500。 */
    private static List<Map<String, Object>> recordsOf(Object raw) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (!(raw instanceof List<?> list)) return out;
        for (Object o : list) {
            if (!(o instanceof Map<?, ?> m)) continue;
            Map<String, Object> one = new LinkedHashMap<>();
            m.forEach((k, v) -> one.put(String.valueOf(k), v));
            out.add(one);
        }
        return out;
    }

    private static String str(Object o) {
        return o == null ? null : String.valueOf(o);
    }

    private static double num(Object o, double def) {
        if (o instanceof Number n) return n.doubleValue();
        try {
            return o == null ? def : Double.parseDouble(String.valueOf(o));
        } catch (Exception e) {
            return def;
        }
    }

    /**
     * 是否跨气候带。热带/南亚热带作物（主产区写"华南"且不耐寒）种到东北、
     * 西北、青藏高原，属于怎么管都长不好的组合，才值得直接拦下来。
     */
    private static boolean isCrossClimateZone(String suitableRegion, String region) {
        if (suitableRegion == null || region == null) return false;
        boolean southCrop = suitableRegion.contains("华南") && !suitableRegion.contains("华北")
                && !suitableRegion.contains("东北") && !suitableRegion.contains("西北");
        boolean northPlot = "东北".equals(region) || "西北".equals(region) || "青藏高原".equals(region);
        return southCrop && northPlot;
    }

    /** 找一个离原日期最近、且落在适播期内的日期（优先往后找，符合"改期"的直觉）。 */
    private static LocalDate nearestSowDate(LocalDate from, Set<Integer> months, LocalDate today) {
        LocalDate base = from.isBefore(today.minusDays(1)) ? today : from;
        for (int i = 0; i < 400; i++) {
            LocalDate d = base.plusDays(i);
            if (months.contains(d.getMonthValue())) return d;
        }
        return base;
    }

    private static String item(String level, String code, String title, String detail, String suggestion) {
        return Json.obj(
                "level", Json.str(level),
                "code", Json.str(code),
                "title", Json.str(title),
                "detail", Json.str(detail),
                "suggestion", Json.str(suggestion));
    }

    private static String joinNames(List<String> jsonItems) {
        StringBuilder sb = new StringBuilder();
        for (String s : jsonItems) {
            int i = s.indexOf("\"name\":\"");
            if (i < 0) continue;
            int start = i + 8;
            int end = s.indexOf('"', start);
            if (end < 0) continue;
            if (sb.length() > 0) sb.append("、");
            sb.append(s, start, end);
        }
        return sb.toString();
    }
}
