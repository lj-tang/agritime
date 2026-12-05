package com.cropcalendar.compute;

import java.nio.file.*;
import java.nio.charset.StandardCharsets;

/**
 * 规程描述贯穿测试：
 * 1) crop-protocols.json 的 desc 数据必须非空且具体；
 * 2) RawNode record 必须携带 desc 字段（否则 ComputeStub/TimelineHandler 无法下发）。
 * 历史上 RawNode 只有 4 字段、TimelineHandler 写死 description=""，
 * 用户永远看不到规程描述——本测试防止这两处回归。
 */
public class ProtocolDescTest {
    private static int passed = 0;
    private static int failed = 0;

    public static void main(String[] args) throws Exception {
        // 1. 数据层：规程文件里 desc 必须落地
        String json = Files.readString(Path.of("backend/crop-protocols.json"), StandardCharsets.UTF_8);
        ok(json.contains("播期3-4月"), "规程应含注入的真实播期描述");
        ok(json.contains("全生育期约45天"), "规程应含注入的生育期天数");
        ok(json.contains("中耕除草"), "空话节点应改写成具体除草描述");

        // 1b. opType 必须在白名单内：写错一个字（如 planting）会被 readNodeList 静默丢弃，
        //     节点集悄悄少一条，界面上看不出来，只有测试能拦住。
        java.util.Set<String> allowed = java.util.Set.of(
                "sowing", "irrigation", "fertilize", "pesticide", "harvest", "other");
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("\"opType\"\\s*:\\s*\"([^\"]+)\"").matcher(json);
        java.util.Set<String> illegal = new java.util.TreeSet<>();
        int ops = 0;
        while (m.find()) {
            ops++;
            if (!allowed.contains(m.group(1))) illegal.add(m.group(1));
        }
        ok(ops > 1000, "规程表应含足量节点（实际 " + ops + "）");
        ok(illegal.isEmpty(), "规程表存在非法 opType：" + illegal + "，会被静默丢弃");

        // 2. 代码层：RawNode 必须有 desc 字段且能构造
        boolean hasDesc = false;
        for (var r : ComputeStub.RawNode.class.getRecordComponents()) {
            if ("desc".equals(r.getName())) hasDesc = true;
        }
        ok(hasDesc, "RawNode 应携带 desc 字段");
        var n = new ComputeStub.RawNode("C022", "sowing", 0, "播种", "测试描述");
        ok("测试描述".equals(n.desc()), "RawNode.desc() 应返回传入描述");

        System.out.println("ProtocolDescTest: " + passed + " PASS / " + failed + " FAIL");
        if (failed > 0) System.exit(1);
    }

    private static void ok(boolean cond, String msg) {
        if (cond) passed++;
        else { failed++; System.err.println("FAIL: " + msg); }
    }
}
