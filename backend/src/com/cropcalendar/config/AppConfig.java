package com.cropcalendar.config;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Properties;

/**
 * 关键参数外置 —— 改配置不改代码。
 *
 * 优先级：环境变量 > application.properties > 内置默认值
 *
 * 为什么要做成三层？因为华为云 FunctionGraph 上不方便改文件，
 * 用环境变量就能临时把超时阈值调大调小，不用重新打包。
 * 这也是手册里「关键参数外置，别人也能调」那条要求的落地。
 */
public final class AppConfig {

    private static final Properties FILE = new Properties();

    static {
        Path p = Paths.get("application.properties");
        if (Files.exists(p)) {
            try (InputStream in = Files.newInputStream(p)) {
                FILE.load(in);
                System.out.println("[config] 已加载 " + p.toAbsolutePath());
            } catch (IOException e) {
                System.err.println("[config] 读取 application.properties 失败，使用内置默认值：" + e.getMessage());
            }
        } else {
            System.out.println("[config] 未找到 application.properties，使用内置默认值");
        }
    }

    /** HTTP 监听端口 */
    public static int port() {
        return intOf("server.port", 8080);
    }

    /**
     * HTTP 监听地址：默认只绑本机回环 127.0.0.1。
     * 外部流量必须经过 nginx（限流、安全响应头都在那一层），
     * 这样即使防火墙配置出错，8080 也不会直接暴露到公网。
     * 需要局域网直连调试时用环境变量 SERVER_BIND_ADDRESS=0.0.0.0 临时放开。
     */
    public static String bindAddress() {
        String v = raw("server.bind.address");
        return (v != null && !v.isBlank()) ? v.trim() : "127.0.0.1";
    }

    /** 上游（天气/识别）超时阈值：超过这个时间就降级返回缓存 */
    public static int upstreamTimeoutMs() {
        return intOf("upstream.timeout.ms", 800);
    }

    /** 出站 HTTP 连接超时：全仓唯一来源，各接口不再各写各的 */
    public static int httpConnectTimeoutMs() {
        return intOf("http.connect.timeout.ms", 3000);
    }

    /** 出站 HTTP 读取超时（普通上游：天气、地形、道路等） */
    public static int httpReadTimeoutMs() {
        return intOf("http.read.timeout.ms", 8000);
    }

    /** 归档气象等慢接口的读取超时，单独一档避免拖慢常规请求 */
    public static int archiveTimeoutMs() {
        return intOf("http.archive.timeout.ms", 15000);
    }

    /** Overpass（OSM）查询超时：水源/道路可达性用，慢就降级不硬等 */
    public static int overpassTimeoutMs() {
        return intOf("geo.overpass.timeout.ms", 5000);
    }

    /** SoilGrids 查询超时：土壤质地用，官方接口常见 8~12 秒 */
    public static int soilGridsTimeoutMs() {
        return intOf("geo.soilgrids.timeout.ms", 15000);
    }

    /** 缓存有效期 */
    public static int cacheTtlSeconds() {
        return intOf("cache.ttl.seconds", 900);
    }

    /** 设备默认拉取间隔（分钟）：用户没填时用这个 */
    public static int sensorDefaultIntervalMin() {
        return intOf("sensor.default.interval.minutes", 15);
    }

    /** 后台调度器每多少秒扫一遍到期设备 */
    public static int sensorPollTickSeconds() {
        return intOf("sensor.poll.tick.seconds", 60);
    }

    /** 超过 N 个拉取周期仍无新数据，设备标离线 */
    public static int sensorOfflineCycles() {
        return intOf("sensor.offline.cycles", 3);
    }

    /** 计算层是否还在用 mock（乙未交付时为 true） */
    public static boolean mockMode() {
        return boolOf("compute.mock", false);
    }

    /** 节点前后各取几天的天气窗口 —— 打分用 */
    public static int weatherWindowDays() {
        return intOf("weather.window.days", 3);
    }

