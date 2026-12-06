package com.cropcalendar.api;

import com.cropcalendar.config.AppConfig;

import com.cropcalendar.util.AppTime;
import com.cropcalendar.service.crop.CropProperties;
import com.cropcalendar.service.crop.CropRegistry;
import com.cropcalendar.compute.ComputeStub;
import com.cropcalendar.service.crop.Cultivation;
import com.cropcalendar.service.crop.GddAdvisor;
import com.cropcalendar.service.crop.PlantingWindow;
import com.cropcalendar.service.crop.SowAdvisor;
import com.cropcalendar.util.Json;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * GET /api/sow-window?crop=番茄&lat=35.07&lon=116.31 —— 只看作物和地点，回答"什么时候种"。
 *
 * V5.3 起主答案是**适宜播期窗口**（PlantingWindow）：起止日期、推荐日、最晚日、预计收获，
 * 且窗口与 /api/sow-check 的校验共用同一份月份规则，不会再出现"推荐日通不过自己校验"。
 *
 * 节气与积温退居佐证：
 *   · solar —— 祖辈的经验窗口，用于解释"为什么是这个时段"；
 *   · gdd   —— 今年热量够不够，已并入推荐日的修正。
 * 积温取不到时不影响窗口给答案，只是少一层修正，gddAvailable=false 如实说明。
 */
public class SowWindowHandler implements HttpHandler {

    @Override
    public void handle(HttpExchange ex) throws IOException {
        HttpSupport.cors(ex);
        if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
            ex.sendResponseHeaders(204, -1);
            ex.close();
            return;
        }
        if (!"GET".equalsIgnoreCase(ex.getRequestMethod())) {
            HttpSupport.methodNotAllowed(ex, "只支持 GET");
            return;
        }

        Map<String, String> q = HttpSupport.query(ex.getRequestURI().getRawQuery());
        String crop = HttpSupport.trimToNull(q.get("crop"));
        if (crop == null) {
            HttpSupport.write(ex, 400, Json.obj(
                    "code", Json.str("40001"),
                    "message", Json.str("缺少必填参数 crop")));
            return;
        }

        double lat = HttpSupport.parseDouble(q.get("lat"), AppConfig.defaultLat());
        double lon = HttpSupport.parseDouble(q.get("lon"), AppConfig.defaultLon());
        if (!Double.isFinite(lat) || lat < -90 || lat > 90) lat = AppConfig.defaultLat();
        if (!Double.isFinite(lon) || lon < -180 || lon > 180) lon = AppConfig.defaultLon();

        LocalDate today = AppTime.today();
        String standard = CropRegistry.standardName(crop);
        CropProperties.Props props = CropProperties.of(standard);

        // 栽培方式因子：大棚/温室的茬口与露地不是一套，必须分开推荐。
        // 不做这件事时，大棚番茄在北方冬天会被露地霜期判成"种不熟"，连日历都出不来。
        String mode = com.cropcalendar.service.crop.Cultivation.normalize(
                HttpSupport.trimToNull(q.get("plotType")));
        String protocolId = CropRegistry.protocolIdOf(standard);
        ComputeStub.ModePlan plan = ComputeStub.modePlan(
                protocolId != null ? protocolId : standard, mode);
        boolean protectedMode = com.cropcalendar.service.crop.Cultivation.isProtected(mode);
        String zone = com.cropcalendar.service.crop.CultivationRegion.zoneOf(lat, lon);
        List<Integer> effectiveMonths = plan == null ? List.of()
                : com.cropcalendar.service.crop.CultivationRegion.monthsFor(plan.sowMonths(), zone);
        com.cropcalendar.service.crop.Cultivation.Window cw = protectedMode && plan != null
                ? com.cropcalendar.service.crop.Cultivation.windowFor(effectiveMonths, today, plan.source())
                : null;

