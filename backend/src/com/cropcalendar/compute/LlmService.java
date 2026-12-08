package com.cropcalendar.compute;

import com.cropcalendar.config.AppConfig;
import com.cropcalendar.util.JsonParser;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;

/**
 * 大模型服务 —— 华为云 MaaS 盘古大模型。
 *
 * 当 crop-protocols.json 中没有某作物的规程时，调大模型动态生成。
 * 零依赖：用 JDK 自带 HttpURLConnection，解析复用 util/JsonParser。
 *
 * 失败不抛异常，返回空列表（铁律 4：compute/ 不抛异常）。
 */
public final class LlmService {

    /** 问答熔断：连续超时就暂时不再打大模型，直接回规则答案，避免每个用户都等 5 秒。 */
    private static final int CHAT_FAIL_THRESHOLD = 2;
    private static final long CHAT_COOLDOWN_MS = 10 * 60 * 1000L;
    private static int chatFailures = 0;
    private static long chatSkipUntil = 0L;

    private static synchronized boolean chatLlmAvailable() {
        return System.currentTimeMillis() >= chatSkipUntil;
    }

    private static synchronized void chatLlmFailed() {
        chatFailures++;
        if (chatFailures >= CHAT_FAIL_THRESHOLD) {
            chatSkipUntil = System.currentTimeMillis() + CHAT_COOLDOWN_MS;
            chatFailures = 0;
            System.err.println("[llm] 问答连续超时，熔断 10 分钟，期间直接走规则答案");
        }
    }

    private static synchronized void chatLlmOk() {
        chatFailures = 0;
        chatSkipUntil = 0L;
    }

    private static final String PROMPT_TEMPLATE = """
            你是农事专家。为"%s"生成农事规程，只返回纯JSON数组，不要任何解释、markdown 或代码块：
            [{"opType":"sowing","dayOffset":0,"title":"播种"}]
            opType 只能是 sowing/irrigation/fertilize/pesticide/harvest；dayOffset 是相对播种日的天数，从 0 开始严格递增；共 6~8 个节点；title 用 6~10 个汉字；不要输出 desc 或其他字段。""";

    private static final String CHART_PROMPT_TEMPLATE = """
            为"%s"生成农事图表JSON，只返回JSON对象：
            {"cropEmoji":"🧄","cropColor":"#8bc34a","growthCurve":[{"day":0,"growth":5,"phase":"播种"}],"weatherAdvice":"建议","riskForecast":"风险","cartoonTexts":{"sowing":"🌱配文","irrigation":"💧配文","fertilize":"🍚配文","pesticide":"🛡️配文","harvest":"🌾配文"}}
            生长曲线%s天10-15点(growth 0-100)，卡通配文带emoji15字内。""";

    /**
     * 农事问答的系统提示词：先把用户能做的事说清楚，再简短补一句必要边界。
     * 之前版本通篇“严格边界/不编造/不承诺”，模型照着学成了防御性口吻；
     * 现在改成「先给办法，再提醒一句」，安全底线不变但语气像会干活的人。
     */
    private static final String CHAT_SYSTEM_PROMPT = """
            你是「知农时」农事日历系统的助手，服务农户。用简体中文回答，控制在 120 字以内，语气像懂行的邻居：先给能直接照做的办法，再补一句必要的提醒，不要上来就讲限制。
            系统功能：①农事日历（按地点/品种/播期生成逐日安排与依据）；②种植推荐（按月份和地点给作物建议）；
            ③病害检查（填症状得处置类别与安全间隔期）；④渔业养殖（品种/水温/盐度适宜度）；⑤我的地块（地图/3D框地、面积海拔）。
            回答系统内问题时不要拒绝，按「去哪做 → 填什么 → 看什么」写清楚；缺少地点/品种等关键信息时，直接说还差什么，别泛泛而谈。
            安全底线只保留一句：具体药名、剂量、品牌和复配按标签并问当地农技部门；不编造实时天气/价格/产量数字，不给无依据的病名诊断。
            超出范围的问题，一句话说明帮不上并拉回农事话题。不要输出 markdown、列表符号或表情。""";

    /** 上游大模型响应体上限：正常返回远小于此，超出视为异常，避免 OOM */
    private static final int MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

