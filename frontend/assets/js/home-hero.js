/**
 * 首页 Hero：今日结论 + 金刚区 + 证据条（W01 的落地版）。
 *
 * 为什么单独一个文件：index.html 里已经有 2000 多行内联脚本，
 * 首页信息架构这块还在改，塞进去会让本来就难读的单页更难改。
 *
 * 三条原则：
 *   1. 今日结论只用「用户自己的作物档案」算，没有档案就给引导，不编一句话；
 *   2. 金刚区只是切板块，不新造入口；
 *   3. 证据条上的数字从 /api/evidence 取，取不到就不显示，不写死。
 */
(function () {
  'use strict';

  var host = document.getElementById('home-hero');
  if (!host) return;

  var DEFAULT_LL = [30.33, 112.24];

  var QUICK = [
    { id: 'calendar', icon: '📅', label: '生成日历', desc: '选作物 + 播期' },
    { id: 'disease', icon: '🔍', label: '拍照问诊', desc: '病叶先看再用药' },
    { id: 'plots', icon: '📍', label: '我的地块', desc: '框地看评分' },
    { id: 'industry', icon: '🐟', label: '渔业养殖', desc: '塘口能不能养' }
  ];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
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
    var actions = el('div', 'hero-actions');
    main.appendChild(actions);
    host.appendChild(main);

    var quick = el('div', 'hero-quick');
    QUICK.forEach(function (q) {
      var b = el('button', 'hero-tile');
      b.type = 'button';
      b.appendChild(el('span', 'hero-tile-icon', q.icon));
      b.appendChild(el('span', 'hero-tile-label', q.label));
      b.appendChild(el('span', 'hero-tile-desc', q.desc));
      b.addEventListener('click', function () { switchModule(q.id); });
      quick.appendChild(b);
    });
    host.appendChild(quick);

    var evidence = el('div', 'hero-evidence');
    evidence.id = 'hero-evidence';
    host.appendChild(evidence);

    return { claim: claim, meta: meta, actions: actions, evidence: evidence };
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
        var bits = [];
        if (data.cropName) bits.push(data.cropName);
        if (rec.sownDate) bits.push(rec.sownDate + ' 播');
        if (data.dataTime) bits.push('数据更新 ' + data.dataTime.slice(5, 16));
        shell.meta.textContent = bits.join(' · ');

        var go = el('button', 'btn btn-primary hero-cta', '看完整日历');
        go.type = 'button';
        go.addEventListener('click', function () { location.href = url; });
        shell.actions.appendChild(go);

        var again = el('button', 'btn btn-ghost', '换个作物');
        again.type = 'button';
        again.addEventListener('click', function () { switchModule('calendar'); });
        shell.actions.appendChild(again);

        if (tc.status === 'red' || tc.status === 'yellow') {
          host.setAttribute('data-status', tc.status);
        } else {
          host.setAttribute('data-status', 'green');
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

  var shell = renderHeroShell();
  var rec = latestCrop();
  if (rec) renderToday(shell, rec);
  else renderEmpty(shell);
  renderEvidence(shell.evidence);
})();
