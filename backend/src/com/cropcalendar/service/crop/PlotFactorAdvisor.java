package com.cropcalendar.service.crop;

import com.cropcalendar.compute.ComputeStub;
import com.cropcalendar.service.weather.ClimateNormals;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/**
 * 让地块采集到的土壤/墒情/降水因子真正参与规程，而不是只用于选作物。
 *
 * 这些调整是**补充农事**，不改写作物自身的权威规程节点：
 *   · 权威节点回答"这个作物正常怎么种"；
 *   · 地块因子回答"你这地块偏离常态时，还要多做什么"。
 * 每条都带来源与依据类型（实测 / 常年气候 / 作物档案），前端必须如实展示。
 */
public final class PlotFactorAdvisor {

    private PlotFactorAdvisor() {
    }

    public record Input(String cropName, String zone, String subZone, boolean protectedMode,
                        Double ph, Double soilMoisturePct, String soilType,
                        LocalDate sowDate, double lat, double lon) {
    }

    /** 一条地块因子提醒，同时会排进日历的补充节点。 */
    public record Factor(String key, String title, String detail, String source,
                         String basis, int dayOffset, int opOrdinal) {
    }

    private static final String FAC =
            "农业农村部种植业管理司、全国农业技术推广服务中心《设施蔬菜冬季生产技术指导意见》(2023-10-27)";
    private static final String CLIMATE = "Open-Meteo 近三年同日聚合（ClimateNormals 时段气候概览）";

    public static List<Factor> advise(Input in) {
        List<Factor> out = new ArrayList<>();
        if (in == null || in.cropName() == null) return out;
        SuitabilityProfiles.Profile p = SuitabilityProfiles.find(in.cropName());
        String profileSrc = SuitabilityProfiles.source();

        // ---- 1. 实测 pH 与作物适宜区间 ----
        if (in.ph() != null && p != null && p.phMin() > 0 && p.phMax() > p.phMin()) {
            double ph = in.ph();
            if (ph < p.phMin()) {
                out.add(new Factor("soil-ph-acid", "酸性土调理",
                        String.format("%s适宜 pH %.1f—%.1f，地块实测 %.1f，偏酸：定植前结合腐熟有机肥施石灰调理并复测，"
                                        + "避免一次性大量施用造成烧根；设施内调理后要重新检测再定植。",
                                in.cropName(), p.phMin(), p.phMax(), ph),
                        profileSrc, "实测 pH × 作物适宜性档案", 0, 0));
            } else if (ph > p.phMax()) {
                out.add(new Factor("soil-ph-alkali", "偏碱土调理",
                        String.format("%s适宜 pH %.1f—%.1f，地块实测 %.1f，偏碱：定植前增施腐熟有机肥、"
                                        + "必要时用淡水淋洗并结合土壤检测确定改良方案，不要盲目施石灰。",
                                in.cropName(), p.phMin(), p.phMax(), ph),
                        profileSrc, "实测 pH × 作物适宜性档案", 0, 0));
            }
        }

        // ---- 2. 土壤质地与作物偏好 ----
        String soil = in.soilType();
        if (soil != null && !soil.isBlank() && p != null && !p.textures().isEmpty()) {
            boolean hit = false;
            for (String t : p.textures()) {
                if (!t.isBlank() && soil.contains(t)) {
                    hit = true;
                    break;
                }
            }
            if (!hit) {
                out.add(new Factor("soil-texture", "土壤质地适配",
                        String.format("%s偏好 %s，地块推断为%s：起高畦、增施腐熟有机肥改善团粒结构；"
                                        + "黏重地块必须开排水沟，沙质地块改膜下滴灌小水勤浇。",
                                in.cropName(), String.join("、", p.textures()), soil),
                        profileSrc + "；" + FAC, "地块土壤类型 × 作物质地偏好", 0, 3));
            }
        }

        // ---- 3. 常年降水：多雨排湿 / 少雨保墒 ----
        ClimateNormals.Outlook climate = in.sowDate() == null
                ? ClimateNormals.Outlook.unavailable()
                : ClimateNormals.window(in.lat(), in.lon(), in.sowDate(), 7);
        boolean wet = climate.available() && climate.rainDayRatio() > 0.4;
        boolean dry = climate.available() && climate.rainDayRatio() < 0.15;
        if (wet) {
            String extra = p != null ? "该作物耐渍约 " + p.floodDays() + " 天，" : "";
            out.add(new Factor("rain-drain", "多雨时段排湿防渍",
                    String.format("播期前后常年约 %d%% 日子有雨（近 %d 年），%s采用高畦覆膜与膜下灌溉，"
                                    + "垄沟铺碎秸秆吸湿；雨前不浇水，雨后及时疏通排水沟。",
                            Math.round(climate.rainDayRatio() * 100), climate.years(), extra),
                    CLIMATE + "；" + FAC, "常年气候 × 设施水分管理", 1, 3));
        } else if (dry && p != null && !p.droughtTolerant()) {
            out.add(new Factor("rain-drought", "少雨时段保墒",
                    String.format("播期前后常年仅约 %d%% 日子有雨（近 %d 年），%s并非耐旱作物："
                                    + "晴天上午浇小水，水温 10℃以上，采用膜下滴灌；午后不浇、阴天不浇、不浇大水。",
                            Math.round(climate.rainDayRatio() * 100), climate.years(), in.cropName()),
                    CLIMATE + "；" + FAC, "常年气候 × 设施水分管理", 2, 3));
        }

        // ---- 4. 传感器实测墒情 ----
        if (in.soilMoisturePct() != null) {
            double m = in.soilMoisturePct();
            if (m > 35) {
                out.add(new Factor("soil-wet", "表层墒情偏湿",
                        String.format("表层含水率 %.0f%%，暂缓浇水：先起高畦、疏通排水沟；"
                                        + (in.protectedMode()
                                        ? "扣棚后早晨卷膜短时通风排湿不超过 20 分钟，连阴天中午通风 10—20 分钟。"
                                        : "雨后中耕松土散墒，避免沤根。"), m),
                        FAC, "传感器实测墒情 × 设施温湿度规程", 0, 3));
            } else if (m < 15) {
                out.add(new Factor("soil-dry", "表层墒情偏干",
                        String.format("表层含水率 %.0f%%，播种/定植前先浇透底水，之后小水勤浇、"
                                        + "膜下滴灌保墒，忌大水漫灌造成土壤板结。", m),
                        FAC, "传感器实测墒情 × 设施水分管理", 0, 3));
            }
        }
        return out;
    }

    /** 补充节点，交给接口层并入日历。 */
    public record ExtraNode(int dayOffset, String date, String opType, String title, String desc) {
    }

    /** 把提醒排成日历补充节点（不改动原规程节点）。 */
    public static List<ExtraNode> toNodes(List<Factor> factors, LocalDate sowDate) {
        List<ExtraNode> out = new ArrayList<>();
        for (Factor f : factors) {
            out.add(new ExtraNode(f.dayOffset(), sowDate.plusDays(f.dayOffset()).toString(),
                    switch (f.opOrdinal()) {
                        case 0 -> "sowing";
                        case 3 -> "other";
                        default -> "other";
                    },
                    "地块因子 · " + f.title(),
                    f.detail() + "〔依据：" + f.source() + "；" + f.basis() + "〕"));
        }
        return out;
    }
}