        PlantingWindow.Window win = PlantingWindow.of(props, lat, lon, today);
        SowAdvisor.Suggestion solar = SowAdvisor.suggest(crop, today);
        GddAdvisor.Suggestion gdd = GddAdvisor.earliest(lat, lon, today, props);

        // 窗口拿不到（作物没属性）才退回节气/积温；三者都没有才报不可用
        if (win == null && solar == null && (gdd == null || !gdd.available())) {
            HttpSupport.write(ex, 503, Json.obj(
                    "code", Json.str("50301"),
                    "message", Json.str("播期推算暂不可用，请手动选择播种日期")));
            return;
        }

        String solarJson = solar == null ? "null" : Json.obj(
                "sowDate", Json.str(solar.sowDate()),
                "solarTerm", Json.str(solar.termName()),
                "daysFromToday", String.valueOf(solar.daysFromToday()),
                "source", Json.str(solar.source()),
                "basis", Json.str(solar.basis()));

        String gddJson = (gdd != null && gdd.available()) ? Json.obj(
                "sowDate", Json.str(gdd.sowDate()),
                "daysFromStart", String.valueOf(gdd.daysFromStart()),
                "thresholdC", Json.num(gdd.thresholdC()),
                "targetGdd", gdd.targetGdd() > 0 ? Json.num(gdd.targetGdd()) : "null",
                "maturityDate", gdd.maturityDate() == null ? "null" : Json.str(gdd.maturityDate()),
                "basis", Json.str(gdd.basis())) : "null";

        // 保护地有专用茬口时以它为准：窗口、推荐日、最晚日都不套露地霜期。
        String windowJson;
        String harvestJson;
        if (cw != null) {
            String label = plan.label() == null || plan.label().isBlank()
                    ? Cultivation.label(mode) : plan.label();
            int totalDays = props != null && props.totalDays() > 0 ? props.totalDays() : 120;
            windowJson = Json.obj(
                    "start", Json.str(cw.startDate()),
                    "end", Json.str(cw.endDate()),
                    "months", monthsArray(cw.months()),
                    "monthsText", Json.str(cw.monthsText()),
                    "action", Json.str(protectedMode
                            ? ("温室".equals(label) ? "定植" : "定植/播种") : "播种"),
                    "groupLabel", Json.str(label + "茬口"),
                    "precision", Json.str("researched"),
                    // region 是真实农业大区；棚型标签放在 groupLabel，不再混为一谈
                    "region", Json.str(zone),
                    "regionBasis", Json.str(com.cropcalendar.service.crop.CultivationRegion.basis(zone)),
                    "regionNote", Json.str(com.cropcalendar.service.crop.CultivationRegion.note(zone, plan.sowMonths())),
                    "suitable", "true",
                    "fallbackDate", "null",
                    "basis", Json.str(plan.source()));
            harvestJson = Json.obj(
                    "date", Json.str(java.time.LocalDate.parse(cw.recommendedDate()).plusDays(totalDays).toString()),
                    "totalDays", String.valueOf(totalDays),
                    // 棚内温度由覆盖与加温决定，不存在"霜前必须收完"的约束
                    "canMatureBeforeFrost", "true",
                    "perennial", "false");
        } else {
            windowJson = win == null ? "null" : Json.obj(
                    "start", Json.str(win.startDate()),
                    "end", Json.str(win.endDate()),
                    "months", monthsArray(win.months()),
                    "monthsText", Json.str(win.monthsText()),
                    "action", Json.str(win.action()),
                    "groupLabel", Json.str(win.groupLabel()),
                    "precision", Json.str(win.precision()),
                    "region", Json.str(win.region()),
                    // 本地露地能不能种成。false 时 sowDate/latest/harvest 均为 null，
                    // 只给 fallbackDate 供"仍要看参考日历"使用。
                    "suitable", Json.bool(win.suitable()),
                    "fallbackDate", Json.str(win.fallbackDate()),
                    "basis", Json.str(win.basis()));
            harvestJson = win == null ? "null" : Json.obj(
                    "date", win.harvestDate() == null ? "null" : Json.str(win.harvestDate()),
                    "totalDays", String.valueOf(win.totalDays()),
                    "canMatureBeforeFrost", Json.bool(win.canMatureBeforeFrost()),
                    "perennial", Json.bool(win.perennial()));
        }

