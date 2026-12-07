package com.cropcalendar.service.crop;

import com.cropcalendar.compute.ComputeStub;
import com.cropcalendar.service.crop.SuitabilityProfiles;

/**
 * T02 作物名称注册表单测：别名/拼音/规程 id 归一，模糊匹配闸门。
 *
 * 这是农事日历入口的关键链路 —— 之前"农事日历卡死"就是作物名归一没接上。
 * 数据依赖 data/crop-base/alias.json（400 条）与 backend/crop-protocols.json（400 个规程）。
 */
public class CropRegistryTest {

    private static int passed = 0;
    private static int failed = 0;

    public static void main(String[] args) {
        // ---- 1. 标准名归一：任意写法 → 标准显示名 ----
        eq("水稻", CropRegistry.standardName("水稻"), "标准名原样返回");
        eq("水稻", CropRegistry.standardName(" 水稻 "), "去首尾空白");
        eq("番茄", CropRegistry.standardName("西红柿"), "别名归一到番茄");
        eq("马铃薯", CropRegistry.standardName("土豆"), "别名归一到马铃薯");
        eq("水稻", CropRegistry.standardName("shuidao"), "拼音归一到水稻");
        eq("番茄", CropRegistry.standardName("fanqie"), "拼音归一到番茄");
        eq("水稻", CropRegistry.standardName("rice"), "规程 id 反查成标准名");
        eq("大蒜", CropRegistry.standardName("dry_garlic"), "规程 id 反查成标准名");
        eq("大蒜", CropRegistry.standardName("山东金乡大蒜"), "产区名别名归一到作物");
        eq("杨梅", CropRegistry.standardName("浙江仙居杨梅"), "产区名别名归一到作物");
        eq("大蒜", CropRegistry.standardName("shandongjinxiangdasuan"), "产区名拼音归一到作物");
        eq("大蒜", ComputeStub.identifyCrop(new byte[0]).get(0).name(),
                "图片识别兜底候选不得残留旧产地示例名");
        check(ComputeStub.protocolMeta("dry_garlic").nameAliases().contains("山东金乡大蒜"),
                "规程元数据应保留旧产地示例名供后台检索");

        // ---- 2. 规程映射 ----
        eq("rice", CropRegistry.protocolIdOf("水稻"), "水稻应有规程");
        eq("dry_garlic", CropRegistry.protocolIdOf("大蒜"), "大蒜应有规程");
        eq("tomato", CropRegistry.protocolIdOf("番茄"), "番茄应有本地规程（V5.1 补入）");
        check(CropRegistry.protocolIdOf("测试作物ZZZ") == null, "未注册作物应返回 null");

        // ---- 3. 一步到位：有规程优先规程 id，否则回标准名 ----
        eq("rice", CropRegistry.timelineCropId("水稻"), "有规程优先规程 id");
        eq("rice", CropRegistry.timelineCropId("rice"), "已是规程 id 直接透传");
        eq("tomato", CropRegistry.timelineCropId("西红柿"), "有规程时回规程 id");
        eq("测试作物ZZZ", CropRegistry.timelineCropId("测试作物ZZZ"), "无规程回标准名");

        // ---- 4. 联想搜索：别名命中应排第一 ----
        eq("番茄", CropRegistry.search("西红柿", 5).get(0).entry().displayName(), "别名命中排第一");
        eq("马铃薯", CropRegistry.search("土豆", 5).get(0).entry().displayName(), "别名命中排第一");
        check(!CropRegistry.search("土豆", 20).isEmpty(), "别名搜索应有候选");

        // ---- 5. 模糊匹配闸门：首字不同不许模糊匹配 ----
        // 「土豆」和「大豆」编辑距离只有 1，但首字「土」vs「大」不同，绝不能带出
        boolean noBean = CropRegistry.search("土豆", 50).stream()
                .noneMatch(m -> m.entry().displayName().equals("大豆"));
        check(noBean, "首字不同的作物不应被模糊匹配带出");

        // 「西红柿」和「红枣」编辑距离也不远，但首字「西」vs「红」不同
        boolean noJujube = CropRegistry.search("西红柿", 50).stream()
                .noneMatch(m -> m.entry().displayName().equals("红枣"));
        check(noJujube, "首字不同的作物不应被模糊匹配带出");

        // 适宜性档案精确优先，不许子串借档
        eq("黄豆芽", SuitabilityProfiles.find("黄豆芽").crop(), "黄豆芽应使用自己的档案");
        eq("葡萄柚", SuitabilityProfiles.find("葡萄柚").crop(), "葡萄柚不应借柑橘/葡萄档案");
        eq("马铃薯", CropRegistry.standardName("山药蛋"), "山药蛋应归一到马铃薯");
        eq("马铃薯", SuitabilityProfiles.find("山药蛋").crop(), "山药蛋不应命中山药档案");
        eq("草莓", SuitabilityProfiles.find("士多啤梨").crop(), "士多啤梨不应命中梨档案");

        System.out.println("CropRegistryTest: " + passed + " passed, " + failed + " failed");
        if (failed > 0) System.exit(1);
    }

    private static void check(boolean cond, String msg) {
        if (cond) {
            passed++;
        } else {
            failed++;
            System.out.println("  FAIL " + msg);
        }
    }

    private static void eq(String expected, String actual, String msg) {
        check(expected == null ? actual == null : expected.equals(actual),
                msg + "，期望「" + expected + "」实际「" + actual + "」");
    }
}
