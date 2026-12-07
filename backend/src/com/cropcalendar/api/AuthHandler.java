package com.cropcalendar.api;

import com.cropcalendar.middleware.Auth;
import com.cropcalendar.model.User;
import com.cropcalendar.service.reminder.ReminderStore;
import com.cropcalendar.service.user.UserStore;
import com.cropcalendar.util.Json;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * /api/auth/* —— 注册、登录、退出、当前用户（T10）
 *
 *   POST /api/auth/register  {username, password, nickname?}
 *   POST /api/auth/login     {username, password}
 *   POST /api/auth/logout
 *   GET  /api/auth/me
 *   POST /api/auth/password  {oldPassword, newPassword}   自助改密
 *   POST /api/auth/profile   {nickname}                    改昵称
 *
 * 会话走 HttpOnly Cookie（见 user/Auth），前端拿不到令牌，
 * 也就没有「把 token 存 localStorage 被 XSS 偷走」这条路径。
 */
public class AuthHandler implements HttpHandler {

    /** 同一用户名的连续失败次数：5 次锁 60 秒，挡一下弱口令撞库 */
    private static final int MAX_FAILS = 5;
    private static final long LOCK_MS = 60_000;
    /** 撞库防护追踪条数上限：超过就清过期/重置计数，防止攻击者用海量随机用户名把 map 撑爆 */
    private static final int MAX_TRACK = 10_000;
    private static final Map<String, int[]> FAILS = new ConcurrentHashMap<>();
    private static final Map<String, Long> LOCK_UNTIL = new ConcurrentHashMap<>();
    /** 「是否仍在用初始密码」的结果缓存，key 带密码哈希指纹 */
    private static final Map<String, Boolean> INIT_PWD = new ConcurrentHashMap<>();

    /** 注册防刷：同一 IP 每小时最多 30 次注册尝试（重名、失败也算）。
     *  演示现场几十台设备可能共用一个 NAT 出口，10 次/小时会把正常注册挡掉；
     *  30 次仍能拦住脚本刷号，又不影响一整班学生同时注册。
     *  只在请求带 X-Real-IP（nginx 注入、外部不可伪造）时生效，本地开发不受影响。 */
    private static final int REGISTER_MAX_PER_HOUR = 30;
    private static final long REGISTER_WINDOW_MS = 3600_000L;
    private static final Map<String, long[]> REGISTER_HITS = new ConcurrentHashMap<>();

    @Override
    public void handle(HttpExchange ex) throws IOException {
        HttpSupport.cors(ex);
        if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
            ex.sendResponseHeaders(204, -1);
            ex.close();
            return;
        }

