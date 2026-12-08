package com.cropcalendar.api;

import com.cropcalendar.compute.ComputeStub;
import com.cropcalendar.compute.ComputeStub.Candidate;
import com.cropcalendar.config.AppConfig;
import com.cropcalendar.util.Json;
import com.cropcalendar.util.JsonParser;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

/**
 * POST /api/recognition —— 拍照识别作物。
 *
 * 识别只出候选，最后一步永远由人确认（needConfirm 恒为 true）。
 * A6: 支持 JSON body 含 name 字段时走文本匹配（别名+编辑距离），西红柿→番茄候选。
 * J1/J4: 图片输入优先走多模态桥接脚本（图片→文字描述→文本大模型→候选），
 * 开关 multimodal.enabled 可关；脚本缺失/超时/无候选时自动降级到原有 stub 候选，
 * 并在响应里用 modality/degraded/reason 如实标注，方便材料与答辩说明。
 */
public class RecognitionHandler implements HttpHandler {

    private static final class BridgeResult {
        final List<Candidate> candidates;
        final boolean degraded;
        final String reason;
        final String modality;
        BridgeResult(List<Candidate> candidates, boolean degraded, String reason, String modality) {
            this.candidates = candidates;
            this.degraded = degraded;
            this.reason = reason;
            this.modality = modality;
        }
    }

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

        byte[] bodyBytes;
        try {
            bodyBytes = HttpSupport.bodyBytes(ex, 512 * 1024);
        } catch (IOException e) {
            HttpSupport.write(ex, 413, HttpSupport.compatError("INVALID_INPUT", "图片数据过大"));
            return;
        }