    /**
     * 【仅 mock 模式生效】人为制造上游延迟，单位毫秒。
     * 存在的唯一目的：让降级分支可以被演练 —— 降级路径不能测，就等于没写。
     * 乙交付真实实现后，这个参数自然失效。
     */
    public static int mockUpstreamDelayMs() {
        return intOf("mock.upstream.delay.ms", 0);
    }

    /** 大模型 API 端点（华为云 MaaS） */
    public static String llmApiUrl() {
        String v = raw("llm.api.url");
        return (v != null && !v.isBlank()) ? v.trim() : "";
    }

    /** 大模型 API 密钥 */
    public static String llmApiKey() {
        String v = raw("llm.api.key");
        return (v != null && !v.isBlank()) ? v.trim() : "";
    }

    /** 大模型名称 */
    public static String llmModel() {
        String v = raw("llm.model");
        return (v != null && !v.isBlank()) ? v.trim() : "openPangu-2.0-flash";
    }

    /** 规程生成等长任务的大模型调用超时（毫秒） */
    public static int llmTimeoutMs() {
        return intOf("llm.timeout.ms", 10000);
    }

    /** 问答要秒回：超时后立刻回落到内置规则答案，不让用户干等 60 秒。 */
    public static int llmChatTimeoutMs() {
        return intOf("llm.chat.timeout.ms", 5000);
    }

    /**
     * 高德 Web 服务 key（逆地理编码用）。
     * 留空则地图标点只能拿到 level=unknown —— 国内环境 Nominatim 不可达，
     * 没有 key 就拿不到任何中文地名，所以这个值要配。
     */
    public static String geoAmapKey() {
        String v = raw("geo.amap.key");
        return (v != null && !v.isBlank()) ? v.trim() : "";
    }

    /** 腾讯位置服务 key（可选）。两者都配时优先用腾讯，它的 recommend 字段更贴近小区名。 */
    public static String geoQqKey() {
        String v = raw("geo.qq.key");
        return (v != null && !v.isBlank()) ? v.trim() : "";
    }

    /** 账号库落盘路径（相对后端工作目录），默认 var/users.json */
    public static String authStorePath() {
        String v = raw("auth.store.path");
        return (v != null && !v.isBlank()) ? v.trim() : "var/users.json";
    }

    /**
     * 预置超管的初始密码。只在账号库为空、首次建库时生效；
     * 生产环境务必用环境变量 AUTH_ADMIN_PASSWORD 覆盖，别用代码里的默认值。
     */
    public static String authAdminPassword() {
        String v = raw("auth.admin.password");
        return (v != null && !v.isBlank()) ? v.trim() : "";
    }

    /** 用户业务数据的存放目录（我的作物/地块/历史），默认 var/userdata */
    public static String authDataDir() {
        String v = raw("auth.data.dir");
        return (v != null && !v.isBlank()) ? v.trim() : "var/userdata";
    }

    /** 存储后端：file | mysql。默认 file；切 mysql 需装好驱动与库，否则自动回落 file */
    public static String storeBackend() {
        String v = raw("store.backend");
        return (v != null && !v.isBlank()) ? v.trim() : "file";
    }

    /** MySQL 连接串，如 jdbc:mysql://127.0.0.1:3306/agritime?useUnicode=true&characterEncoding=utf8 */
    public static String mysqlJdbcUrl() {
        String v = raw("store.mysql.url");
        return (v != null && !v.isBlank()) ? v.trim() : "";
    }

    public static String mysqlUser() {
        String v = raw("store.mysql.user");
        return (v != null && !v.isBlank()) ? v.trim() : "root";
    }

    public static String mysqlPassword() {
        String v = raw("store.mysql.password");
        return (v != null && !v.isBlank()) ? v.trim() : "";
    }

    /** 站点开关文件路径（禁用搜索 / 禁用大模型），默认 var/settings.json */
    public static String adminSettingsPath() {
        String v = raw("admin.settings.path");
        return (v != null && !v.isBlank()) ? v.trim() : "var/settings.json";
    }

