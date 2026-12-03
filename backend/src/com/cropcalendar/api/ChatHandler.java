package com.cropcalendar.api;

import com.cropcalendar.util.Json;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.util.Map;

/**
 * 农事问答入口。
 * 优先调华为云 MaaS 盘古（LlmService.answerQuestion，系统提示词约束边界）；
 * 模型未配置/被禁用/失败时降级到内置规则库，保证零外部依赖也能用。
 * 响应 mode 字段如实标注 llm/rules，前端 /api/chat 协议保持不变。
 */
public class ChatHandler implements HttpHandler {
    @Override
    public void handle(HttpExchange ex) throws IOException {
        HttpSupport.cors(ex);
        if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
            ex.sendResponseHeaders(204, -1);
            ex.close();
            return;
        }
        if (!"POST".equalsIgnoreCase(ex.getRequestMethod())) {
            HttpSupport.methodNotAllowed(ex, "只支持 POST");
            return;
        }
        Map<String, Object> body = HttpSupport.jsonBody(ex);
        String question = HttpSupport.field(body, "question").trim();
        if (question.isEmpty()) {
            HttpSupport.write(ex, 400, HttpSupport.error(400, "请输入问题"));
            return;
        }
        // K15：按 Unicode code point 计数，emoji/组合字符不再算两个
        if (question.codePointCount(0, question.length()) > 500) {
            HttpSupport.write(ex, 400, HttpSupport.error(400, "问题过长，请控制在 500 字以内"));
            return;
        }
        // 优先用盘古生成更自然的回答；未配置/被禁用/调用失败时降级到内置规则库。
        // mode 如实标注来源（llm/rules），不把规则回答冒充成大模型。
        String answer = com.cropcalendar.compute.LlmService.answerQuestion(question);
        String mode;
        if (answer != null && !answer.isBlank()) {
            mode = "llm";
        } else {
            answer = answer(question);
            mode = "rules";
        }
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.obj(
                "answer", Json.str(answer),
                "mode", Json.str(mode))));
    }

    private static String answer(String q) {
        if (contains(q, "病害", "虫害", "叶子", "叶片", "发霉", "药", "虫")) {
            return "可在「病害检查」填写品种和受害部位、颜色、霉层或虫体，也可上传图片作颜色辅助。系统只给到处置类别和安全间隔期，不提供具体药名、剂量或复配方案；未覆盖的病害会明确提示，不会强行下病名。";
        }
        if (contains(q, "推荐", "种什么", "适合种", "作物选择")) {
            return "进入「种植推荐」，选择计划月份并确认地点，或使用当前位置、地图标点、关联地块。推荐结果会显示节气、气候和地块依据；地点未确认时不会按默认城市计算。";
        }
        if (contains(q, "地块", "框地", "一块地", "怎么框", "框一块", "面积", "海拔", "3d", "3D", "坡度")) {
            return "进入「我的地块」，用地图框地或 3D 框选描出边界。面积和形状由边界自动计算；3D 海拔取地块顶点与内部网格的 DEM 采样，视觉放大不改变真实海拔数值。";
        }
        if (contains(q, "鱼", "虾", "蟹", "养殖", "塘口", "水温", "盐度")) {
            return "进入「渔业养殖」，选择品种、放养日期和塘口位置；水型与盐度在「养殖参数」中填写。淡水塘与海水品种等硬约束会先判定，水温适宜度由气温近似，不代表实测水温。";
        }
        if (contains(q, "天气", "下雨", "浇水", "喷药", "施肥")) {
            return "首页天气行会结合地点显示今日农事建议，生成日历后可看逐日依据。浇水、施肥和喷药应结合作物阶段、土壤墒情与短临天气判断；大风、降雨或霜冻风险下不要只按固定日期操作。";
        }
        if (contains(q, "播种", "播期", "日历", "收获", "农事")) {
            return "在首页输入品种、地块种类和地点，或选择关联地块，再生成农事日历。手动播期在「高级选项」中设置；普通提醒不阻断生成，强风险会说明原因。确认播种后会自动建立作物档案。";
        }
        if (contains(q, "登录", "注册", "游客", "密码", "账号")) {
            return "登录页可登录、注册或选择「随便逛逛」。游客数据保存在本机；注册和改密要求至少 8 位且包含字母和数字，并拦截连续、重复等弱密码。";
        }
        return "我可以协助使用农事日历、种植推荐、病害检查、渔业养殖和我的地块，也会说明天气与安全边界。请直接说出你想做的事，例如「怎么框一块地」或「叶片有褐斑怎么办」。";
    }

    private static boolean contains(String q, String... words) {
        for (String word : words) if (q.contains(word)) return true;
        return false;
    }
}
