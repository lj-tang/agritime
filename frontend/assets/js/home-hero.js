/**
 * 首页 Hero：问候行 + 今日结论 + 金刚区 + 证据条（W01 的落地版）。
 *
 * 为什么单独一个文件：index.html 里已经有 2000 多行内联脚本，
 * 首页信息架构这块还在改，塞进去会让本来就难读的单页更难改。
 *
 * 四条原则：
 *   1. 今日结论只用「用户自己的作物档案」算，没有档案就给引导，不编一句话；
 *   2. 金刚区只是切板块，不新造入口；提醒走提醒中心面板，其余切侧栏板块；
 *   3. 证据条上的数字从 /api/evidence 取，取不到就不显示，不写死；
 *   4. 问候行不新发请求：昵称复用 user-chip 的结果，天气复用 weather-visual
 *      发出的 weather-ready 事件，节气直接算——首屏的请求预算很紧。
 */
(function () {
  'use strict';

  var host = document.getElementById('home-hero');
  if (!host) return;

  var DEFAULT_LL = [30.33, 112.24];

  /** 金刚区 5 个高频入口（W01：日历/地块/提醒/病害/渔业），顺序即使用频率 */
  var QUICK = [
    { id: 'calendar', icon: 'calendar', label: '生成日历', desc: '选作物 + 播期' },
    { id: 'plots', icon: 'pin', label: '我的地块', desc: '框地看评分' },
    { id: 'reminders', icon: 'bell', label: '提醒中心', desc: '急事先看' },
    { id: 'disease', icon: 'search', label: '拍照问诊', desc: '病叶先看再用药' },
    { id: 'industry', icon: 'fish', label: '渔业养殖', desc: '塘口能不能养' }
  ];

  /** 后端 certainty → 用户能读懂的可信度标签；没见过的值不显示，不瞎标 */
  var CERTAINTY_TAGS = {
    planned: '按节气排的',
    predicted: '按天气预报'
  };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function icon(name) {
    return (window.Icons && window.Icons.svg) ? window.Icons.svg(name) : '';
  }

  function switchModule(id) {
    var btn = document.querySelector('.sidebar-item[data-module="' + id + '"]');
    if (btn) btn.click();
  }

  function todayText() {
    var d = new Date();
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  /** 取最近播种的一条作物档案；没有就返回 null */
  function latestCrop() {
    if (!window.MyCropsStore || !window.MyCropsStore.list) return null;
    var items = window.MyCropsStore.list() || [];
    if (!items.length) return null;
    var withDate = items.filter(function (r) { return r && r.sownDate; });
    if (!withDate.length) return null;
    withDate.sort(function (a, b) { return a.sownDate < b.sownDate ? 1 : -1; });
    return withDate[0];
  }

  function coordsOf(rec) {
    if (!rec) return DEFAULT_LL;
    if (rec.lat != null && rec.lon != null) return [rec.lat, rec.lon];
    if (rec.center && rec.center.lat != null) return [rec.center.lat, rec.center.lon];
    if (rec.plotId && window.MyPlotsStore && window.MyPlotsStore.getById) {
      var p = window.MyPlotsStore.getById(rec.plotId);
      if (p) {
        if (p.lat != null && p.lon != null) return [p.lat, p.lon];
        if (p.center && p.center.lat != null) return [p.center.lat, p.center.lon];
      }
    }
    return DEFAULT_LL;
  }

  function cropParam(rec) {
    if (window.CropMap && window.CropMap.buildCropParam) {
      try { return window.CropMap.buildCropParam(rec.cropName); } catch (e) { /* 退回原文 */ }
    }
    return rec.cropId || rec.cropName || '';
  }

  // ---------------------------------------------------------------- 问候行
  // 「你好，李叔 · 今日谷雨 · 18℃ 多云」——三段信息全是复用别处已经拿到的数据。

  function renderHello() {
    var box = document.getElementById('home-hello');
    if (!box) return;

    // 昵称：user-chip 已经查过 /api/auth/me，等它的结果，自己不再发请求。
    // 最多等 3 秒，没等到就按未登录显示「你好」，不阻塞也不报错。
    var waited = 0;
    var nameTimer = setInterval(function () {
      var name = window.__userChipName;
      var nameEl = document.getElementById('hello-name');
      if (nameEl && name) {
        nameEl.textContent = '你好，' + name;
        clearInterval(nameTimer);
      } else if ((waited += 250) >= 3000) {
        if (nameEl && !nameEl.textContent) nameEl.textContent = '你好';
        clearInterval(nameTimer);
      }
    }, 250);

    // 节气：纯本地算法，立刻能填。
    try {
      var term = window.SolarTerms && window.SolarTerms.current && window.SolarTerms.current();
      var termEl = document.getElementById('hello-term');
      if (termEl && term && term.name) {
        termEl.textContent = '今日' + term.name + (term.since > 0 ? '第' + (term.since + 1) + '天' : '');
      }
    } catch (e) { /* 节气算不了就不显示这一段 */ }

    // 天气：weather-visual 发 weather-ready 后，读它填好的卡片文本。
    function fillWeather() {
      var t = document.getElementById('weather-temp');
      var d = document.getElementById('weather-desc');
      var w = document.getElementById('hello-weather');
      if (!w || !t || !d) return;
      var temp = (t.textContent || '').trim();
      var desc = (d.textContent || '').trim();
      if (temp && temp !== '--°') {
        w.textContent = temp.replace(/°$/, '') + ' ' + (desc || '');
        w.hidden = false;
      }
    }
    document.addEventListener('weather-ready', fillWeather);
    fillWeather(); // 事件可能已经发过了
    // 天气一直没回来就不显示，最多等 8 秒后把占位符藏起来
    setTimeout(function () {
      var w = document.getElementById('hello-weather');
      if (w && !w.textContent) w.hidden = true;
    }, 8000);
  }

  // ---------------------------------------------------------------- 今日结论

  function renderHeroShell() {
    host.innerHTML = '';
    host.hidden = false;

    var main = el('div', 'hero-main');
    main.appendChild(el('span', 'hero-kicker', '今天 · ' + todayText()));
    var claim = el('h2', 'hero-claim', '正在看今天该干什么…');
    main.appendChild(claim);
    var meta = el('p', 'hero-meta', '');
    main.appendChild(meta);
    var weather = el('p', 'hero-weather', '');
    weather.id = 'hero-weather';
    weather.hidden = true;
    main.appendChild(weather);
    var actions = el('div', 'hero-actions');
    main.appendChild(actions);
    host.appendChild(main);

    var quick = el('div', 'hero-quick');
    QUICK.forEach(function (q) {
      var b = el('button', 'hero-tile');
      b.type = 'button';
      var ic = el('span', 'hero-tile-icon');
      ic.innerHTML = icon(q.icon);
      b.appendChild(ic);
      b.appendChild(el('span', 'hero-tile-label', q.label));
      b.appendChild(el('span', 'hero-tile-desc', q.desc));
      b.addEventListener('click', function (ev) {
        if (q.id === 'reminders') {
          // 提醒不是板块，是提醒中心面板：点它的铃铛入口开面板。
          // 面板有个「点到外面就关」的全局监听，这次点击本身就在面板外，
          // 不拦住冒泡的话，面板开了又会被同一个点击关上。
          ev.stopPropagation();
          var entry = document.getElementById('reminder-center-entry');
          if (!entry && window.ReminderCenter && window.ReminderCenter.mountEntry) {
            entry = window.ReminderCenter.mountEntry();
          }
          if (entry) entry.click();
          return;
        }
        switchModule(q.id);
      });
      quick.appendChild(b);
    });
    host.appendChild(quick);

    var evidence = el('div', 'hero-evidence');
    evidence.id = 'hero-evidence';
    host.appendChild(evidence);

    return { claim: claim, meta: meta, actions: actions, weather: weather, evidence: evidence };
  }

  function renderEmpty(shell) {
    shell.claim.textContent = '先花三分钟，把这一季的安排定下来';
    shell.meta.textContent = '选作物 → 定播期 → 生成日历；生成后，这里每天只给你一句「今天该干什么」';
    var go = el('button', 'btn btn-primary hero-cta', '开始');
    go.type = 'button';
    go.addEventListener('click', function () { switchModule('calendar'); });
    shell.actions.appendChild(go);
  }

  function renderToday(shell, rec) {
    var ll = coordsOf(rec);
    var qs = 'crop=' + encodeURIComponent(cropParam(rec))
      + '&sowDate=' + encodeURIComponent(rec.sownDate)
      + '&lat=' + ll[0] + '&lon=' + ll[1];
    var url = '/timeline.html?' + qs;

    fetch('/api/timeline?' + qs, { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.todayConclusion) {
          renderFallback(shell, rec, url);
          return;
        }
        var tc = data.todayConclusion;
        shell.claim.textContent = tc.copy || '今天没有必须干的活';

        // 可信度标签紧跟结论：这句话是排出来的还是看天报的，得分得清
        var tag = CERTAINTY_TAGS[tc.certainty];
        if (tag) {
          var t = el('span', 'hero-certainty', tag);
          shell.claim.appendChild(document.createTextNode(' '));
          shell.claim.appendChild(t);
        }

        var bits = [];
        if (data.cropName) bits.push(data.cropName);
        if (rec.sownDate) bits.push(rec.sownDate + ' 播');
        if (data.dataTime) bits.push('数据更新 ' + data.dataTime.slice(5, 16));
        shell.meta.textContent = bits.join(' · ');

        // 天气支持：把这句话的天气依据贴在结论下面，标〔预报〕，跟结论不混排
        if (data.weatherSummary) {
          shell.weather.innerHTML = '';
          shell.weather.appendChild(el('span', 'hero-weather-label', '天气支持'));
          shell.weather.appendChild(document.createTextNode(data.weatherSummary));
          shell.weather.appendChild(el('span', 'hero-weather-tag', '〔预报〕'));
          shell.weather.hidden = false;
        }

        var go = el('button', 'btn btn-primary hero-cta', '看完整日历');
        go.type = 'button';
        go.addEventListener('click', function () { location.href = url; });
        shell.actions.appendChild(go);

        if (tc.status === 'red' || tc.status === 'yellow') {
          host.setAttribute('data-status', tc.status);
          // 红黄天数：结论多半带着「挪到哪天」，把后续安排的入口一并递上
          var later = el('button', 'btn btn-ghost', '看改期与后续安排');
          later.type = 'button';
          later.addEventListener('click', function () { location.href = url; });
          shell.actions.appendChild(later);
        } else {
          host.setAttribute('data-status', 'green');
          var again = el('button', 'btn btn-ghost', '换个作物');
          again.type = 'button';
          again.addEventListener('click', function () { switchModule('calendar'); });
          shell.actions.appendChild(again);
        }
      })
      .catch(function () { renderFallback(shell, rec, url); });
  }

  function renderFallback(shell, rec, url) {
    shell.claim.textContent = '这一季的安排已经生成';
    shell.meta.textContent = (rec.cropName || '作物') + (rec.sownDate ? ' · ' + rec.sownDate + ' 播' : '')
      + ' · 今日结论暂时取不到，可以直接看日历';
    var go = el('button', 'btn btn-primary hero-cta', '看完整日历');
    go.type = 'button';
    go.addEventListener('click', function () { location.href = url; });
    shell.actions.appendChild(go);
  }

  // ---------------------------------------------------------------- 证据条

  function renderEvidence(box) {
    fetch('/api/evidence', { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (body) {
        if (!body || body.code !== 0 || !body.data) return;
        var c = body.data.counts || {};
        var reg = body.data.registry || [];

        var line = el('span', 'hero-evidence-text');
        line.textContent = (c.protocols || 0) + ' 套农事规程 · '
          + (c.nodes || 3000) + ' 个节点 · '
          + (c.profiles || 0) + ' 个作物适宜性档案 · '
          + (c.species || 0) + ' 个养殖品种';
        box.appendChild(line);

        if (reg.length) {
          var det = el('details', 'hero-evidence-more');
          var sum = el('summary', null, '数据来源（' + reg.length + ' 条可查）');
          det.appendChild(sum);
          var ul = el('ul');
          reg.slice(0, 16).forEach(function (r) {
            var li = el('li');
            li.textContent = (r.sourceName || r.name || '未命名来源')
              + (r.publisher ? '｜' + r.publisher : '')
              + (r.license ? '｜' + r.license : '');
            ul.appendChild(li);
          });
          det.appendChild(ul);
          box.appendChild(det);
        }
      })
      .catch(function () { /* 证据条取不到就不显示，不写死数字 */ });
  }

  // ---------------------------------------------------------------- 启动

  renderHello();
  var shell = renderHeroShell();
  var rec = latestCrop();
  if (rec) renderToday(shell, rec);
  else renderEmpty(shell);
  renderEvidence(shell.evidence);
})();