        String path = ex.getRequestURI().getPath();
        if (path.endsWith("/register")) {
            register(ex);
        } else if (path.endsWith("/login")) {
            login(ex);
        } else if (path.endsWith("/logout")) {
            logout(ex);
        } else if (path.endsWith("/me")) {
            me(ex);
        } else if (path.endsWith("/password")) {
            changePassword(ex);
        } else if (path.endsWith("/profile")) {
            updateProfile(ex);
        } else if (path.endsWith("/delete")) {
            deleteAccount(ex);
        } else {
            HttpSupport.write(ex, 404, HttpSupport.error(404, "接口不存在"));
        }
    }

    private void register(HttpExchange ex) throws IOException {
        if (!"POST".equalsIgnoreCase(ex.getRequestMethod())) {
            HttpSupport.methodNotAllowed(ex, "只支持 POST");
            return;
        }
        if (!com.cropcalendar.config.AppConfig.authAllowRegister()) {
            HttpSupport.write(ex, 403, HttpSupport.error(403, "当前未开放注册，请联系管理员"));
            return;
        }
        if (registerOverQuota(ex)) {
            HttpSupport.write(ex, 429, HttpSupport.error(429, "注册太频繁，请稍后再试（每小时限额）"));
            return;
        }

        Map<String, Object> body = HttpSupport.jsonBody(ex);
        String username = HttpSupport.field(body, "username");
        String password = HttpSupport.field(body, "password");
        String nickname = HttpSupport.field(body, "nickname");

        String bad = validate(username, password);
        if (bad != null) {
            HttpSupport.write(ex, 400, HttpSupport.error(400, bad));
            return;
        }

        User u = UserStore.create(username, password, nickname, "user");
        if (u == null) {
            HttpSupport.write(ex, 409, HttpSupport.error(409, "该用户名已被注册"));
            return;
        }

        Auth.setCookie(ex, Auth.issue(u));
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.obj(
                "user", u.toJson(),
                "mustChangePassword", "false")));
    }

    private void login(HttpExchange ex) throws IOException {
        if (!"POST".equalsIgnoreCase(ex.getRequestMethod())) {
            HttpSupport.methodNotAllowed(ex, "只支持 POST");
            return;
        }

        Map<String, Object> body = HttpSupport.jsonBody(ex);
        String username = HttpSupport.field(body, "username");
        String password = HttpSupport.field(body, "password");
        if (username.isEmpty() || password.isEmpty()) {
            HttpSupport.write(ex, 400, HttpSupport.error(400, "请输入用户名和密码"));
            return;
        }

        String key = username.toLowerCase();
        Long until = LOCK_UNTIL.get(key);
        if (until != null) {
            if (until > System.currentTimeMillis()) {
                long left = (until - System.currentTimeMillis()) / 1000 + 1;
                HttpSupport.write(ex, 429, HttpSupport.error(429, "密码错误次数过多，" + left + " 秒后再试"));
                return;
            }
            // 锁定已到期，惰性清除，避免 LOCK_UNTIL 里堆满过期条目
            LOCK_UNTIL.remove(key);
        }

        User u = UserStore.findByName(username);
        if (u == null || !UserStore.verify(u, password)) {
            guardCapacity();
            // K14：fails[0]++ 非原子，并发失败可绕过 5 次锁定；整段同步
            int count;
            synchronized (FAILS) {
                int[] fails = FAILS.computeIfAbsent(key, k -> new int[1]);
                count = ++fails[0];
            }
            if (count >= MAX_FAILS) {
                LOCK_UNTIL.put(key, System.currentTimeMillis() + LOCK_MS);
                FAILS.remove(key);
                HttpSupport.write(ex, 429, HttpSupport.error(429, "密码错误次数过多，请 60 秒后再试"));
                return;
            }
            // 不区分「用户不存在」和「密码错误」，避免枚举账号
            HttpSupport.write(ex, 401, HttpSupport.error(401, "用户名或密码不正确"));
            return;
        }

        if (u.banned()) {
            HttpSupport.write(ex, 403, HttpSupport.error(403, "该账号已被封禁，请联系管理员"));
            return;
        }

        FAILS.remove(key);
        LOCK_UNTIL.remove(key);

        User updated = UserStore.touchLogin(u);
        Auth.setCookie(ex, Auth.issue(updated));
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.obj(
                "user", updated.toJson(),
                "mustChangePassword", String.valueOf(mustChangePassword(updated)))));
    }

    /**
     * 注册防刷：同一 IP 每小时 30 次。X-Real-IP 由 nginx 覆盖写入（$remote_addr），
     * 客户端伪造不了；请求没带该头（本地开发直连 8080）时不限流。
     * 超过 1 万条追踪记录时清掉过期条目，避免内存被海量来源 IP 撑大。
     */
    private static boolean registerOverQuota(HttpExchange ex) {
        String ip = ex.getRequestHeaders().getFirst("X-Real-IP");
        if (ip == null || ip.isBlank()) return false;
        long now = System.currentTimeMillis();
        if (REGISTER_HITS.size() > 10_000) {
            long cutoff = now - REGISTER_WINDOW_MS;
            REGISTER_HITS.entrySet().removeIf(e -> e.getValue()[0] < cutoff);
        }
        long[] slot = REGISTER_HITS.computeIfAbsent(ip.trim(), k -> new long[]{now, 0});
        synchronized (slot) {
            if (now - slot[0] > REGISTER_WINDOW_MS) {
                slot[0] = now;
                slot[1] = 0;
            }
            if (slot[1] >= REGISTER_MAX_PER_HOUR) return true;
            slot[1]++;
            return false;
        }
    }

    /**
     * 撞库防护的容量守卫（健壮性）：追踪 map 只增不减会变成内存泄漏。
     * 超过上限时先清掉已过期的锁定，仍超就重置失败计数 —— 后者只影响撞库防护，
     * 不影响任何已登录用户。正常规模下根本走不到这里。
     */
    private static void guardCapacity() {
        if (FAILS.size() + LOCK_UNTIL.size() < MAX_TRACK) return;
        long now = System.currentTimeMillis();
        LOCK_UNTIL.entrySet().removeIf(e -> e.getValue() <= now);
        if (FAILS.size() + LOCK_UNTIL.size() >= MAX_TRACK) {
            FAILS.clear();
        }
    }

    private void logout(HttpExchange ex) throws IOException {
        if (!HttpSupport.requireMethod(ex, "POST")) return;
        Auth.clearCookie(ex);
        HttpSupport.write(ex, 200, HttpSupport.ok("null"));
    }

    private void me(HttpExchange ex) throws IOException {
        if (!HttpSupport.requireMethod(ex, "GET")) return;
        User u = Auth.current(ex);
        if (u == null) {
            HttpSupport.write(ex, 401, HttpSupport.error(401, "未登录"));
            return;
        }
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.obj(
                "user", u.toJson(),
                "mustChangePassword", String.valueOf(mustChangePassword(u)))));
    }

    /** 改密：先验旧密码，再按强度规则校验新密码；成功后重签令牌，当前会话不断 */
    private void changePassword(HttpExchange ex) throws IOException {
        if (!"POST".equalsIgnoreCase(ex.getRequestMethod())) {
            HttpSupport.methodNotAllowed(ex, "只支持 POST");
            return;
        }
        User u = Auth.current(ex);
        if (u == null) {
            HttpSupport.write(ex, 401, HttpSupport.error(401, "请先登录"));
            return;
        }
        Map<String, Object> body = HttpSupport.jsonBody(ex);
        String oldPwd = HttpSupport.field(body, "oldPassword");
        String newPwd = HttpSupport.field(body, "newPassword");
        if (oldPwd.isEmpty()) {
            HttpSupport.write(ex, 400, HttpSupport.error(400, "请输入当前密码"));
            return;
        }
        String err = UserStore.changePassword(u, oldPwd, newPwd);
        if (err != null) {
            HttpSupport.write(ex, 400, HttpSupport.error(400, err));
            return;
        }
        // 密码变了，旧令牌的指纹全部失效；当前这台设备要重新签一个，否则会被自己踢掉
        User fresh = UserStore.findById(u.id());
        if (fresh == null) {  // K15：并发删号时避免 issue(null) NPE
            HttpSupport.write(ex, 401, HttpSupport.error(401, "账号已不存在"));
            return;
        }
        Auth.setCookie(ex, Auth.issue(fresh));
        INIT_PWD.clear();
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.obj(
                "user", fresh.toJson(),
                "message", Json.str("密码已更新，其他设备需重新登录"))));
    }

    /** 改昵称：只改展示名，登录名不变 */
    private void updateProfile(HttpExchange ex) throws IOException {
        if (!"POST".equalsIgnoreCase(ex.getRequestMethod())) {
            HttpSupport.methodNotAllowed(ex, "只支持 POST");
            return;
        }
        User u = Auth.current(ex);
        if (u == null) {
            HttpSupport.write(ex, 401, HttpSupport.error(401, "请先登录"));
            return;
        }
        Map<String, Object> body = HttpSupport.jsonBody(ex);
        String nickname = HttpSupport.field(body, "nickname");
        String err = UserStore.updateNickname(u, nickname);
        if (err != null) {
            HttpSupport.write(ex, 400, HttpSupport.error(400, err));
            return;
        }
        User updated = UserStore.findById(u.id());
        if (updated == null) {
            HttpSupport.write(ex, 401, HttpSupport.error(401, "账号已不存在，请重新登录"));
            return;
        }
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.obj(
                "user", updated.toJson(),
                "message", Json.str("昵称已更新"))));
    }

    /**
     * 注销账号（V5 T26）：密码确认后删除账号本体与全部业务数据。
     *
     * 管理员不能自助注销 —— 线上只有一个超管，误删就没人能进后台，
     * 需要运维在服务器上处理。UserStore.delete 会连带删 UserDataStore，
     * 提醒档案是独立目录，这里补删一次。
     */
    private void deleteAccount(HttpExchange ex) throws IOException {
        if (!"POST".equalsIgnoreCase(ex.getRequestMethod())) {
            HttpSupport.methodNotAllowed(ex, "只支持 POST");
            return;
        }
        User u = Auth.current(ex);
        if (u == null) {
            HttpSupport.write(ex, 401, HttpSupport.error(401, "请先登录"));
            return;
        }
        Map<String, Object> body = HttpSupport.jsonBody(ex);
        String pwd = HttpSupport.field(body, "password");
        if (pwd.isEmpty()) {
            HttpSupport.write(ex, 400, HttpSupport.error(400, "请输入当前密码"));
            return;
        }
        if (!UserStore.verify(u, pwd)) {
            HttpSupport.write(ex, 403, HttpSupport.error(403, "密码不正确，无法注销"));
            return;
        }
        if (u.isAdmin()) {
            HttpSupport.write(ex, 403, HttpSupport.error(403, "管理员账号不能自助注销，请联系运维"));
            return;
        }
        boolean removed = UserStore.delete(u.id());
        if (!removed) {
            HttpSupport.write(ex, 404, HttpSupport.error(404, "账号不存在或已注销"));
            return;
        }
        // K15：先判删除结果再级联清理，避免账号已并发删除时留下孤儿数据
        ReminderStore.delete(u.id());
        com.cropcalendar.service.plot.PlotHistory.delete(u.id());
        com.cropcalendar.service.sensor.SensorStore.purge(u.id());
        SupportHandler.purgeUser(u.id());
        Auth.clearCookie(ex);
        HttpSupport.write(ex, 200, HttpSupport.ok(Json.obj("message", Json.str("账号已注销"))));
    }

    /**
     * 是否必须改密：管理员还在用预置初始密码时为 true。
     * PBKDF2 一次要 120ms 左右，me 又是高频接口，所以按「用户 + 密码哈希」缓存结果，
     * 改密后哈希变了缓存自然失效。
     */
    static boolean mustChangePassword(User u) {
        if (u == null || !u.isAdmin()) return false;
        String key = u.id() + "@" + Integer.toHexString(u.passwordHash().hashCode());
        Boolean cached = INIT_PWD.get(key);
        if (cached != null) return cached;
        boolean v = UserStore.isInitialPassword(u);
        INIT_PWD.put(key, v);
        return v;
    }

    /** 用户名 3~20 位（中英文数字下划线），密码至少 6 位 */
    private static String validate(String username, String password) {
        if (username.isEmpty()) return "请输入用户名";
        if (username.length() < 3 || username.length() > 20) return "用户名需 3~20 个字符";
        if (!username.matches("[\\w\\u4e00-\\u9fa5]+")) return "用户名只能包含中英文、数字和下划线";
        // 与改密共用一套规则，避免「注册能过、改密不让过」
        String pwdProblem = UserStore.passwordProblem(password);
        if (pwdProblem != null) return pwdProblem.replace("新密码", "密码");
        if (password.toLowerCase().contains(username.toLowerCase())) return "密码中不要直接包含用户名";
        return null;
    }
}
