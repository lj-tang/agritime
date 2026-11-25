/**
 * 作业回填与三统计（F05）
 *
 * 在时间线页底部提供"作业回填"面板：
 *   · 从当前节点生成回填清单（节点名/计划日），逐条选【按时完成 / 因天气顺延 / 其他原因顺延】；
 *   · 回填记录存本地（localStorage），与 nodeDone / 改期档案同一策略；
 *   · 点"看统计"把记录POST到 /api/worklog/stats，展示完成率/天气顺延占比/避灾率，样本<10 提示。
 *
 * 刻意不改 TimelineUI 的完成按钮：别人做的"完成"是节点级布尔开关，这里做的是
 * 独立的统计视角，两者并存、互不覆盖。
 */
(function () {
  'use strict';

  var KEY = 'agritime.worklog.v1';
  var STATS_API = '/api/worklog/stats';

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function store() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }

  function save(key, rec) {
    var all = store();
    all[key] = rec;
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) { /* 隐私模式忽略 */ }
  }

  function remove(key) {
    var all = store();
    delete all[key];
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) { /* 忽略 */ }
  }

  function build(root, nodes) {
    var box = el('section', 'worklog');
    box.appendChild(el('h3', 'worklog-title', '作业回填与统计'));
    box.appendChild(el('p', 'worklog-hint', '给每个节点记一笔实际执行：按时完成 / 因天气顺延（可标避开坏天气）/ 其他原因顺延。样本满 10 条比率更稳。'));

    var list = el('div', 'worklog-list');
    var all = store();
    (nodes || []).forEach(function (n) {
      if (!n || !n.nodeId) return;
      var key = String(n.nodeId) + '|' + (n.date || '');
      var saved = all[key];
      var row = el('div', 'worklog-row');

      var head = el('div', 'worklog-row-head');
      head.appendChild(el('b', null, n.name || n.operationType || '节点'));
      head.appendChild(el('span', 'worklog-date', '计划 ' + (n.date || '—')));
      row.appendChild(head);

      var select = el('select');
      [['', '未回填'], ['done', '按时完成'], ['rain', '因天气顺延（雨）'],
       ['wind', '因天气顺延（风）'], ['other', '其他原因顺延']].forEach(function (opt) {
        var o = el('option', null, opt[1]);
        o.value = opt[0];
        select.appendChild(o);
      });
      if (saved) select.value = (saved.status === 'done') ? 'done'
        : (saved.status === 'delayed' ? (saved.reason || 'other') : '');
      select.addEventListener('change', function () {
        if (!select.value) { remove(key); return; }
        var delayed = select.value !== 'done';
        save(key, {
          nodeId: n.nodeId,
          plannedDate: n.date || null,
          status: delayed ? 'delayed' : 'done',
          reason: delayed ? select.value : null,
          actualDate: null,
          avoidedBadWeather: !delayed && !!(saved && saved.avoidedBadWeather)
        });
      });
      row.appendChild(select);

      // "避开坏天气"勾选：只在按时完成时给，作为避灾率分子
      var chk = el('label', 'worklog-avoid');
      var input = el('input');
      input.type = 'checkbox';
      input.checked = !!(saved && saved.avoidedBadWeather);
      input.disabled = select.value !== 'done';
      chk.appendChild(input);
      chk.appendChild(el('span', null, '这次避开了坏天气'));
      input.addEventListener('change', function () {
        if (select.value !== 'done') return;
        var cur = store()[key] || { nodeId: n.nodeId, plannedDate: n.date || null, status: 'done', reason: null, actualDate: null };
        cur.avoidedBadWeather = input.checked;
        save(key, cur);
      });
      select.addEventListener('change', function () { input.disabled = select.value !== 'done'; });
      row.appendChild(chk);

      list.appendChild(row);
    });
    box.appendChild(list);

    var actions = el('div', 'worklog-actions');
    var btn = el('button', 'btn btn-primary', '看统计');
    btn.type = 'button';
    actions.appendChild(btn);
    box.appendChild(actions);

    var out = el('div', 'worklog-out');
    out.hidden = true;
    box.appendChild(out);

    btn.addEventListener('click', function () {
      var records = Object.values(store());
      btn.disabled = true;
      btn.textContent = '统计中…';
      var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 6000) : null;
      fetch(STATS_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ records: records }),
        signal: ctrl ? ctrl.signal : undefined
      })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (body) {
          var d = body && body.data ? body.data : body;
          if (!d || d.sample == null) throw new Error('统计接口不可用');
          render(out, d);
        })
        .catch(function (e) {
          out.hidden = false;
          out.innerHTML = '';
          out.appendChild(el('p', 'worklog-warn', '统计失败：' + (e.message || '网络异常') + '，再试一次'));
        })
        .then(function () {
          if (timer) clearTimeout(timer);
          btn.disabled = false;
          btn.textContent = '看统计';
        });
    });

    root.appendChild(box);
  }

  function pct(v) { return Math.round((v || 0) * 100) + '%'; }

  function render(out, d) {
    out.hidden = false;
    out.innerHTML = '';
    var rows = [
      ['计划完成率', pct(d.planCompletionRate) + '（' + d.done + '/' + d.sample + '）'],
      ['天气顺延占比', pct(d.weatherDelayRatio) + '（' + d.delayedByWeather + '/' + d.delayed + '）'],
      ['避灾率', pct(d.avoidanceRate) + '（' + d.avoidedBadWeather + '/' + d.done + '）']
    ];
    var table = el('div', 'worklog-summary');
    rows.forEach(function (r) {
      var row = el('div', 'worklog-summary-row');
      row.appendChild(el('span', null, r[0]));
      row.appendChild(el('b', null, r[1]));
      table.appendChild(row);
    });
    out.appendChild(table);
    out.appendChild(el('p', 'worklog-note', d.sampleHint));
  }

  /**
   * 供时间线页面在 render(data) 里调用：拿到节点后重建回填面板。
   * 幂等：先清旧面板再建。
   */
  function mount(nodes) {
    var host = document.getElementById('worklog-host');
    if (!host) return;
    host.innerHTML = '';
    build(host, nodes);
  }

  window.WorkLog = { build: build, mount: mount, render: render, KEY: KEY };
})();
