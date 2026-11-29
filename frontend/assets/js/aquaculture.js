/**
 * 渔业页（W06）：塘址评估 / 品种筛选 / 生产日历 / 今日塘况。
 *
 * 一个塘口的判断顺序不能反：
 *   1. 先判「这塘能养什么」（/api/aqua/screen，硬约束 + 软评分）；
 *   2. 再谈「怎么养」（/api/industry/timeline，品种阶段 → 日期）；
 *   3. 最后才是「今天喂多少」（/api/pond-status，水温/溶氧/投喂）。
 * 反过来就会出现「淡水塘养大黄鱼，还给出一套投喂量」这种看着专业、实际会死鱼的结论。
 *
 * 两条口径必须原样保留：
 *   · 盐度没实测时按水型推断，页面写「推断」，不冒充实测；
 *   · 休药期天数以药品标签为准，默认值只是常见口径。
 */
(function () {
  'use strict';

  var SCREEN_API = '/api/aqua/screen';
  var TIMELINE_API = '/api/industry/timeline';
  var POND_API = '/api/pond-status';

  var PROFILE_KEY = 'agritime.aqua.profile.v1';
  var MED_KEY = 'agritime.aqua.meds.v1';

  var OP_LABEL = { stock: '放苗', feed: '投喂', water: '调水', health: '病害', harvest: '起捕', care: '管理' };
  var OP_ORDER = ['stock', 'feed', 'water', 'health', 'harvest'];
  var STATUS_LABEL = { pass: '合格', warn: '注意', fail: '卡住', unknown: '待确认' };
  var WEATHER_LABEL = { ok: '适宜', caution: '需注意', unknown: '无天气数据' };
  var WATER_LABEL = { fresh: '淡水塘', brackish: '半咸水塘', sea: '海水塘' };

  /** 药品类别 → 默认休药期。只是常见口径，最终按标签填。 */
  var MED_TYPES = [
    { id: 'lime', label: '消毒剂（生石灰/漂白粉）', days: 7 },
    { id: 'pesticide', label: '杀虫剂', days: 15 },
    { id: 'antibiotic', label: '抗菌药', days: 20 },
    { id: 'herb', label: '中草药', days: 0 }
  ];

  var DEFAULT_PROFILE = {
    name: '南塘',
    waterType: 'fresh',
    salinityPpt: 0.2,
    areaMu: 12,
    depthM: 1.8,
    transportKm: 3,
    perennialWater: 'yes',
    legalSurface: 'unknown',
    bottomType: 'unknown',
    lat: 30.33,
    lon: 112.24
  };

  var state = {
    profile: null,
    screen: null,
    tab: 'site',
    wfilter: 'all',
    calSpecies: '',
    calLoaded: false,
    todayLoaded: false,
    meds: []
  };

  function $(id) { return document.getElementById(id); }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      + '-' + String(d.getDate()).padStart(2, '0');
  }

  function addDaysISO(iso, days) {
    var d = new Date(iso + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + Number(days || 0));
    return d.toISOString().slice(0, 10);
  }

  function fmt(v, digits) {
    if (v === null || v === undefined || v === '') return '—';
    var n = Number(v);
    if (isNaN(n)) return String(v);
    var d = digits == null ? 1 : digits;
    return String(Math.round(n * Math.pow(10, d)) / Math.pow(10, d));
  }

  function fetchJSON(url, opts, timeoutMs) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, timeoutMs || 12000);
    var o = opts || {};
    o.signal = controller.signal;
    o.credentials = 'same-origin';
    return fetch(url, o).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).catch(function (e) {
      clearTimeout(timer);
      throw e;
    });
  }

  // ---------------------------------------------------------------- 初始化

  function init() {
    loadProfile();
    loadMeds();
    // G07：服务端用药档案为准，localStorage 只是断网降级
    fetchMedsFromServer(function () { renderMedList(); loadCalendar(); });
    fillForm();
    bindTabs();
    bindSiteForm();
    bindSpeciesChips();
    bindCalendar();
    bindToday();
    switchTab(state.tab, true);
    runScreen();
  }

  function loadProfile() {
    try {
      var raw = localStorage.getItem(PROFILE_KEY);
      var p = raw ? JSON.parse(raw) : null;
      state.profile = p && typeof p === 'object' ? Object.assign({}, DEFAULT_PROFILE, p) : Object.assign({}, DEFAULT_PROFILE);
    } catch (e) {
      state.profile = Object.assign({}, DEFAULT_PROFILE);
    }
    // 从「我的地块」跳过来时，用鱼塘的名字/面积/坐标覆盖默认值
    try {
      var q = new URLSearchParams(location.search);
      var plotId = q.get('plotId');
      var plot = plotId && window.MyPlotsStore && window.MyPlotsStore.getById ? window.MyPlotsStore.getById(plotId) : null;
      if (plot) {
        if (plot.name) state.profile.name = plot.name;
        if (plot.areaMu) state.profile.areaMu = plot.areaMu;
        if (plot.lat != null) state.profile.lat = plot.lat;
        if (plot.lon != null) state.profile.lon = plot.lon;
      }
    } catch (e) { /* 地址栏参数不可用就忽略 */ }
  }

  function saveProfile() {
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(state.profile)); } catch (e) { /* 隐私模式下忽略 */ }
  }

  function loadMeds() {
    try {
      var raw = localStorage.getItem(MED_KEY);
      state.meds = raw ? (JSON.parse(raw) || []) : [];
      if (!Array.isArray(state.meds)) state.meds = [];
    } catch (e) {
      state.meds = [];
    }
  }

  function saveMeds() {
    try { localStorage.setItem(MED_KEY, JSON.stringify(state.meds)); } catch (e) { /* 忽略 */ }
  }

  /** G07：从 /api/aqua/treatments 取服务端用药记录；失败时保留本地记录 */
  function fetchMedsFromServer(cb) {
    var plotId = '';
    try { plotId = new URLSearchParams(location.search).get('plotId') || ''; } catch (e) { /* 忽略 */ }
    fetch('/api/aqua/treatments?plotId=' + encodeURIComponent(plotId), { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (b) {
        if (!b || b.code !== 0 || !b.data || !Array.isArray(b.data.treatments)) return;
        state.meds = b.data.treatments.map(function (x) {
          return {
            id: x.id, type: x.agentCategory, label: x.agentCategory,
            date: x.treatmentDate, days: Number(x.withdrawalDays) || 0,
            earliest: x.earliestHarvestDate, server: true
          };
        });
        saveMeds();
        if (cb) cb();
      })
      .catch(function () { /* 服务端不可用就用本地记录 */ });
  }

  /** G07：把服务端起捕窗口结论放在日历顶部，和节点灰显互相印证 */
  function renderServerHarvestWindow(box, nodes) {
    var slot = el('div', 'aq-server-window');
    slot.textContent = '正在核对停药期与起捕窗口…';
    box.appendChild(slot);
    var plotId = '';
    try { plotId = new URLSearchParams(location.search).get('plotId') || ''; } catch (e) { /* 忽略 */ }
    var harvest = (nodes || []).filter(function (n) { return n.opType === 'harvest'; })[0];
    var planned = harvest && harvest.date ? harvest.date : '';
    var url = '/api/aqua/harvest-window?plotId=' + encodeURIComponent(plotId)
      + (planned ? '&plannedHarvestDate=' + encodeURIComponent(planned) : '');
    fetch(url, { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (b) {
        if (!b || b.code !== 0 || !b.data) { slot.textContent = '起捕窗口接口暂不可用'; return; }
        var d = b.data;
        if (!d.earliestHarvestDate) {
          slot.textContent = '还没有用药记录，起捕不受停药期限制。';
          return;
        }
        slot.textContent = '服务端判定：最早可捕 ' + d.earliestHarvestDate
          + '（' + d.treatmentCount + ' 条用药记录取最晚）'
          + (d.blocked ? '；原计划 ' + d.plannedHarvestDate + ' 需后移 ' + d.shiftDays + ' 天' : '；当前计划不受阻塞');
        slot.setAttribute('data-blocked', d.blocked ? '1' : '0');
      })
      .catch(function () { slot.textContent = '起捕窗口核对失败，节点灰显仍按本地记录生效'; });
  }

  // ---------------------------------------------------------------- 页签

  function bindTabs() {
    var btns = document.querySelectorAll('[data-tab]');
    Array.prototype.forEach.call(btns, function (b) {
      b.addEventListener('click', function () { switchTab(b.getAttribute('data-tab')); });
    });
    var tablist = document.querySelector('.aq-tabs');
    if (tablist) {
      tablist.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        var tabs = Array.prototype.slice.call(tablist.querySelectorAll('.aq-tab'));
        var i = tabs.indexOf(document.activeElement);
        if (i < 0) return;
        e.preventDefault();
        var next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        next.focus();
        switchTab(next.getAttribute('data-tab'));
      });
    }
  }

  function switchTab(tab, silent) {
    if (!tab) return;
    state.tab = tab;
    Array.prototype.forEach.call(document.querySelectorAll('.aq-tab'), function (b) {
      var on = b.getAttribute('data-tab') === tab;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    Array.prototype.forEach.call(document.querySelectorAll('.aq-panel'), function (p) {
      p.hidden = p.getAttribute('data-panel') !== tab;
    });
    if (tab === 'calendar' && !state.calLoaded) {
      state.calLoaded = true;
      loadCalendar();
    }
    if (tab === 'today' && !state.todayLoaded) {
      state.todayLoaded = true;
      loadToday();
    }
    if (!silent && window.scrollY > 220) {
      var nav = document.querySelector('.aq-tabs');
      if (nav && nav.scrollIntoView) nav.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }

  // ---------------------------------------------------------------- 塘址评估

  function fillForm() {
    var p = state.profile;
    $('aq-name').value = p.name || '';
    $('aq-watertype').value = p.waterType || 'fresh';
    $('aq-salinity').value = p.salinityPpt == null ? '' : p.salinityPpt;
    $('aq-area').value = p.areaMu == null ? '' : p.areaMu;
    $('aq-depth').value = p.depthM == null ? '' : p.depthM;
    $('aq-transport').value = p.transportKm == null ? '' : p.transportKm;
    setRadio('perennialWater', p.perennialWater || 'unknown');
    setRadio('legalSurface', p.legalSurface || 'unknown');
    setRadio('bottomType', p.bottomType || 'unknown');
  }

  function setRadio(name, value) {
    var list = document.querySelectorAll('input[name="' + name + '"]');
    Array.prototype.forEach.call(list, function (r) { r.checked = r.value === value; });
  }

  function getRadio(name) {
    var on = document.querySelector('input[name="' + name + '"]:checked');
    return on ? on.value : 'unknown';
  }

  function readForm() {
    var numOrNull = function (id) {
      var v = $(id).value.trim();
      if (v === '') return null;
      var n = Number(v);
      return isNaN(n) ? null : n;
    };
    return {
      name: $('aq-name').value.trim() || '未命名塘',
      waterType: $('aq-watertype').value,
      salinityPpt: numOrNull('aq-salinity'),
      areaMu: numOrNull('aq-area'),
      depthM: numOrNull('aq-depth'),
      transportKm: numOrNull('aq-transport'),
      perennialWater: getRadio('perennialWater'),
      legalSurface: getRadio('legalSurface'),
      bottomType: getRadio('bottomType'),
      lat: state.profile.lat,
      lon: state.profile.lon
    };
  }

  function bindSiteForm() {
    $('aq-site-form').addEventListener('submit', function (e) {
      e.preventDefault();
      state.profile = readForm();
      saveProfile();
      runScreen();
      switchTab('species');
    });
    $('aq-site-reset').addEventListener('click', function () {
      state.profile = Object.assign({}, DEFAULT_PROFILE, { lat: state.profile.lat, lon: state.profile.lon });
      saveProfile();
      fillForm();
      runScreen();
    });
  }

  function screenQuery() {
    var p = state.profile;
    var q = new URLSearchParams();
    if (p.waterType) q.set('waterType', p.waterType);
    if (p.salinityPpt != null) q.set('salinityPpt', p.salinityPpt);
    if (p.depthM != null) q.set('depthM', p.depthM);
    if (p.areaMu != null) q.set('areaMu', p.areaMu);
    if (p.transportKm != null) q.set('transportKm', p.transportKm);
    if (p.perennialWater && p.perennialWater !== 'unknown') q.set('perennialWater', p.perennialWater);
    if (p.legalSurface && p.legalSurface !== 'unknown') q.set('legalSurface', p.legalSurface);
    if (p.bottomType && p.bottomType !== 'unknown') q.set('bottomType', p.bottomType);
    return q.toString();
  }

  function runScreen() {
    showHeroLoading();
    fetchJSON(SCREEN_API + '?' + screenQuery())
      .then(function (body) {
        var data = body && body.data;
        if (!data) throw new Error('返回为空');
        state.screen = data;
        renderHero();
        renderSiteResult();
        renderSpecies();
        fillCalendarSpecies();
        // 塘口一变，今日塘况的结论就得重算，不能留旧的投喂量
        state.todayLoaded = false;
        if (state.tab === 'today') { state.todayLoaded = true; loadToday(); }
      })
      .catch(function (e) {
        showHeroError(e);
        var box = $('aq-species-list');
        box.innerHTML = '';
        box.appendChild(errorCard('品种筛选暂时不可用：' + e.message, '重试', runScreen));
        $('aq-species-summary').textContent = '按塘口条件筛选失败';
      });
  }

  function showHeroLoading() {
    $('aq-hero-name').textContent = (state.profile.name || '塘口') + ' · ' + (WATER_LABEL[state.profile.waterType] || '水型未定');
    $('aq-hero-verdict').textContent = '结论：正在核对塘口条件…';
    $('aq-hero-hard').textContent = '—';
    $('aq-hero-pending').textContent = '—';
    $('aq-hero-block').hidden = true;
  }

  function showHeroError(e) {
    $('aq-hero-verdict').textContent = '结论：塘口评估暂时不可用（' + e.message + '）';
    $('aq-hero-hard').textContent = '—';
    $('aq-hero-pending').textContent = '网络恢复后会自动重试';
  }

  function renderHero() {
    var s = state.screen;
    var site = (s && s.site) || {};
    var name = state.profile.name || '塘口';
    var typeLabel = WATER_LABEL[state.profile.waterType] || site.waterTypeLabel || '水型未定';
    $('aq-hero-name').textContent = name + ' · ' + typeLabel;

    var pick = s && s.pick;
    var verdict = $('aq-hero-verdict');
    if (pick) {
      verdict.textContent = '结论：' + pick.verdict + '养' + pick.name;
    } else {
      verdict.textContent = '结论：这个塘口暂时没有匹配的养殖品种';
    }

    // 硬约束一行只说「过了什么」，卡住的单独红字提示，不混在一起
    var checks = (s && s.checks) || [];
    var passLine = '';
    for (var i = 0; i < checks.length; i++) {
      if (checks[i].key === 'salinity' && checks[i].status === 'pass') { passLine = checks[i].message; break; }
    }
    if (!passLine) {
      for (var j = 0; j < checks.length; j++) {
        if (checks[j].status === 'pass') { passLine = checks[j].message; break; }
      }
    }
    $('aq-hero-hard').textContent = passLine || '还没有可核对的硬约束（先填盐度/水深）';

    var pendingLabels = (s && s.pendingLabels) || [];
    $('aq-hero-pending').textContent = pendingLabels.length
      ? pendingLabels.join('、')
      : '无（关键条件已确认）';

    var blockBox = $('aq-hero-block');
    var blockers = (s && s.blockers) || [];
    if (blockers.length) {
      blockBox.hidden = false;
      blockBox.textContent = '卡住：' + blockers.map(function (b) { return b.message; }).join('；');
    } else {
      blockBox.hidden = true;
      blockBox.textContent = '';
    }
  }

  function renderSiteResult() {
    var box = $('aq-site-result');
    box.innerHTML = '';
    var s = state.screen;
    if (!s) return;

    var head = el('div', 'aq-result-head');
    head.appendChild(el('h2', 'aq-result-title', '塘址评估'));
    var counts = s.counts || {};
    head.appendChild(el('span', 'aq-result-meta', '可养 ' + (counts.fit || 0) + ' 种 · 淘汰 ' + (counts.rejected || 0) + ' 种'));
    box.appendChild(head);

    var list = el('ul', 'aq-check-list');
    (s.checks || []).forEach(function (c) {
      var li = el('li', 'aq-check aq-check--' + c.status);
      var top = el('div', 'aq-check-top');
      top.appendChild(el('span', 'aq-check-label', c.label));
      top.appendChild(el('span', 'aq-check-value', c.value));
      top.appendChild(el('span', 'aq-check-badge aq-check-badge--' + c.status, STATUS_LABEL[c.status] || c.status));
      li.appendChild(top);
      li.appendChild(el('p', 'aq-check-msg', c.message));
      if (c.status === 'unknown' && c.ask) {
        li.appendChild(el('p', 'aq-check-ask', '怎么确认：' + c.ask));
      }
      list.appendChild(li);
    });
    box.appendChild(list);

    var note = el('p', 'aq-note', s.basis || '');
    box.appendChild(note);
  }

  // ---------------------------------------------------------------- 品种筛选

  function bindSpeciesChips() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-wfilter]'), function (b) {
      b.addEventListener('click', function () {
        state.wfilter = b.getAttribute('data-wfilter');
        Array.prototype.forEach.call(document.querySelectorAll('[data-wfilter]'), function (x) {
          x.classList.toggle('is-on', x === b);
        });
        renderSpecies();
      });
    });
  }

  function waterBucket(row) {
    var t = row.waterType || '';
    if (t === 'fresh' || t === 'fresh-brackish') return 'fresh';
    if (t === 'sea' || t === 'brackish-sea' || t === 'brackish') return 'sea';
    // 没有水型字段时退回盐度区间：上限 ≤5‰ 算淡水，下限 ≥20‰ 算海水
    var r = row.salinityRange || [];
    if (r.length === 2 && r[1] <= 5) return 'fresh';
    if (r.length === 2 && r[0] >= 20) return 'sea';
    return 'sea';
  }

  function renderSpecies() {
    var box = $('aq-species-list');
    if (!box) return;
    box.innerHTML = '';
    var s = state.screen;
    if (!s) return;

    var keep = function (row) {
      return state.wfilter === 'all' || waterBucket(row) === state.wfilter;
    };
    var fit = (s.fit || []).filter(keep);
    var out = (s.rejected || []).filter(keep);

    $('aq-species-summary').textContent = '可养 ' + fit.length + ' 种 · 淘汰 ' + out.length + ' 种'
      + (state.wfilter === 'fresh' ? '（淡水品种）' : state.wfilter === 'sea' ? '（海水/半咸水品种）' : '');

    if (!fit.length && !out.length) {
      box.appendChild(el('p', 'aq-empty', '这个筛选下没有品种'));
      return;
    }

    // 可养在前：用户要看的是「能养什么」，淘汰列表是备查
    fit.forEach(function (row) { box.appendChild(speciesCard(row, true)); });
    out.sort(function (a, b) {
      var ca = a.category || '', cb = b.category || '';
      if (ca !== cb) return ca.localeCompare(cb, 'zh');
      return String(a.name).localeCompare(String(b.name), 'zh');
    });
    out.forEach(function (row) { box.appendChild(speciesCard(row, false)); });
  }

  function speciesCard(row, ok) {
    var card = el('article', 'aq-sp ' + (ok ? 'aq-sp--fit' : 'aq-sp--out'));
    var head = el('div', 'aq-sp-head');
    head.appendChild(el('span', 'aq-sp-name', row.name));
    head.appendChild(el('span', 'aq-sp-tag', row.category || ''));
    head.appendChild(el('span', 'aq-sp-badge ' + (ok ? 'aq-sp-badge--ok' : 'aq-sp-badge--out'), ok ? '可养' : '淘汰'));
    card.appendChild(head);

    var range = row.salinityRange || [];
    var temp = row.tempRange || [];
    var line = ok
      ? '评分 ' + fmt(row.score, 0) + '（' + (row.verdict || '可养') + '）· 盐度 '
        + fmt(range[0], 0) + '~' + fmt(range[1], 0) + '‰ · 适温 ' + fmt(temp[0], 0) + '~' + fmt(temp[1], 0) + '℃'
      : (row.reason || '不适用') + '：' + (row.waterTypeLabel || '') + '品种，盐度 '
        + fmt(range[0], 0) + '~' + fmt(range[1], 0) + '‰';
    card.appendChild(el('p', 'aq-sp-line', line));

    var btn = el('button', 'aq-sp-more');
    btn.type = 'button';
    btn.setAttribute('aria-expanded', 'false');
    btn.textContent = ok ? '看依据' : '为什么不能养';
    var detail = el('div', 'aq-sp-why');
    detail.hidden = true;

    if (ok) {
      detail.appendChild(el('p', 'aq-sp-why-line', row.note || '条件在适宜区间内'));
      detail.appendChild(el('p', 'aq-sp-why-line aq-sp-why-sub',
        '盐度 ' + fmt(range[0], 0) + '~' + fmt(range[1], 0) + '‰，适温 ' + fmt(temp[0], 0) + '~' + fmt(temp[1], 0)
        + '℃，建议水深 ≥' + fmt(row.minDepthM, 1) + 'm'));
    } else {
      (row.failures || []).forEach(function (f) {
        var blk = el('div', 'aq-sp-fail');
        blk.appendChild(el('p', 'aq-sp-fail-msg', f.message));
        if (f.fix) blk.appendChild(el('p', 'aq-sp-fail-fix', '怎么办：' + f.fix));
        detail.appendChild(blk);
      });
      if (!(row.failures || []).length) {
        detail.appendChild(el('p', 'aq-sp-why-line', '硬约束不满足，不适合这个塘口'));
      }
    }

    btn.addEventListener('click', function () {
      var open = detail.hidden;
      detail.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.textContent = open ? '收起' : (ok ? '看依据' : '为什么不能养');
    });

    card.appendChild(btn);
    card.appendChild(detail);
    return card;
  }

  // ---------------------------------------------------------------- 生产日历

  function bindCalendar() {
    $('aq-cal-date').value = todayISO();
    $('aq-cal-load').addEventListener('click', loadCalendar);

    var typeSel = $('aq-med-type');
    MED_TYPES.forEach(function (t) {
      var o = document.createElement('option');
      o.value = t.id;
      o.textContent = t.label;
      typeSel.appendChild(o);
    });
    typeSel.addEventListener('change', function () {
      var t = MED_TYPES.filter(function (x) { return x.id === typeSel.value; })[0];
      if (t) $('aq-med-days').value = t.days;
    });
    typeSel.value = 'lime';
    $('aq-med-days').value = 7;
    $('aq-med-date').value = todayISO();

    $('aq-med-add').addEventListener('click', addMed);
    $('aq-cal-species').addEventListener('change', function () {
      state.calSpecies = $('aq-cal-species').value;
      loadCalendar();
    });
  }

  function fillCalendarSpecies() {
    var sel = $('aq-cal-species');
    if (!sel) return;
    var s = state.screen;
    var keep = state.calSpecies || sel.value;
    sel.innerHTML = '';
    var rows = (s && s.fit) || [];
    rows.forEach(function (r) {
      var o = document.createElement('option');
      o.value = r.name;
      o.textContent = r.name + '（' + r.category + '·' + (r.verdict || '可养') + '）';
      sel.appendChild(o);
    });
    var target = keep || (s && s.pick && s.pick.name) || '';
    if (target) {
      var hit = rows.filter(function (r) { return r.name === target; })[0];
      if (hit) sel.value = hit.name;
    }
    state.calSpecies = sel.value;
  }

  function loadCalendar() {
    var box = $('aq-cal-result');
    var name = $('aq-cal-species').value || state.calSpecies;
    if (!name) {
      box.innerHTML = '';
      box.appendChild(el('p', 'aq-empty', '先在「品种筛选」里确认这个塘能养什么，再来排日历'));
      return;
    }
    state.calSpecies = name;
    var stockDate = $('aq-cal-date').value || todayISO();
    box.innerHTML = '';
    box.appendChild(el('p', 'aq-loading', '正在按 ' + name + ' 的阶段生成生产日历…'));

    var q = new URLSearchParams();
    q.set('species', name);
    q.set('stockDate', stockDate);
    q.set('areaMu', state.profile.areaMu == null ? 10 : state.profile.areaMu);
    q.set('lat', state.profile.lat == null ? 30.33 : state.profile.lat);
    q.set('lon', state.profile.lon == null ? 112.24 : state.profile.lon);

    fetchJSON(TIMELINE_API + '?' + q.toString(), null, 15000)
      .then(function (body) {
        var data = body && body.data;
        if (!data || !data.nodes) throw new Error((body && body.message) || '返回为空');
        renderCalendar(data, stockDate);
      })
      .catch(function (e) {
        box.innerHTML = '';
        box.appendChild(errorCard('生产日历生成失败：' + e.message, '重试', loadCalendar));
      });
  }

  function renderCalendar(data, stockDate) {
    var box = $('aq-cal-result');
    box.innerHTML = '';

    var head = el('div', 'aq-result-head');
    head.appendChild(el('h2', 'aq-result-title', data.species + ' · 生产日历'));
    head.appendChild(el('span', 'aq-result-meta',
      '放苗 ' + stockDate + ' · 适温 ' + fmt(data.waterTempMin, 0) + '~' + fmt(data.waterTempMax, 0) + '℃'));
    box.appendChild(head);

    var nodes = data.nodes || [];

    // G07：服务端起捕窗口结论（多条取最晚、停药期 0 不阻塞）
    renderServerHarvestWindow(box, nodes);

    // 图例：五类节点各有几个，一眼看出这份日历包含什么
    renderLegend(nodes);

    // 休药期：命中起捕节点时，顶部先说结论，节点上再灰显
    var blocks = medBlocks(nodes);
    if (blocks.length) {
      var warn = el('div', 'aq-alert');
      warn.appendChild(el('strong', 'aq-alert-title', '休药期内不可起捕'));
      warn.appendChild(el('p', 'aq-alert-body',
        blocks.length + ' 个起捕节点落在休药期内已灰显，最早可捕 ' + blocks[0].earliest
        + '（' + blocks[0].med.label + '，用药 ' + blocks[0].med.date + ' + ' + blocks[0].med.days + ' 天）'));
      box.appendChild(warn);
    } else if (state.meds.length) {
      // 有用药但没命中：说明休药期已过，别让用户以为灰显失效了
      var okNote = el('p', 'aq-note', '已记录的用药都在休药期之外，起捕节点不受影响。');
      box.appendChild(okNote);
    }

    var list = el('div', 'aq-nodes');
    nodes.forEach(function (n) {
      var hit = null;
      for (var i = 0; i < blocks.length; i++) {
        if (blocks[i].node === n) { hit = blocks[i]; break; }
      }
      list.appendChild(calendarNode(n, hit));
    });
    box.appendChild(list);

    if (data.tips) box.appendChild(el('p', 'aq-note', '养殖要点：' + data.tips));
    box.appendChild(el('p', 'aq-note', data.tempNote || ''));

    renderMedList();
  }

  function renderLegend(nodes) {
    var box = $('aq-cal-legend');
    box.innerHTML = '';
    OP_ORDER.forEach(function (op) {
      var n = nodes.filter(function (x) { return x.opType === op; }).length;
      if (!n) return;
      box.appendChild(el('span', 'aq-legend-chip aq-legend-chip--' + op, (OP_LABEL[op] || op) + ' ' + n));
    });
  }

  function calendarNode(n, block) {
    var wrap = el('div', 'aq-node aq-node--' + (n.opType || 'care'));
    wrap.setAttribute('data-op', n.opType || 'care');
    wrap.setAttribute('data-blocked', block ? '1' : '0');
    if (block) wrap.classList.add('is-blocked');

    wrap.appendChild(el('span', 'aq-node-dot'));

    var body = el('div', 'aq-node-body');
    var top = el('div', 'aq-node-top');
    top.appendChild(el('span', 'aq-node-type', OP_LABEL[n.opType] || '管理'));
    top.appendChild(el('span', 'aq-node-name', n.title || ''));
    top.appendChild(el('span', 'aq-node-date', n.date + ' · 第 ' + n.dayOffset + ' 天'));
    body.appendChild(top);

    if (n.detail) body.appendChild(el('p', 'aq-node-detail', n.detail));

    var foot = el('div', 'aq-node-foot');
    foot.appendChild(el('span', 'aq-node-badge aq-node-badge--' + (n.status || 'unknown'),
      WEATHER_LABEL[n.status] || '无天气数据'));
    if (n.advice) foot.appendChild(el('span', 'aq-node-advice', n.advice));
    body.appendChild(foot);

    if (block) {
      var hit = el('p', 'aq-node-block');
      hit.textContent = '休药期内：用药 ' + block.med.date + ' + ' + block.med.days
        + ' 天，' + block.earliest + ' 起才可起捕（' + block.med.label + '）';
      body.appendChild(hit);
    }
    if (n.costHint) body.appendChild(el('p', 'aq-node-cost', '出塘成本参考：' + n.costHint));

    wrap.appendChild(body);
    return wrap;
  }

  /** 找出落在休药期内的起捕节点；一个节点命中多条用药时取最晚的最早可捕日。 */
  function medBlocks(nodes) {
    var out = [];
    if (!state.meds.length) return out;
    nodes.forEach(function (n) {
      if (n.opType !== 'harvest') return;
      var latest = null;
      state.meds.forEach(function (m) {
        var earliest = addDaysISO(m.date, m.days || 0);
        if (n.date >= earliest) return;
        if (!latest || earliest > latest.earliest) latest = { earliest: earliest, med: m };
      });
      if (latest) out.push({ node: n, earliest: latest.earliest, med: latest.med });
    });
    out.sort(function (a, b) { return a.earliest.localeCompare(b.earliest); });
    return out;
  }

  function addMed() {
    var typeId = $('aq-med-type').value;
    var t = MED_TYPES.filter(function (x) { return x.id === typeId; })[0] || MED_TYPES[0];
    var date = $('aq-med-date').value || todayISO();
    var days = Number($('aq-med-days').value);
    if (isNaN(days) || days < 0) days = t.days;
    var plotId = '';
    try { plotId = new URLSearchParams(location.search).get('plotId') || ''; } catch (e) { /* 忽略 */ }

    // 先从服务端拿记录号与最早可捕日；失败则退回本地，不让登记卡住
    fetch('/api/aqua/treatments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        plotId: plotId, agentCategory: t.label, withdrawalDays: days, treatmentDate: date
      })
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (b) {
        var rec = b && b.data ? b.data : null;
        state.meds.push({
          id: rec ? rec.id : ('m' + Date.now().toString(36)),
          type: t.id,
          label: t.label,
          date: date,
          days: days,
          earliest: rec ? rec.earliestHarvestDate : addDaysISO(date, days),
          server: !!rec
        });
        saveMeds();
        renderMedList();
        loadCalendar();
      })
      .catch(function () {
        state.meds.push({ id: 'm' + Date.now().toString(36), type: t.id, label: t.label,
          date: date, days: days });
        saveMeds(); renderMedList(); loadCalendar();
      });
  }

  function renderMedList() {
    var ul = $('aq-med-list');
    ul.innerHTML = '';
    if (!state.meds.length) {
      ul.appendChild(el('li', 'aq-med-empty', '还没有用药记录。记录后，休药期内的起捕节点会自动灰显。'));
      return;
    }
    state.meds.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); })
      .forEach(function (m) {
        var li = el('li', 'aq-med-item');
        var txt = el('span', 'aq-med-text',
          m.date + ' · ' + m.label + ' · 休药 ' + m.days + ' 天 → 最早可捕 ' + addDaysISO(m.date, m.days || 0));
        var del = el('button', 'aq-med-del', '撤销');
        del.type = 'button';
        del.addEventListener('click', function () {
          if (m.server) {
            fetch('/api/aqua/treatments?id=' + encodeURIComponent(m.id),
              { method: 'DELETE', credentials: 'same-origin' }).catch(function () { /* 忽略 */ });
          }
          state.meds = state.meds.filter(function (x) { return x.id !== m.id; });
          saveMeds();
          renderMedList();
          loadCalendar();
        });
        li.appendChild(txt);
        li.appendChild(del);
        ul.appendChild(li);
      });
  }

  // ---------------------------------------------------------------- 今日塘况

  function bindToday() {
    $('aq-today-form').addEventListener('submit', function (e) {
      e.preventDefault();
      loadToday();
    });
  }

  function todaySpecies() {
    return state.calSpecies || ($('aq-cal-species') && $('aq-cal-species').value)
      || (state.screen && state.screen.pick && state.screen.pick.name) || '草鱼';
  }

  function loadToday() {
    var box = $('aq-today-result');
    box.innerHTML = '';
    var name = todaySpecies();
    var hint = $('aq-today-species');
    if (hint) hint.textContent = '按当前品种「' + name + '」计算；要换品种先去品种筛选或生产日历。';
    box.appendChild(el('p', 'aq-loading', '正在按 ' + name + ' 算今天的水质与投喂…'));

    var q = new URLSearchParams();
    q.set('species', name);
    q.set('areaMu', state.profile.areaMu == null ? 5 : state.profile.areaMu);
    q.set('lat', state.profile.lat == null ? 30.33 : state.profile.lat);
    q.set('lon', state.profile.lon == null ? 112.24 : state.profile.lon);
    var density = $('aq-t-density').value.trim();
    var weight = $('aq-t-weight').value.trim();
    if (density) q.set('densityPerMu', density);
    if (weight) q.set('avgWeightG', weight);
    var measured = [['waterTemp', 'aq-t-temp'], ['dissolvedOxygen', 'aq-t-do'],
      ['ph', 'aq-t-ph'], ['ammonia', 'aq-t-nh3']];
    measured.forEach(function (pair) {
      var v = $(pair[1]).value.trim();
      if (v !== '') q.set(pair[0], v);
    });

    fetchJSON(POND_API + '?' + q.toString(), null, 15000)
      .then(function (body) {
        var d = body && body.data ? body.data : body;
        if (!d || d.error) throw new Error((d && d.error) || '返回为空');
        renderToday(d, name);
      })
      .catch(function (e) {
        box.innerHTML = '';
        box.appendChild(errorCard('今日塘况计算失败：' + e.message, '重试', loadToday));
      });
  }

  function renderToday(d, name) {
    var box = $('aq-today-result');
    box.innerHTML = '';

    var head = el('div', 'aq-result-head');
    head.appendChild(el('h2', 'aq-result-title', (d.species || name) + ' · 今日塘况'));
    head.appendChild(el('span', 'aq-result-meta', '存塘约 ' + fmt(d.biomassKg, 0) + ' kg'));
    box.appendChild(head);

    if (d.summary) box.appendChild(el('p', 'aq-today-summary', d.summary));

    var w = d.water || {};
    var f = d.feeding || {};
    var grid = el('div', 'aq-facts');

    grid.appendChild(fact('水温', w.tempC == null ? '未测' : fmt(w.tempC, 1) + '℃',
      w.tempC == null ? '天气接口不可用，填一次实测更准' : (w.tempSource || '')));
    grid.appendChild(fact('溶氧', w.dissolvedOxygen == null ? '未测' : fmt(w.dissolvedOxygen, 1) + ' mg/L',
      w.dissolvedOxygen == null ? '缺溶氧数据，无法判断缺氧风险'
        : '凌晨最低 ' + fmt(w.dissolvedOxygenDawn, 1) + ' mg/L；' + (w.dissolvedOxygenSource || '')));
    grid.appendChild(fact('pH', w.ph == null ? '未测' : fmt(w.ph, 1),
      w.ph == null ? '填一次实测更准' : '实测'));
    grid.appendChild(fact('氨氮', w.ammonia == null ? '未测' : fmt(w.ammonia, 2) + ' mg/L',
      w.ammonia == null ? '超过 0.2 就该减料换水' : '实测'));
    grid.appendChild(fact('今日投喂', fmt(f.kgPerDay, 1) + ' kg',
      '存塘量的 ' + fmt(f.ratePercent, 2) + '%，分 ' + fmt(f.timesPerDay, 0) + ' 次'));
    grid.appendChild(fact('投喂依据', f.basis || '—', f.note || ''));
    box.appendChild(grid);

    var risks = d.risks || [];
    if (risks.length) {
      var riskBox = el('div', 'aq-risks');
      riskBox.appendChild(el('h3', 'aq-sub-title', '风险与今天要做的动作'));
      risks.forEach(function (r) {
        var card = el('div', 'aq-risk aq-risk--' + (r.severity || 'low'));
        var top = el('div', 'aq-risk-top');
        top.appendChild(el('span', 'aq-risk-label', r.label || ''));
        top.appendChild(el('span', 'aq-risk-badge', r.severity === 'high' ? '高' : r.severity === 'mid' ? '中' : '低'));
        card.appendChild(top);
        card.appendChild(el('p', 'aq-risk-detail', r.detail || ''));
        riskBox.appendChild(card);
      });
      var acts = d.actions || [];
      if (acts.length) {
        var ul = el('ul', 'aq-actions');
        acts.forEach(function (a) { ul.appendChild(el('li', 'aq-action', a)); });
        riskBox.appendChild(ul);
      }
      box.appendChild(riskBox);
    }

    var src = d.dataSources || {};
    box.appendChild(el('p', 'aq-note',
      '数据来源：' + (src.weather || '天气接口') + '；' + (src.species || '品种库') + '。'
      + (src.notice || '水温与溶氧为模型推算，非探头实测。')));
  }

  function fact(label, value, note) {
    var box = el('div', 'aq-fact');
    box.appendChild(el('span', 'aq-fact-k', label));
    box.appendChild(el('strong', 'aq-fact-v', value));
    if (note) box.appendChild(el('span', 'aq-fact-note', note));
    return box;
  }

  function errorCard(msg, retryText, retry) {
    var card = el('div', 'aq-error');
    card.appendChild(el('p', 'aq-error-msg', msg));
    var btn = el('button', 'btn btn-ghost aq-error-btn', retryText || '重试');
    btn.type = 'button';
    btn.addEventListener('click', retry);
    card.appendChild(btn);
    return card;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
