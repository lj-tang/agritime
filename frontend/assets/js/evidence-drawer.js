/* S07 · 统一证据抽屉。
 * 所有「凭什么」入口共用这一个组件：值 / 单位 / 来源 / 时间 / 方法 / 分辨率 / 置信度 / 引用。
 * 无证据时显示「未知」和 confidence=none，不补默认值。
 */
(function () {
  'use strict';

  var API = '/api/evidence';
  var injected = {};

  // 首页有一条硬约束：静态样式只保留 home.css 一个外链。
  // 所以抽屉样式由脚本动态挂载，既不破坏首页约束，也不把 CSS 复制一份进 JS。
  function injectCss() {
    if (document.querySelector('link[data-evidence-css]')) return;
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/assets/css/evidence-drawer.css';
    link.setAttribute('data-evidence-css', '1');
    document.head.appendChild(link);
  }
  injectCss();

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function pageParams() {
    var q = new URLSearchParams(location.search);
    return { lat: q.get('lat'), lon: q.get('lon'), crop: q.get('crop') };
  }

  function addButton(host, factor, label, extra) {
    if (!host) return;
    // 结果区会被重绘，按钮跟着没了；每轮以“当前 DOM 里有没有”为准，重绘后能补回来
    if (host.querySelector('[data-evidence="' + factor + '"]')) return;
    var btn = el('button', 'ev-trigger', label);
    btn.type = 'button';
    btn.setAttribute('data-evidence', factor);
    if (extra) {
      if (extra.lat) btn.setAttribute('data-lat', extra.lat);
      if (extra.lon) btn.setAttribute('data-lon', extra.lon);
      if (extra.variety) btn.setAttribute('data-variety', extra.variety);
    }
    host.appendChild(btn);
    injected[factor] = true;
  }

  /** 动态渲染的页面也能挂上入口：发现容器后才插按钮，不重复插。 */
  function injectTriggers() {
    var p = pageParams();
    addButton(document.getElementById('hero-evidence'), '', '查看证据与来源台账', p);
    addButton(document.getElementById('conclusion-card'), 'region', '这条结论的依据', p);
    var analysis = document.getElementById('plot-analysis-preview')
      || document.querySelector('.plot-analysis-card, #plot-analysis-result, .plot-analysis');
    addButton(analysis, 'soilPH', '看地块土壤证据', p);
    // 塘口证据只在水域地块下挂：种植模式下这块结果区是空的，别往里塞渔业入口
    var industry = document.getElementById('industry-result');
    var typeSel = document.getElementById('plot-type-select');
    var aquatic = !!(typeSel && /^(pond|freshwater|seawater)$/.test(typeSel.value));
    if (aquatic) addButton(industry, 'waterType', '看塘口判定依据', p);
  }

  /** 抽屉外壳：遮罩 + 标题栏 + 滚动区，所有证据入口共用同一个视觉 */
  function shell(titleText) {
    var mask = el('div', 'ev-mask');
    var drawer = el('div', 'ev-drawer');
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-modal', 'true');
    drawer.setAttribute('aria-label', '证据抽屉');

    var head = el('div', 'ev-head');
    var title = el('strong', 'ev-title', titleText);
    var close = el('button', 'ev-close', '关闭');
    close.type = 'button';
    var lastFocus = document.activeElement;
    var closeDrawer = function () {
      document.removeEventListener('keydown', onKey);
      mask.remove();
      if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
    };
    close.addEventListener('click', closeDrawer);
    head.appendChild(title);
    head.appendChild(close);
    drawer.appendChild(head);

    var body = el('div', 'ev-body');
    drawer.appendChild(body);
    mask.appendChild(drawer);
    mask.addEventListener('click', function (e) { if (e.target === mask) closeDrawer(); });
    document.body.appendChild(mask);

    var onKey = function (e) {
      if (e.key === 'Escape') { closeDrawer(); return; }
      if (e.key !== 'Tab') return;
      var focusables = drawer.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])');
      if (!focusables.length) return;
      var first = focusables[0];
      var last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    close.focus();
    return { mask: mask, body: body };
  }

  /** 本地证据：地块分析快照这类「页面上已经有数据」的入口直接传条目，不再走网络 */
  function openItems(titleText, items, footer) {
    var s = shell(titleText || '证据');
    var body = s.body;
    (items || []).forEach(function (it) { body.appendChild(renderItem(it)); });
    body.appendChild(el('p', 'ev-summary', footer
      || '以上数据来自地块分析快照：每条都标注来源、方法与分辨率，估算值不当实测用'));
    // F10: 补数据时间口径，避免把离线快照说成实时
    var asOf = el('p', 'ev-summary', '数据截至：读取中…');
    body.appendChild(asOf);
    if (window.fetch) {
      window.fetch('/api/health/detail', { credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (h) {
          if (h && h.dataAsOf) {
            asOf.textContent = '数据截至：' + String(h.dataAsOf).replace('T', ' ').slice(0, 16);
          } else {
            asOf.textContent = '数据截至：以各数据源标注时间为准（离线快照）';
          }
        })
        .catch(function () { asOf.textContent = '数据截至：离线快照'; });
    }
    return s.mask;
  }

  function openEvidence(factor, opts) {
    opts = opts || {};
    var s = shell(factor ? '证据：' + factor : '证据与数据来源台账');
    var mask = s.mask;
    var body = s.body;
    body.appendChild(el('p', 'ev-loading', '正在读取证据…'));

    var qs = [];
    if (factor) qs.push('factorId=' + encodeURIComponent(factor));
    if (opts.lat) qs.push('lat=' + encodeURIComponent(opts.lat));
    if (opts.lon) qs.push('lon=' + encodeURIComponent(opts.lon));
    if (opts.variety) qs.push('variety=' + encodeURIComponent(opts.variety));

    fetch(API + (qs.length ? '?' + qs.join('&') : ''), { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (b) {
        body.innerHTML = '';
        if (!b || b.code !== 0 || !b.data) {
          body.appendChild(el('p', 'ev-unknown', '证据服务暂时不可用'));
          return;
        }
        var d = b.data;
        var items = d.items || [];
        if (!items.length) {
          body.appendChild(el('p', 'ev-unknown', '这个位置/因子没有证据，显示「未知」而不是默认值'));
        }
        items.forEach(function (it) { body.appendChild(renderItem(it)); });

        var src = d.sources && d.sources.datasets;
        var reach = d.reachability && d.reachability.summary;
        if (src) {
          var s = el('p', 'ev-summary');
          s.textContent = '来源台账：' + src.length + ' 条'
            + (reach ? '；实测可达 ' + (reach['可用'] || 0) + '，受限 '
                + (reach['受限'] || 0) + '，不可达 ' + (reach['不可达'] || 0) : '');
          body.appendChild(s);

          var det = el('details', 'ev-registry');
          det.appendChild(el('summary', null, '展开来源、许可、消费者与回退方案（' + src.length + ' 条）'));
          src.forEach(function (x) {
            var row = el('div', 'ev-reg-row');
            row.textContent = x.id + '｜' + x.name + '｜' + x.publisher
              + '｜' + x.license + '｜消费者 ' + (x.consumers || []).join('/')
              + '｜回退：' + x.fallback;
            det.appendChild(row);
          });
          body.appendChild(det);
        }

        (d.limitations || []).forEach(function (lim) {
          body.appendChild(el('p', 'ev-limit', '限制：' + lim));
        });
      })
      .catch(function () {
        body.innerHTML = '';
        body.appendChild(el('p', 'ev-unknown', '网络不通，稍后再试'));
      });
  }

  function renderItem(it) {
    var card = el('div', 'ev-item');
    var head = el('div', 'ev-item-head');
    head.appendChild(el('strong', null, it.label || it.key));
    if (it.confidence) {
      var badge = el('span', 'ev-conf ev-conf-' + it.confidence, '置信度 ' + it.confidence);
      head.appendChild(badge);
    }
    card.appendChild(head);

    var value = el('div', 'ev-value', String(it.value) + (it.unit ? ' ' + it.unit : ''));
    card.appendChild(value);

    var fields = [
      ['来源', it.source], ['时间', it.observedAt], ['方法', it.method],
      ['分辨率', it.resolution], ['额外', it.extra], ['引用', it.citation]
    ];
    fields.forEach(function (f) {
      if (!f[1]) return;
      var row = el('div', 'ev-row');
      row.appendChild(el('span', 'ev-row-k', f[0] + '：'));
      row.appendChild(el('span', 'ev-row-v', String(f[1])));
      card.appendChild(row);
    });
    return card;
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-evidence]');
    if (!t) return;
    openEvidence(t.getAttribute('data-evidence'), {
      lat: t.getAttribute('data-lat'), lon: t.getAttribute('data-lon'),
      variety: t.getAttribute('data-variety')
    });
  });

  window.openEvidence = openEvidence;
  window.EvidenceDrawer = { open: openEvidence, openItems: openItems };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectTriggers);
  } else {
    injectTriggers();
  }
  // 首页 Hero / 分析结果都是异步插入的
  var tries = 0;
  var timer = setInterval(function () {
    injectTriggers();
    if (++tries >= 30) clearInterval(timer);
  }, 500);

  // 演示/验收直达：?evidence=soilPH&lat=...&lon=... 自动打开抽屉
  var auto = new URLSearchParams(location.search).get('evidence');
  if (auto) {
    setTimeout(function () {
      var p = pageParams();
      openEvidence(auto, { lat: p.lat, lon: p.lon });
    }, 900);
  }
})();