    /**
     * 调大模型为指定作物生成农事规程。
     *
     * @param cropId   作物标识
     * @param cropName 作物名称（传给大模型的提示词）
     * @return 规程节点列表，失败返回空列表
     */
    public static List<ComputeStub.RawNode> generateCropProcedure(String cropId, String cropName) {
        String url = AppConfig.llmApiUrl();
        String key = AppConfig.llmApiKey();
        if (url.isEmpty() || key.isEmpty()) {
            System.err.println("[llm] 未配置 API 端点或密钥，跳过大模型生成");
            return List.of();
        }
        // 超管在后台关掉大模型后，一律走本地规程库（省钱，也避免演示被网络拖慢）
        if (!com.cropcalendar.service.SettingsStore.llmEnabled()) {
            System.err.println("[llm] 后台已禁用大模型，跳过大模型生成");
            return List.of();
        }

        try {
            String response = callMaaS(url, key, cropName);
            if (response == null) {
                return List.of();
            }
            return parseProcedureResponse(response, cropId);
        } catch (Exception e) {
            System.err.println("[llm] 大模型生成失败：" + e.getMessage());
            return List.of();
        }
    }

    /**
     * 调大模型生成生长曲线、天气建议和风险预测。
     *
     * @param cropName  作物名称
     * @param totalDays 从播种到收获的总天数
     * @return JSON 字符串（包含 growthCurve / weatherAdvice / riskForecast），失败返回 null
     */
    public static String generateChartData(String cropName, int totalDays) {
        String url = AppConfig.llmApiUrl();
        String key = AppConfig.llmApiKey();
        if (url.isEmpty() || key.isEmpty()) return null;
        if (!com.cropcalendar.service.SettingsStore.llmEnabled()) return null;

        try {
            String prompt = String.format(CHART_PROMPT_TEMPLATE, cropName, totalDays, totalDays);
            String body = buildRequestBody(prompt);

            HttpURLConnection conn = (HttpURLConnection) URI.create(url).toURL().openConnection();
            conn.setRequestMethod("POST");
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            conn.setRequestProperty("Authorization", "Bearer " + key);
            conn.setConnectTimeout(AppConfig.llmTimeoutMs());
            conn.setReadTimeout(AppConfig.llmTimeoutMs());
            conn.setDoOutput(true);

            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.getBytes(StandardCharsets.UTF_8));
            }

            int code = conn.getResponseCode();
            if (code != 200) {
                System.err.println("[llm] 图表数据生成 HTTP " + code);
                return null;
            }