        // 主答案：窗口推荐日。没有窗口时才退回节气/积温，并如实标注来源
        String primaryDate = cw != null ? cw.recommendedDate()
                : (win != null ? win.recommendedDate() : (solar != null ? solar.sowDate() : gdd.sowDate()));
        String primarySource = cw != null ? "protected-window"
                : (win != null ? "planting-window" : (solar != null ? solar.source() : "gdd"));
        String primaryBasis = cw != null ? plan.source()
                : (win != null ? win.basis() : (solar != null ? solar.basis() : gdd.basis()));
        String latestDate = cw != null ? cw.latestDate() : (win != null ? win.latestDate() : null);
        String latestBasis = cw != null ? plan.source() : (win != null ? win.latestBasis() : null);

        String cultivationJson = Json.obj(
                "mode", Json.str(mode),
                "label", Json.str(plan != null && plan.label() != null && !plan.label().isBlank()
                        ? plan.label() : Cultivation.label(mode)),
                "source", Json.str(!protectedMode ? "open-field" : (cw != null ? "official" : "fallback")),
                "zone", Json.str(zone),
                "regionBasis", Json.str(com.cropcalendar.service.crop.CultivationRegion.basis(zone)),
                "regionNote", Json.str(protectedMode
                        ? com.cropcalendar.service.crop.CultivationRegion.note(zone, plan == null ? List.of() : plan.sowMonths())
                        : "露地窗口已按农业大区分别计算"),
                "note", Json.str(cw != null
                        ? (plan.note() == null || plan.note().isBlank()
                            ? "按" + Cultivation.label(mode) + "专用茬口推荐播期，棚内温度与湿度按棚型把握"
                            : plan.note())
                        : (protectedMode
                            ? "该作物暂无" + Cultivation.label(mode) + "专用茬口，播期仍按露地窗口推算，仅供参考"
                            : null)));

        String data = Json.obj(
                "crop", Json.str(crop),
                "standardName", Json.str(standard),
                "cultivation", cultivationJson,
                // 兼容旧字段：前端历史上只认 sowDate/basis/source
                "sowDate", Json.str(primaryDate),
                "source", Json.str(primarySource),
                "basis", Json.str(primaryBasis),
                "daysFromToday", cw != null ? String.valueOf(cw.daysFromToday())
                        : (win != null ? String.valueOf(win.daysFromToday())
                        : (solar == null ? "null" : String.valueOf(solar.daysFromToday()))),
                "suitable", Json.bool(cw != null || win == null || win.suitable()),
                "fallbackDate", cw != null ? "null" : (win == null ? "null" : Json.str(win.fallbackDate())),
                "window", windowJson,
                "harvest", harvestJson,
                "latest", latestDate == null ? "null" : Json.obj(
                        "date", Json.str(latestDate),
                        "basis", Json.str(latestBasis)),
                "solar", solarJson,
                "gdd", gddJson,
                "gddAvailable", Json.bool(gdd != null && gdd.available()),
                "note", Json.str(cw != null ? plan.note()
                        : (win != null ? win.note()
                        : (gdd != null && gdd.available() ? null : gdd == null ? null : gdd.note()))));

        HttpSupport.write(ex, 200, Json.obj(
                "code", Json.str("0"),
                "message", Json.str("ok"),
                "data", data));
    }

    private static String monthsArray(List<Integer> months) {
        if (months == null || months.isEmpty()) return "[]";
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < months.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append(months.get(i));
        }
        return sb.append(']').toString();
    }
}