        try {
            String bodyStr = new String(bodyBytes, StandardCharsets.UTF_8);
            // 图片是二进制，不能直接当 JSON 解析；只有以 { 开头才尝试读文本线索。
            Object parsed = null;
            if (bodyStr.stripLeading().startsWith("{")) {
                try { parsed = JsonParser.parse(bodyStr); }
                catch (Exception ignore) { parsed = null; }
            }

            if (parsed instanceof Map<?, ?> m && m.get("name") != null) {
                // 文本线索：别名 + 编辑距离，保持原行为
                String name = m.get("name").toString();
                writeResponse(ex, ComputeStub.matchCropByName(name), "text", false, "");
                return;
            }
            if (parsed instanceof Map<?, ?> m && m.get("image") != null) {
                // 前端传的是 {image: "data:image/jpeg;base64,..."}，不是裸图片。
                // 之前把这串 JSON 原文当图片喂给桥接，识别永远拿不到真实像素。
                try {
                    bodyBytes = decodeImage(m.get("image"));
                } catch (IllegalArgumentException badImage) {
                    HttpSupport.write(ex, 400, HttpSupport.compatError("INVALID_INPUT", "image 不是合法 base64"));
                    return;
                }
            }

            BridgeResult br = null;
            if (AppConfig.multimodalEnabled() && bodyBytes.length > 0) {
                br = identifyViaBridge(bodyBytes);
            }
            List<Candidate> candidates = (br != null && !br.candidates.isEmpty())
                    ? br.candidates
                    : ComputeStub.identifyCrop(bodyBytes.length > 0 ? bodyBytes : new byte[0]);
            boolean degraded = br == null || br.degraded;
            String reason = br == null
                    ? "多模态桥接未启用或不可用，使用本地兜底候选"
                    : br.reason;
            String modality = br == null ? "stub" : br.modality;
            writeResponse(ex, candidates, modality, degraded, reason);

        } catch (Exception e) {
            e.printStackTrace();
            writeResponse(ex, List.of(), "error", true, "识别服务异常：" + e.getMessage());
        }
    }

    /**
     * 调 deploy/tools/multimodal-bridge.py image，把它的 JSON 输出映射成 Candidate。
     * 任何异常都返回 degraded 的空结果，由调用方回退到 stub —— 桥接不能成为新的单点故障。
     */
    private static BridgeResult identifyViaBridge(byte[] image) {
        Path tmp = null;
        try {
            tmp = Files.createTempFile("agritime-img-", ".img");
            Files.write(tmp, image);

            ProcessBuilder pb = new ProcessBuilder(
                    "python3", AppConfig.multimodalBridgePath(), "image", "--file", tmp.toString());
            pb.directory(new File(AppConfig.siteRoot()));
            // stderr 单独落盘，避免日志混进 stdout 污染 JSON 解析
            pb.redirectError(new File(tmp.toString() + ".err"));
            Process proc = pb.start();

            // 不能先 readAll()：桥接脚本若静默挂起，stdout 不 EOF，waitFor 的超时永远轮不到。
            // 放到独立线程读，主线程按配置超时等待进程和读取结果。
            ExecutorService reader = Executors.newSingleThreadExecutor();
            Future<String> future = reader.submit(() -> readAll(proc.getInputStream()));
            String stdout;
            try {
                if (!proc.waitFor(AppConfig.multimodalTimeoutMs(), TimeUnit.MILLISECONDS)) {
                    proc.destroyForcibly();
                    future.cancel(true);
                    return new BridgeResult(List.of(), true, "多模态桥接超时，已降级", "image");
                }
                stdout = future.get(1, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                proc.destroyForcibly();
                return new BridgeResult(List.of(), true, "多模态桥接被中断，已降级", "image");
            } catch (Exception e) {
                proc.destroyForcibly();
                return new BridgeResult(List.of(), true, "多模态桥接读取失败，已降级", "image");
            } finally {
                reader.shutdownNow();
            }
            if (proc.exitValue() != 0) {
                return new BridgeResult(List.of(), true, "多模态桥接退出码 " + proc.exitValue(), "image");
            }

            Object out = JsonParser.parse(stdout.trim());
            if (!(out instanceof Map<?, ?> map)) {
                return new BridgeResult(List.of(), true, "多模态桥接输出格式异常", "image");
            }
            Object cs = map.get("candidates");
            if (!(cs instanceof List<?> arr)) {
                return new BridgeResult(List.of(), true, "多模态桥接无候选字段", "image");
            }
            List<Candidate> candidates = new ArrayList<>();
            for (Object item : arr) {
                if (!(item instanceof Map<?, ?> c)) continue;
                String crop = String.valueOf(c.get("crop") == null ? "" : c.get("crop"));
                if (crop.isBlank()) continue;
                double conf = 0.5;
                try { conf = Double.parseDouble(String.valueOf(c.get("confidence"))); }
                catch (Exception ignore) { }
                candidates.add(new Candidate(crop, crop, conf));
            }
            boolean degraded = Boolean.parseBoolean(String.valueOf(map.get("degraded")));
            String reason = map.get("reason") == null ? "" : String.valueOf(map.get("reason"));
            return new BridgeResult(candidates, degraded, reason, "image");

        } catch (Exception e) {
            return new BridgeResult(List.of(), true, "多模态桥接不可用：" + e.getMessage(), "image");
        } finally {
            if (tmp != null) {
                // bugfix：stderr 单独落盘到 tmp+".err"，原来只删 tmp，每次识图都泄漏一个 .err 文件
                try { Files.deleteIfExists(java.nio.file.Path.of(tmp.toString() + ".err")); }
                catch (IOException ignore) { }
                try { Files.deleteIfExists(tmp); } catch (IOException ignore) { }
            }
        }
    }

    private static byte[] decodeImage(Object value) {
        String s = value == null ? "" : String.valueOf(value).trim();
        if (s.startsWith("data:")) {
            int comma = s.indexOf(',');
            if (comma < 0) throw new IllegalArgumentException("data URL 缺少逗号");
            s = s.substring(comma + 1);
        }
        if (s.isEmpty()) throw new IllegalArgumentException("image 为空");
        return Base64.getDecoder().decode(s);
    }

    private static String readAll(InputStream in) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf)) > 0 && bos.size() < 256 * 1024) bos.write(buf, 0, n);
        return bos.toString(StandardCharsets.UTF_8);
    }

    private static void writeResponse(HttpExchange ex, List<Candidate> candidates,
                                       String modality, boolean degraded, String reason) throws IOException {
        if (candidates.isEmpty()) {
            HttpSupport.write(ex, 200, Json.obj(
                    "needConfirm", "true",
                    "candidates", "[]",
                    "fallback", Json.str("search"),
                    "modality", Json.str(modality),
                    "degraded", degraded ? "true" : "false",
                    "reason", Json.str(reason),
                    "message", Json.str(reason)));
            return;
        }
        List<String> cJson = candidates.stream().map(c -> Json.obj(
                "crop", Json.str(c.name()),
                "confidence", Json.num(Double.isFinite(c.confidence()) ? c.confidence() : 0)
        )).toList();
        HttpSupport.write(ex, 200, Json.obj(
                "needConfirm", "true",
                "candidates", Json.arr(cJson),
                "fallback", Json.str("none"),
                "modality", Json.str(modality),
                "degraded", degraded ? "true" : "false",
                "reason", Json.str(reason),
                "message", Json.str(reason)));
    }
}