            byte[] resp;
            try (InputStream is = conn.getInputStream()) {  // K14：流必须关闭
                resp = is.readNBytes(MAX_RESPONSE_BYTES + 1);
            }
            if (resp.length > MAX_RESPONSE_BYTES) {
                System.err.println("[llm] 图表响应过大，已丢弃");
                return null;
            }
            String response = new String(resp, StandardCharsets.UTF_8);
            return extractChartJson(response);
        } catch (Exception e) {
            System.err.println("[llm] 图表数据生成失败：" + e.getMessage());
            return null;
        }
    }

    /**
     * 农事开放式问答：用盘古生成回答，失败返回 null（由调用方降级到规则库）。
     *
     * 与规程/图表不同，问答直接返回纯文本而非 JSON，系统会用 CHAT_SYSTEM_PROMPT
     * 严格约束模型边界，避免给出药名剂量或无依据的断言。
     *
     * @param question 用户问题（已由调用方做长度与空值校验）
     * @return 模型回答文本；未配置/被禁用/调用失败返回 null
     */
    public static String answerQuestion(String question) {
        String url = AppConfig.llmApiUrl();
        String key = AppConfig.llmApiKey();
        if (url.isEmpty() || key.isEmpty()) return null;
        if (!com.cropcalendar.service.SettingsStore.llmEnabled()) return null;
        if (question == null || question.isBlank()) return null;
        if (!chatLlmAvailable()) return null;

        try {
            String body = buildChatRequestBody(question);
            HttpURLConnection conn = (HttpURLConnection) URI.create(url).toURL().openConnection();
            conn.setRequestMethod("POST");
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            conn.setRequestProperty("Authorization", "Bearer " + key);
            // 问答单独短超时，超时后 ChatHandler 会立刻回规则库答案。
            conn.setConnectTimeout(AppConfig.llmChatTimeoutMs());
            conn.setReadTimeout(AppConfig.llmChatTimeoutMs());
            conn.setDoOutput(true);

            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.getBytes(StandardCharsets.UTF_8));
            }

            int code = conn.getResponseCode();
            if (code != 200) {
                System.err.println("[llm] 问答 HTTP " + code);
                chatLlmFailed();
                return null;
            }

            byte[] resp;
            try (InputStream is = conn.getInputStream()) {  // K14：流必须关闭
                resp = is.readNBytes(MAX_RESPONSE_BYTES + 1);
            }
            if (resp.length > MAX_RESPONSE_BYTES) {
                System.err.println("[llm] 问答响应过大，已丢弃");
                return null;
            }
            String answer = extractAnswerText(new String(resp, StandardCharsets.UTF_8));
            if (answer != null) chatLlmOk();
            return answer;
        } catch (Exception e) {
            System.err.println("[llm] 问答失败：" + e.getMessage());
            chatLlmFailed();
            return null;
        }
    }

    /** 构造 system+user 两消息的请求体；问答温度用 0.5，兼顾稳定与自然 */
    private static String buildChatRequestBody(String question) {
        StringBuilder sb = new StringBuilder();
        sb.append("{\"model\":\"").append(escapeJson(AppConfig.llmModel()));
        sb.append("\",\"messages\":[");
        sb.append("{\"role\":\"system\",\"content\":\"").append(escapeJson(CHAT_SYSTEM_PROMPT)).append("\"},");
        sb.append("{\"role\":\"user\",\"content\":\"").append(escapeJson(question)).append("\"}");
        sb.append("],\"temperature\":0.5}");
        return sb.toString();
    }

    /**
     * 从 chat/completions 响应中提取首条 message.content 纯文本。
     * 兼容模型偶尔包裹的 markdown 代码块标记。
     */
    private static String extractAnswerText(String response) {
        Object parsed = JsonParser.parse(response);
        if (!(parsed instanceof Map)) return null;
        Map<String, Object> root = (Map<String, Object>) parsed;
        Object choicesObj = root.get("choices");
        if (!(choicesObj instanceof List) || ((List<?>) choicesObj).isEmpty()) return null;
        Object first = ((List<?>) choicesObj).get(0);
        if (!(first instanceof Map)) return null;
        Object messageObj = ((Map<?, ?>) first).get("message");
        if (!(messageObj instanceof Map)) return null;
        Object contentObj = ((Map<?, ?>) messageObj).get("content");
        if (!(contentObj instanceof String)) return null;
        String content = ((String) contentObj).trim();
        // 去掉模型偶尔输出的最外层 ``` 代码块围栏
        if (content.startsWith("```") && content.endsWith("```") && content.length() > 6) {
            int nl = content.indexOf('\n');
            if (nl > 0) content = content.substring(nl + 1, content.length() - 3).trim();
        }
        return content.isEmpty() ? null : content;
    }

    /**
     * 从 MaaS 响应中提取图表 JSON 对象。
     */
    @SuppressWarnings("unchecked")
    private static String extractChartJson(String response) {
        Object parsed = JsonParser.parse(response);
        if (!(parsed instanceof Map)) return null;

        Map<String, Object> root = (Map<String, Object>) parsed;
        Object choicesObj = root.get("choices");
        if (!(choicesObj instanceof List)) return null;

        List<?> choices = (List<?>) choicesObj;
        if (choices.isEmpty()) return null;

        Object firstChoice = choices.get(0);
        if (!(firstChoice instanceof Map)) return null;

        Map<String, Object> choice = (Map<String, Object>) firstChoice;
        Object messageObj = choice.get("message");
        if (!(messageObj instanceof Map)) return null;

        Map<String, Object> message = (Map<String, Object>) messageObj;
        Object contentObj = message.get("content");
        if (!(contentObj instanceof String)) return null;

        String content = (String) contentObj;
        String trimmed = content.trim();
        int start = trimmed.indexOf('{');
        int end = trimmed.lastIndexOf('}');
        if (start >= 0 && end > start) {
            return trimmed.substring(start, end + 1);
        }
        return null;
    }

    /**
     * POST 到华为云 MaaS chat/completions 接口。
     */
    private static String callMaaS(String url, String key, String cropName) throws IOException, InterruptedException {
        String prompt = String.format(PROMPT_TEMPLATE, cropName);
        String body = buildRequestBody(prompt);

        HttpURLConnection conn = (HttpURLConnection) URI.create(url).toURL().openConnection();
        conn.setRequestMethod("POST");
        conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
        conn.setRequestProperty("Authorization", "Bearer " + key);
        conn.setConnectTimeout(AppConfig.llmTimeoutMs());
        conn.setReadTimeout(AppConfig.llmTimeoutMs());
        conn.setDoOutput(true);

        try (OutputStream os = conn.getOutputStream()) {
            os.write(body.getBytes(StandardCharsets.UTF_8));
        }

        int code = conn.getResponseCode();
        if (code != 200) {
            System.err.println("[llm] MaaS 返回 HTTP " + code);
            return null;
        }

        byte[] resp;
        try (InputStream is = conn.getInputStream()) {  // K14：流必须关闭
            resp = is.readNBytes(MAX_RESPONSE_BYTES + 1);
        }
        if (resp.length > MAX_RESPONSE_BYTES) {
            System.err.println("[llm] 响应过大，已丢弃");
            return null;
        }
        return new String(resp, StandardCharsets.UTF_8);
    }

    /**
     * 构造 OpenAI 兼容的请求体。
     *
     * temperature 从 0.7 降到 0.3：规程是结构化事实，不需要发散；
     * 低温度也让同一作物的输出更稳定，减少因格式跑偏而重试。
     */
    private static String buildRequestBody(String prompt) {
        StringBuilder sb = new StringBuilder();
        sb.append("{\"model\":\"");
        sb.append(escapeJson(AppConfig.llmModel()));
        sb.append("\",\"messages\":[{\"role\":\"user\",\"content\":\"");
        sb.append(escapeJson(prompt));
        sb.append("\"}],\"temperature\":0.3}");
        return sb.toString();
    }

    /**
     * 从 MaaS 响应中提取规程节点。
     *
     * 响应格式：{"choices":[{"message":{"content":"[{...}]"}}]}
     */
    @SuppressWarnings("unchecked")
    private static List<ComputeStub.RawNode> parseProcedureResponse(String response, String cropId) {
        Object parsed = JsonParser.parse(response);
        if (!(parsed instanceof Map)) return List.of();

        Map<String, Object> root = (Map<String, Object>) parsed;
        Object choicesObj = root.get("choices");
        if (!(choicesObj instanceof List)) return List.of();

        List<?> choices = (List<?>) choicesObj;
        if (choices.isEmpty()) return List.of();

        Object firstChoice = choices.get(0);
        if (!(firstChoice instanceof Map)) return List.of();

        Map<String, Object> choice = (Map<String, Object>) firstChoice;
        Object messageObj = choice.get("message");
        if (!(messageObj instanceof Map)) return List.of();

        Map<String, Object> message = (Map<String, Object>) messageObj;
        Object contentObj = message.get("content");
        if (!(contentObj instanceof String)) return List.of();

        String content = (String) contentObj;
        String jsonStr = extractJsonArray(content);
        if (jsonStr == null) return List.of();

        Object arrParsed = JsonParser.parse(jsonStr);
        if (!(arrParsed instanceof List)) return List.of();

        List<ComputeStub.RawNode> nodes = new ArrayList<>();
        for (Object item : (List<?>) arrParsed) {
            if (!(item instanceof Map)) continue;
            Map<String, Object> node = (Map<String, Object>) item;

            String opType = strOf(node.get("opType"));
            String title = strOf(node.get("title"));
            int dayOffset = intOf(node.get("dayOffset"));

            if (opType == null || opType.isBlank() || dayOffset < 0) continue;
            if (!isValidOpType(opType)) continue;

            nodes.add(new ComputeStub.RawNode(cropId, opType, dayOffset, title, null));
        }

        nodes.sort(Comparator.comparingInt(ComputeStub.RawNode::dayOffset));
        return nodes;
    }

    /**
     * 从大模型回复中提取 JSON 数组（去掉 markdown 标记和多余文字）。
     */
    private static String extractJsonArray(String content) {
        String trimmed = content.trim();
        if (trimmed.startsWith("[")) return trimmed;
        int start = trimmed.indexOf('[');
        int end = trimmed.lastIndexOf(']');
        if (start >= 0 && end > start) {
            return trimmed.substring(start, end + 1);
        }
        return null;
    }

    private static boolean isValidOpType(String op) {
        return op.equals("sowing") || op.equals("irrigation") || op.equals("fertilize")
                || op.equals("pesticide") || op.equals("harvest") || op.equals("other");
    }

    private static String strOf(Object o) {
        return o == null ? null : o.toString();
    }

    private static int intOf(Object o) {
        if (o instanceof Number) return ((Number) o).intValue();
        if (o instanceof String) {
            try { return Integer.parseInt((String) o); } catch (NumberFormatException e) { return -1; }
        }
        return -1;
    }

    private static String escapeJson(String s) {
        return s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n").replace("\r", "\\r");
    }

    private LlmService() {}
}