    /** 超管操作审计日志路径，默认 var/admin-audit.log */
    public static String adminAuditPath() {
        String v = raw("admin.audit.path");
        return (v != null && !v.isBlank()) ? v.trim() : "var/admin-audit.log";
    }

    /**
     * 站点根目录（K2：数据文件绝对路径兜底的统一来源），默认 /agritime。
     * 换部署目录时只改 site.root 配置，代码里的绝对路径兜底随之变化。
     */
    public static String siteRoot() {
        String v = raw("site.root");
        return (v != null && !v.isBlank()) ? v.trim() : "/agritime";
    }

    /**
     * 后台文件管理的根目录，默认 /agritime（整站）。
     * 改成 / 就等于把整机文件读写暴露给超管接口，只在演示机上这么干。
     */
    public static String adminFsRoot() {
        String v = raw("admin.fs.root");
        return (v != null && !v.isBlank()) ? v.trim() : "/agritime";
    }

    /**
     * CORS 白名单：默认空 = 同源访问。浏览器跨域调用才需要 CORS 头，
     * 站点自己的页面都是同源，默认不输出任何 Access-Control-Allow-Origin，
     * 避免任意网站都能读接口响应。本地跨端口调试时设
     * CORS_ALLOW_ORIGIN=http://127.0.0.1:3000（file:// 救生索走 Origin: null，已内置放行）。
     */
    public static String corsAllowOrigin() {
        String v = raw("cors.allow.origin");
        return (v != null && !v.isBlank()) ? v.trim() : "";
    }

    /** 是否开放注册。关掉后只有超管能建号，用于正式对外时收口 */
    public static boolean authAllowRegister() {
        return boolOf("auth.allow.register", true);
    }

    /**
     * 默认坐标：用户未定位时的统一兜底点。
     * 以前 12+ Handler 各写 35.07/116.31，改一处漏一处；现在全站唯一来源。
     * 可用环境变量 DEFAULT_LAT / DEFAULT_LON 覆盖。
     */
    public static double defaultLat() {
        return doubleOf("default.lat", 35.07);
    }

    public static double defaultLon() {
        return doubleOf("default.lon", 116.31);
    }

    private static double doubleOf(String key, double fallback) {
        String v = raw(key);
        if (v == null || v.isBlank()) return fallback;
        try {
            double d = Double.parseDouble(v.trim());
            return Double.isFinite(d) ? d : fallback;
        } catch (NumberFormatException e) {
            System.err.println("[config] " + key + " = " + v + " 不是数字，回退到默认值 " + fallback);
            return fallback;
        }
    }

    /** 是否启用多模态桥接（识图/语音转文字后交文本模型推理）；失败自动降级到 stub。 */
    public static boolean multimodalEnabled() {
        return boolOf("multimodal.enabled", true);
    }

    /** 多模态桥接脚本路径 */
    public static String multimodalBridgePath() {
        String v = raw("multimodal.bridge.path");
        return (v != null && !v.isBlank()) ? v.trim() : "/agritime/deploy/tools/multimodal-bridge.py";
    }

    /** 多模态桥接超时（毫秒），超时即降级 */
    public static int multimodalTimeoutMs() {
        return intOf("multimodal.timeout.ms", 20000);
    }

    private static String raw(String key) {
        String envKey = key.toUpperCase().replace('.', '_').replace('-', '_');
        String env = System.getenv(envKey);
        if (env != null && !env.isBlank()) {
            return env.trim();
        }
        return FILE.getProperty(key);
    }

    private static int intOf(String key, int fallback) {
        String v = raw(key);
        if (v == null || v.isBlank()) return fallback;
        try {
            return Integer.parseInt(v);
        } catch (NumberFormatException e) {
            System.err.println("[config] " + key + " = " + v + " 不是整数，回退到默认值 " + fallback);
            return fallback;
        }
    }

    private static boolean boolOf(String key, boolean fallback) {
        String v = raw(key);
        if (v == null || v.isBlank()) return fallback;
        return Boolean.parseBoolean(v.trim());
    }

    private AppConfig() {
    }
}
