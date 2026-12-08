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
        // 规则兜底也要像会干活的人：先给步骤，再补一句边界，不要通篇“不/不能/不建议”。
        if (contains(q, "病害", "虫害", "叶子", "叶片", "发霉", "药", "虫")) {
            return "去「病害检查」选作物，把症状、颜色、霉层或虫体写清楚，有照片也可以传。系统会给处置类别和安全间隔期；具体药名和用量按标签来，拿不准就问当地农技站。";
        }
        if (contains(q, "推荐", "种什么", "适合种", "作物选择")) {
            return "打开「种植推荐」，选计划月份，再确认地点或关联地块，就能看到节气、气候和地块依据。地点越准，推荐越贴近你那块地。";
        }
        if (contains(q, "地块", "框地", "一块地", "怎么框", "框一块", "面积", "海拔", "3d", "3D", "坡度")) {
            return "在「我的地块」点「地图框地」或「3D 框选」，沿边界描一圈就行。面积、海拔和坡度会自动算出来；3D 只是看得更直观，不会改真实数据。";
        }
        if (contains(q, "鱼", "虾", "蟹", "养殖", "塘口", "水温", "盐度")) {
            return "进「渔业养殖」，选品种、放养日期和塘口。水型、盐度和水深在「养殖参数」里填，系统会先挡淡水塘养海水鱼这类硬冲突；水温用气温近似，准数还得实测。";
        }
        if (contains(q, "天气", "下雨", "浇水", "喷药", "施肥")) {
            return "先看首页天气行，再生成日历看逐日依据。浇水、施肥、喷药挑作物阶段和墒情合适的日子；碰上雨、大风或霜冻，就把活往后挪一挪，别只盯固定日期。";
        }
        if (contains(q, "播种", "播期", "日历", "收获", "农事")) {
            return "首页填品种、地块种类和地点，点生成就有逐日农事日历。想自己定播期就开「高级选项」；确认播种后会建档，后面能接着记回填和产量。";
        }
        if (contains(q, "登录", "注册", "游客", "密码", "账号")) {
            return "登录页可以登录、注册，也能点「随便逛逛」先体验。游客数据存在本机；注册或改密用 8 位以上、含字母和数字的密码就行。";
        }
        return "我可以帮你排农事日历、看种什么、查病害处置类别、评估塘口和框地块。直接说你想做的事，比如「怎么框一块地」或「叶片有褐斑怎么办」。";
    }

    private static boolean contains(String q, String... words) {
        for (String word : words) if (q.contains(word)) return true;
        return false;
    }
}
