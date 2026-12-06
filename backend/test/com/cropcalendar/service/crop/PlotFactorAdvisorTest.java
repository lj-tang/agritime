package com.cropcalendar.service.crop;

import java.time.LocalDate;
import java.util.List;

/** 地块因子必须能被规程消费：采集到的 pH/墒情/土壤数据要变成可追溯的补充农事。 */
public class PlotFactorAdvisorTest {
    private static int passed = 0;
    private static int failed = 0;

    public static void main(String[] args) {
        // 作物档案：番茄 pH 5.8—7.0
        List<PlotFactorAdvisor.Factor> acid = PlotFactorAdvisor.advise(in(5.2, 22.0, null));
        ok(has(acid, "soil-ph-acid"), "实测 pH 5.2 低于番茄适宜下限，应触发酸性土调理");
        ok(factor(acid, "soil-ph-acid").detail().contains("5.8—7.0"), "提醒里应给出档案的适宜 pH 区间");
        ok(factor(acid, "soil-ph-acid").basis().contains("实测"), "必须注明依据是实测 pH");

        List<PlotFactorAdvisor.Factor> alkali = PlotFactorAdvisor.advise(in(8.1, null, null));
        ok(has(alkali, "soil-ph-alkali"), "pH 8.1 应触发偏碱土调理");

        List<PlotFactorAdvisor.Factor> wet = PlotFactorAdvisor.advise(in(null, 42.0, null));
        ok(has(wet, "soil-wet"), "表层含水率 42% 应触发偏湿提醒");
        ok(factor(wet, "soil-wet").detail().contains("通风排湿"), "大棚偏湿提醒应含通风排湿");

        List<PlotFactorAdvisor.Factor> dry = PlotFactorAdvisor.advise(in(null, 8.0, null));
        ok(has(dry, "soil-dry"), "表层含水率 8% 应触发偏干提醒");
        ok(factor(dry, "soil-dry").detail().contains("滴灌"), "偏干提醒应含膜下滴灌");

        List<PlotFactorAdvisor.Factor> texture = PlotFactorAdvisor.advise(in(null, null, "重黏土"));
        ok(has(texture, "soil-texture"), "重黏土不在番茄偏好质地内，应触发质地适配");

        // 没采集的因子不能瞎提醒
        List<PlotFactorAdvisor.Factor> none = PlotFactorAdvisor.advise(in(null, null, null));
        ok(none.stream().noneMatch(f -> f.key().startsWith("soil-ph")), "未测 pH 不应编造酸碱判断");
        ok(none.stream().noneMatch(f -> f.key().startsWith("soil-")),
                "未采集土壤因子时不应出现土壤类提醒");

        List<PlotFactorAdvisor.ExtraNode> nodes = PlotFactorAdvisor.toNodes(acid,
                LocalDate.of(2027, 3, 10));
        ok(nodes.size() == acid.size(), "每条提醒都应排成一个补充节点");
        ok(nodes.stream().allMatch(n -> n.desc().contains("〔依据：")), "补充节点必须带依据");
        ok(nodes.stream().allMatch(n -> n.date().equals("2027-03-10")),
                "第 0 天的补充节点应落在播种日");

        ok(CultivationRegion.subZoneOf(46.6, 131.2, "东北").contains("三江"),
                "双鸭山应落三江亚区");
        ok(CultivationRegion.subZoneOf(45.8, 126.5, "东北").contains("松嫩"),
                "哈尔滨应落松嫩亚区");
        ok(CultivationRegion.subZoneOf(39.9, 116.4, "华北").contains("京津冀"),
                "北京应落京津冀亚区");
        ok(CultivationRegion.subZoneOf(30.6, 114.3, "长江流域").contains("江汉"),
                "武汉应落江汉亚区");
        ok(CultivationRegion.subZoneOf(23.1, 113.3, "华南").contains("珠三角"),
                "广州应落珠三角亚区");

        System.out.println("PlotFactorAdvisorTest: " + passed + " PASS / " + failed + " FAIL");
        if (failed > 0) System.exit(1);
    }

    private static PlotFactorAdvisor.Input in(Double ph, Double moisture, String soil) {
        return new PlotFactorAdvisor.Input("番茄", "华北", "京津冀", true,
                ph, moisture, soil, LocalDate.of(2027, 3, 10), 39.9, 116.4);
    }

    private static boolean has(List<PlotFactorAdvisor.Factor> fs, String key) {
        return fs.stream().anyMatch(f -> f.key().equals(key));
    }

    private static PlotFactorAdvisor.Factor factor(List<PlotFactorAdvisor.Factor> fs, String key) {
        return fs.stream().filter(f -> f.key().equals(key)).findFirst().orElse(null);
    }

    private static void ok(boolean cond, String msg) {
        if (cond) passed++;
        else { failed++; System.err.println("FAIL: " + msg); }
    }
}
