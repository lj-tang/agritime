/**
 * 浏览器端冒烟测试（不依赖真实后端）
 *
 * 覆盖主链路的三个关键点：
 *   1. 首页能打开、侧栏与查询表单在、无 JS 异常；
 *   2. 时间线页能把 API 数据渲染成节点，并出现改期入口；
 *   3. 接口失败时展示统一的错误态，点重试能恢复到有数据状态。
 *
 * API 全部用 Playwright route 拦截返回固定 fixture，所以跑得快、可复现。
 * 本地：node frontend/tests/e2e/run.js
 * CI  ：npm ci && npx playwright install --with-deps chromium && npm run test:e2e
 */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');

const ROOT = path.resolve(__dirname, '../../..');
const PAGES = path.join(ROOT, 'frontend/pages');
const TIMELINE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/timeline.json'), 'utf8'));

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch (e) {
  // 开发者本机可复用 .dev 里已有的依赖，不必为跑一次冒烟再装一遍。
  ({ chromium } = require(path.join(ROOT, '.dev/node_modules/playwright')));
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function staticPath(pathname) {
  const clean = decodeURIComponent(pathname.split('?')[0]);
  if (clean === '/' || clean === '/index.html') return path.join(PAGES, 'index.html');
  if (/^\/(timeline|auth|admin|404)\.html$/.test(clean)) return path.join(PAGES, path.basename(clean));
  if (clean === '/sw.js' || clean === '/manifest.json') return path.join(PAGES, path.basename(clean));
  if (clean.startsWith('/assets/') || clean.startsWith('/components/')) {
    return path.join(ROOT, 'frontend', clean);
  }
  if (clean.startsWith('/shared/') || clean.startsWith('/data/voice/')) {
    return path.join(ROOT, clean);
  }
  return null;
}

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost');
      const file = staticPath(url.pathname);
      if (!file || !file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('not found: ' + url.pathname);
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function apiBody(pathname, method) {
  if (pathname === '/api/auth/me') {
    return { code: 0, message: 'ok', data: { user: { username: 'nonghu01', nickname: '农户01', role: 'user' } } };
  }
  if (pathname === '/api/site-config') {
    return { code: 0, message: 'ok', data: { searchEnabled: true, llmEnabled: true } };
  }
  if (pathname === '/api/crops') {
    return {
      total: 3, offset: 0, query: '', categories: [],
      crops: [
        { cropId: 'C093', name: '大麦', category: '禾谷类', hasProtocol: true, nodeCount: 9 },
        { cropId: 'C001', name: '大蒜', category: '蔬菜类', hasProtocol: true, nodeCount: 9 },
        { cropId: 'C010', name: '水稻', category: '禾谷类', hasProtocol: true, nodeCount: 10 }
      ]
    };
  }
  if (pathname === '/api/timeline') return TIMELINE;
  if (pathname === '/api/geo/ip') {
    return { code: 0, message: 'ok', data: { lat: 35.07, lon: 116.31, city: '济宁' } };
  }
  if (pathname === '/api/reminders' || pathname.startsWith('/api/reminders/')) {
    return { code: 0, message: 'ok', data: { items: [], unreadCount: 0 } };
  }
  if (pathname === '/api/support/tickets') {
    return {
      code: 0, message: 'ok',
      data: { items: [], total: 0, page: 1, pageSize: 8, totalPages: 1, unreadCount: 0, statusCounts: { all: 0, open: 0, processing: 0, resolved: 0 } }
    };
  }
  if (pathname === '/api/me/data' && method === 'GET') {
    return { code: 0, message: 'ok', data: { crops: [], plots: [], sensors: [], history: [], updatedAt: new Date().toISOString() } };
  }
  return { code: 0, message: 'ok', data: {} };
}

async function installMocks(context, state) {
  await context.route('**/api/**', async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (pathname === '/api/timeline' && state.timelineFails) {
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 500, message: '服务暂时不可用' }) });
      return;
    }
    // 大棚请求返回带 cultivation 的版本，验证日历页真的会区分棚型，
    // 而不是把露地规程原样贴上来
    if (pathname === '/api/timeline' && new URL(req.url()).searchParams.get('plotType') === 'greenhouse') {
      const body = JSON.parse(JSON.stringify(TIMELINE));
      body.cultivation = {
        mode: 'greenhouse', label: '大棚', source: 'official',
        note: '按大棚专用规程排期', sowMonths: [8, 9]
      };
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(apiBody(pathname, req.method()))
    });
  });
  // 外部天气/定位绝不打真实网络，避免 CI 因上游抖动误报。
  await context.route('https://**', (route) => route.abort());
  await context.route('http://**', (route) => {
    if (route.request().url().includes('127.0.0.1')) return route.continue();
    return route.abort();
  });
}

async function launch() {
  try {
    return await chromium.launch({ headless: true });
  } catch (e) {
    // 本机没装 Playwright 自带 chromium 时，复用系统 Edge。
    return chromium.launch({ headless: true, channel: 'msedge' });
  }
}

(async () => {
  const server = await startServer();
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const state = { timelineFails: false };
  await installMocks(context, state);

  const errors = [];
  const page = await context.newPage();
  page.on('pageerror', (e) => { errors.push(e.message); console.error('  [pageerror]', e.message); });

  try {
    // 1. 首页
    await page.goto(base + '/index.html', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#sidebar-nav');
    await page.waitForSelector('#timeline-form');
    const sidebarCount = await page.locator('#sidebar-nav .sidebar-item').count();
    assert.ok(sidebarCount >= 5, '侧栏模块应渲染出来，实际 ' + sidebarCount);
    console.log('  ✓ 首页渲染：侧栏 ' + sidebarCount + ' 项');

    // 2. 时间线 + 改期入口
    await page.goto(base + '/timeline.html?crop=dry_garlic&sowDate=2026-06-01&lat=35.07&lon=116.31', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#timeline .tl-node', { timeout: 10000 });
    const nodes = await page.locator('#timeline .tl-node').count();
    const editButtons = await page.locator('#timeline .tl-edit-date').count();
    assert.strictEqual(nodes, 4, '时间线应渲染 4 个节点');
    assert.ok(editButtons >= 3, '具体日期节点应有改期入口');
    console.log('  ✓ 时间线渲染：' + nodes + ' 节点 / ' + editButtons + ' 个改期入口');

    // 2.1 大棚：日历页必须标注棚型，不能把露地规程当棚内规程
    await page.goto(base + '/timeline.html?crop=tomato&sowDate=2026-08-20&lat=35.07&lon=116.31&plotType=greenhouse',
      { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#timeline .tl-node', { timeout: 10000 });
    const cvHint = await page.locator('#cultivation-hint').textContent();
    assert.ok(cvHint && cvHint.indexOf('大棚规程') >= 0, '大棚地块应显示大棚规程标识，实际：' + cvHint);
    console.log('  ✓ 大棚规程标识：' + cvHint.trim().slice(0, 30));

    // 3. 错误态 + 重试恢复
    state.timelineFails = true;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.ui-state--error', { timeout: 10000 });
    assert.ok(await page.locator('.ui-state-action').count() > 0, '错误态应有重试按钮');
    state.timelineFails = false;
    await page.locator('.ui-state-action').first().click();
    await page.waitForSelector('#timeline .tl-node', { timeout: 10000 });
    assert.strictEqual(await page.locator('#timeline .tl-node').count(), 4, '重试后应恢复节点');
    console.log('  ✓ 错误态与重试恢复');

    // 4. 新布局：多宽度无横向溢出，表单在上、结果在下。
    const shotDir = process.env.AGRITIME_SCREENSHOT_DIR || '';
    if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
    for (const width of [1920, 1440, 768, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
      await page.goto(base + '/index.html', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#timeline-form');
      await page.waitForSelector('#loading-gate.hidden', { state: 'attached', timeout: 5000 });
      await page.waitForTimeout(120);
      const dimensions = await page.evaluate(() => ({
        viewport: window.innerWidth,
        page: document.documentElement.scrollWidth,
        hero: !!document.getElementById('home-hero'),
        generationHidden: getComputedStyle(document.getElementById('timeline-pane')).display === 'none'
      }));
      assert.ok(dimensions.page <= dimensions.viewport + 1,
        width + 'px 首页横向溢出：' + dimensions.page + ' > ' + dimensions.viewport);
      assert.strictEqual(dimensions.hero, false, '重复 Hero 不应再渲染');
      assert.strictEqual(dimensions.generationHidden, true, '未推算前结果区应隐藏');
      assert.strictEqual(await page.locator('#continue-card').count(), 0, '首屏不再插入继续上次卡片');
      assert.strictEqual(await page.locator('#region-picker').isVisible(), false, '省/市弹层默认必须收起');
      if (shotDir) await page.screenshot({ path: path.join(shotDir, 'home-' + width + '.png'), fullPage: true });
    }

    await page.setViewportSize({ width: 1440, height: 960 });
    const oldSidebarWidth = await page.locator('#sidebar').evaluate((el) => el.getBoundingClientRect().width);
    await page.locator('#sidebar-resizer').focus();
    await page.keyboard.press('ArrowRight');
    const newSidebarWidth = await page.locator('#sidebar').evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(newSidebarWidth > oldSidebarWidth, '键盘应能调宽侧栏');

    for (const [module, form, result] of [
      ['recommend', '#recommend-form', '#recommend-result'],
      ['disease', '#disease-form', '#disease-result'],
      ['plots', '#my-plots-form', '#my-plots-list']
    ]) {
      await page.evaluate((name) => window.Sidebar.switchModule(name), module);
      await page.waitForSelector('#' + module + '-pane.content-pane--active');
      const positions = await page.evaluate(([f, r]) => ({
        form: document.querySelector(f).getBoundingClientRect().top,
        result: document.querySelector(r).getBoundingClientRect().top,
        page: document.documentElement.scrollWidth,
        viewport: window.innerWidth
      }), [form, result]);
      assert.ok(positions.result >= positions.form, module + ' 结果应位于表单下方');
      assert.ok(positions.page <= positions.viewport + 1, module + ' 不应横向溢出');
      if (shotDir) await page.screenshot({ path: path.join(shotDir, module + '-1440.png'), fullPage: true });
    }

    // 5. 登录：默认登录、注册在下方、游客与本地动态背景都在。
    await page.route('**/api/auth/me', (route) => route.fulfill({
      status: 401, contentType: 'application/json', body: JSON.stringify({ code: 401, message: '未登录', data: null })
    }));
    await page.goto(base + '/auth.html', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#auth-form');
    assert.strictEqual(await page.locator('.auth-tabs').count(), 0, '登录注册不应再顶部并列');
    assert.ok(await page.locator('.auth-alt-guest').isVisible(), '游客入口应保留');
    assert.ok((await page.locator('.auth-alt').textContent()).includes('立即注册'), '注册入口应保留');
    assert.ok(await page.locator('.auth-bg-cycle span').first().evaluate((el) => (el.style.backgroundImage || '').includes('auth-')),
      '登录背景应使用本地 auth-*.webp 场景图');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'auth-1440.png'), fullPage: true });

    // 6. 游客入口：未登录时点"先随便看看"应进首页而不是被 auth-guard 踢回登录页
    const guestCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await installMocks(guestCtx, state);
    await guestCtx.route('**/api/auth/me', (route) => route.fulfill({
      status: 401, contentType: 'application/json',
      body: JSON.stringify({ code: 401, message: '未登录', data: null })
    }));
    const guestPage = await guestCtx.newPage();
    await guestPage.goto(base + '/auth.html', { waitUntil: 'domcontentloaded' });
    await guestPage.locator('.auth-alt-guest').click();
    await guestPage.waitForTimeout(600);
    assert.ok(!guestPage.url().includes('auth.html'),
      '游客点"先随便看看"应进首页，不应被登录守卫踢回：' + guestPage.url());
    assert.strictEqual(await guestPage.evaluate(() => document.body.getAttribute('data-auth')),
      'guest', '游客态应标记为 guest');
    await guestCtx.close();
    console.log('  ✓ 游客入口：不被守卫踢回登录页');

    // 7. 农业/渔业互通：田模式输入水产名"草鱼"，切到水域后品种不能被清空
    const aquaCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await installMocks(aquaCtx, state);
    await aquaCtx.route('**/api/aqua/species', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ code: 0, data: { species: [{ id: 'grass_carp', name: '草鱼', waterType: 'fresh' }] } })
    }));
    const aquaPage = await aquaCtx.newPage();
    await aquaPage.goto(base + '/index.html', { waitUntil: 'domcontentloaded' });
    await aquaPage.locator('#crop').fill('草鱼');
    await aquaPage.locator('#plot-type-select').selectOption('freshwater');
    await aquaPage.waitForTimeout(300);
    assert.strictEqual(await aquaPage.locator('#crop').inputValue(), '草鱼',
      '田→水切换应保留已输入的品种（农业渔业互通），不能被清空');
    assert.strictEqual(await aquaPage.evaluate(() => window.__homeAquaMode), true);
    console.log('  ✓ 农业渔业互通：田→水切换保留品种');
    // 水域生成：点"生成农事日历"应调 /api/industry/timeline 并渲染阶段节点
    let aquaTimelineCalled = false;
    await aquaCtx.route('**/api/industry/timeline**', (route) => {
      aquaTimelineCalled = true;
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        code: '0', data: { species: '草鱼', stockDate: '2026-12-05', stockUnit: '夏花',
          waterTempMin: 18, waterTempMax: 30,
          nodes: [{ status: 'ok', title: '放苗', date: '2026-12-05', dayOffset: 0, detail: '下塘' }] }
      }) });
    });
    await aquaPage.locator('#generate-btn').click();
    await aquaPage.waitForTimeout(400);
    assert.ok(aquaTimelineCalled, '水域点生成应调用 /api/industry/timeline');
    assert.ok((await aquaPage.locator('#industry-result').textContent()).includes('草鱼 · 生产日历'),
      '水域生成结果应渲染生产日历');
    await aquaCtx.close();
    console.log('  ✓ 水域生成：调用产业接口并渲染阶段日历');

    // 旱地填水产名也应走养殖，不被 sow-check 的"作物库没有"拦住
    const crossCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await installMocks(crossCtx, state);
    await crossCtx.route('**/api/aqua/species', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ code: 0, data: { species: [
        { id: 'grass_carp', name: '草鱼', waterType: 'fresh', waterTypeLabel: '淡水鱼' }
      ] } })
    }));
    let crossAquaCalled = false, sowCheckCalled = false;
    await crossCtx.route('**/api/industry/timeline**', (route) => {
      crossAquaCalled = true;
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        code: '0', data: { species: '草鱼', stockDate: '2026-12-05', stockUnit: '夏花',
          waterTempMin: 18, waterTempMax: 30,
          nodes: [{ status: 'ok', title: '放苗', date: '2026-12-05', dayOffset: 0, detail: '下塘' }] }
      }) });
    });
    await crossCtx.route('**/api/sow-check**', (route) => { sowCheckCalled = true; route.continue(); });
    const crossPage = await crossCtx.newPage();
    await crossPage.goto(base + '/index.html?guest=1', { waitUntil: 'domcontentloaded' });
    await crossPage.locator('#crop').fill('草鱼');
    await crossPage.locator('#location').fill('山东金乡');
    await crossPage.locator('#generate-btn').click();
    await crossPage.waitForTimeout(500);
    assert.ok(!crossAquaCalled, '旱地填草鱼应拦住，不应生成养殖日历');
    assert.ok(!sowCheckCalled, '水产名不该走作物播期检查（那会报"作物库没有草鱼"）');
    assert.ok((await crossPage.locator('#error-plot-type').textContent()).includes('草鱼'),
      '应提示把地块种类改成水域');
    assert.ok(await crossPage.locator('#field-plot-type').evaluate(e => e.classList.contains('invalid')),
      '应高亮地块种类字段');
    // 视觉回归：toast 不能飘到卡片外（.toast.show 动画的 translateX(-50%) 曾把它推到 x<0）
    const toastBox = await crossPage.locator('#toast').evaluate((t) => {
      const r = t.getBoundingClientRect();
      const f = document.getElementById('timeline-form').getBoundingClientRect();
      return { x: r.x, right: r.right, w: r.width, fx: f.x, fright: f.right };
    });
    assert.ok(toastBox.x >= toastBox.fx - 2 && toastBox.right <= toastBox.fright + 2,
      '错误提示条应待在表单卡片内，不能飘到屏幕左边缘：' + JSON.stringify(toastBox));
    // 改成水域后应能生成，且按钮要从拦截态恢复
    await crossPage.locator('#plot-type-select').selectOption('freshwater');
    await crossPage.waitForTimeout(300);
    assert.ok(await crossPage.locator('#generate-btn').isEnabled(), '改水域后生成按钮应恢复可用');
    await crossPage.locator('#generate-btn').click();
    await crossPage.waitForTimeout(300);
    assert.ok(crossAquaCalled, '改水域后应生成养殖日历');
    // 对称场景：水域地块填作物名，应拦住并提示改作物地块（原来发404请求显示"服务暂不可用"）
    await crossPage.locator('#plot-type-select').selectOption('freshwater');
    await crossPage.waitForTimeout(200);
    await crossPage.locator('#crop').fill('大蒜');
    crossAquaCalled = false;
    await crossPage.locator('#generate-btn').click();
    await crossPage.waitForTimeout(400);
    assert.ok(!crossAquaCalled, '水域填作物名不应生成养殖日历');
    assert.ok((await crossPage.locator('#error-plot-type').textContent()).includes('不是水产'),
      '应提示作物名不是水产');
    await crossCtx.close();
    console.log('  ✓ 品种地块匹配：旱地水产/水域作物双向拦截');

    // 水域 + 地图精确点在城区核心：应调 landuse 拦住并给确认出口；确认后可生成
    const cityCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await installMocks(cityCtx, state);
    let landuseCalled = false, cityAquaCalled = false;
    await cityCtx.route('**/api/geo/landuse**', (route) => {
      landuseCalled = true;
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        code: '0', data: { known: true, urban: true, level: 'core',
          label: '武汉市市中心 0.7 公里内', hint: '这里是城镇建成区核心' }
      }) });
    });
    await cityCtx.route('**/api/industry/timeline**', (route) => {
      cityAquaCalled = true;
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        code: '0', data: { species: '草鱼', stockDate: '2026-12-05', stockUnit: '夏花',
          waterTempMin: 18, waterTempMax: 30,
          nodes: [{ status: 'ok', title: '放苗', date: '2026-12-05', dayOffset: 0, detail: '下塘' }] }
      }) });
    });
    await cityCtx.route('**/api/aqua/species**', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ code: 0, data: { species: [
        { id: 'grass_carp', name: '草鱼', waterType: 'fresh', waterTypeLabel: '淡水鱼' }
      ] } })
    }));
    // IP 粗定位保持挂起：既不成功也不失败，避免任何异步回调覆盖地图精确点
    await cityCtx.route('**/api/geo/ip**', async () => {});
    const cityPage = await cityCtx.newPage();
    await cityPage.goto(base + '/index.html?guest=1', { waitUntil: 'domcontentloaded' });
    await cityPage.waitForTimeout(1800);
    await cityPage.evaluate(() => { window.__markerLatLon = { lat: 30.58, lon: 114.26, src: 'map' }; });
    await cityPage.locator('#crop').fill('草鱼');
    await cityPage.locator('#plot-type-select').selectOption('freshwater');
    await cityPage.locator('#generate-btn').click();
    await cityPage.waitForTimeout(400);
    assert.ok(landuseCalled, '水域地图标点应调 landuse 判断城区');
    assert.ok(!cityAquaCalled, '城区核心点不应直接生成养殖日历');
    assert.ok(await cityPage.locator('#stock-urban-force').isVisible(), '应给出「仍按这里生成」出口');
    await cityPage.locator('#stock-urban-force').click();
    await cityPage.waitForTimeout(400);
    assert.ok(cityAquaCalled, '确认后应生成养殖日历');
    await cityCtx.close();
    console.log('  ✓ 水域城区标点：landuse 拦截+确认出口');

    // 8. 插点页定位：点地图标点不应抛 Api.json undefined（首页不加载 api.js）
    const mapCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await installMocks(mapCtx, state);
    await mapCtx.route('**/api/geo/reverse**', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ code: 0, data: { displayName: '测试省测试市测试路' } })
    }));
    const mapPage = await mapCtx.newPage();
    const mapErrors = [];
    mapPage.on('pageerror', (e) => mapErrors.push(e.message));
    await mapPage.goto(base + '/index.html?guest=1', { waitUntil: 'domcontentloaded' });
    await mapPage.locator('#map-picker-btn').click();
    await mapPage.waitForTimeout(600);
    assert.deepStrictEqual(mapErrors, [], '插点页地图不应有 JS 异常：' + mapErrors.join(' | '));
    assert.strictEqual(await mapPage.locator('#map-search-input').getAttribute('placeholder'),
      '搜索地点或输入地名', '插点页 placeholder 不应写死具体地名示例');
    await mapCtx.close();
    console.log('  ✓ 插点页定位：无 JS 异常、无硬编码地名示例');

    // 作物播期 warn 分支：原来引用已删除的 isDemo 抛 ReferenceError，
    // 落进 catch 后 toast 显示"播期校验暂不可用"，用户看不到提醒也无法继续。
    const warnCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await installMocks(warnCtx, state);
    await warnCtx.route('**/api/sow-check**', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ verdict: 'warn', crop: '大蒜', items: [
        { level: 'warn', code: 'far-future', title: '远期计划', detail: '距离播种还有318天' }
      ] })
    }));
    const warnPage = await warnCtx.newPage();
    const warnErrors = [];
    warnPage.on('pageerror', (e) => warnErrors.push(e.message));
    await warnPage.goto(base + '/index.html?guest=1', { waitUntil: 'domcontentloaded' });
    await warnPage.locator('#crop').fill('大蒜');
    await warnPage.locator('#location').fill('山东金乡');
    await warnPage.locator('#generate-btn').click();
    await warnPage.waitForTimeout(600);
    const warnToast = await warnPage.locator('#toast').textContent();
    assert.ok(!warnToast.includes('校验暂不可用'), 'warn 不应误报"校验暂不可用"：' + warnToast);
    assert.deepStrictEqual(warnErrors, [], 'warn 分支不应有 JS 异常：' + warnErrors.join(' | '));
    await warnCtx.close();
    console.log('  ✓ 播期 warn 分支：不再误报校验暂不可用');

    assert.deepStrictEqual(errors, [], '页面不应有未捕获异常：' + errors.join(' | '));
    console.log('E2E PASS（首页 / 时间线 / 错误重试 / 游客入口，无 JS 异常）');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((err) => {
  console.error('E2E FAIL:', err && err.message ? err.message : err);
  process.exitCode = 1;
});
