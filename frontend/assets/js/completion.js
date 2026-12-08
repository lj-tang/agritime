/* F05 · 作业回填与三统计。
 * 独立组件：时间线只负责画节点，这里负责 done/delayed/skipped 三态、顺延展示与统计。
 * 写操作走 POST（这是状态变更，不能伪装成 GET）；时间线页自身保持「只发 GET」的历史约定。
 */
(function () {
  'use strict';

  var API = '/api/completion';
  var q = new URLSearchParams(location.search);
  var crop = q.get('crop') || q.get('cropName') || '';
  var sowDate = q.get('sowDate') || '';
  var records = [];
  var statsBox = null;
  var observer = null;
  var lastNodeCount = -1;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function daysBetween(planned, actual) {
    var a = Date.parse(String(planned || '') + 'T00:00:00');
    var b = Date.parse(String(actual || '') + 'T00:00:00');
    if (!isFinite(a) || !isFinite(b)) return 0;
    return Math.max(0, Math.round((b - a) / 86400000));
  }

  function loadRecords(cb) {
    fetch(API + '/list?crop=' + encodeURIComponent(crop) + '&sowDate=' + encodeURIComponent(sowDate),
      { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (b) { records = (b && b.data && b.data.records) || []; cb && cb(); })
      .catch(function () { records = []; cb && cb(); });
  }

  function findRecord(key) {
    for (var i = 0; i < records.length; i++) if (records[i].key === key) return records[i];
    return null;
  }

  function post(rec, cb) {
    fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(rec)
    })
      .then(function (r) {
        if (r.status === 401) return { __status: 401 };
        return r.ok ? r.json() : { __status: r.status };
      })
      .then(function (b) {
        if (b && b.data) records.push(b.data.record);
        cb && cb(b && b.data, b && b.__status);
      })
      .catch(function () { cb && cb(null, 0); });
  }

  function ensureStatsBox() {
    if (statsBox && document.body.contains(statsBox)) return statsBox;
    var host = document.getElementById('conclusion-card') || document.querySelector('.timeline-header') || document.body;
    statsBox = el('div', 'f05-stats');
    statsBox.setAttribute('aria-live', 'polite');
    host.appendChild(statsBox);
    return statsBox;
  }

  // U8：数字从 0 滚到目标值；reduced-motion 或不支持 rAF 时直接显示终值
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function countUp(node, target, suffix) {
    var to = Number(target) || 0;
    if (reduceMotion || !window.requestAnimationFrame) {
      node.textContent = to + (suffix || '');
      return;
    }
    var start = null;
    var dur = 600;
    function step(ts) {
      if (start === null) start = ts;
      var p = Math.min(1, (ts - start) / dur);
      // easeOutCubic：前快后慢，读数不晃眼
      var eased = 1 - Math.pow(1 - p, 3);
      node.textContent = Math.round(to * eased) + (suffix || '');
      if (p < 1) requestAnimationFrame(step);
    }
    node.textContent = '0' + (suffix || '');
    requestAnimationFrame(step);
  }

  function renderStats() {
    var box = ensureStatsBox();
    var planned = document.querySelectorAll('.tl-card[data-node-id]').length;
    fetch(API + '/stats?crop=' + encodeURIComponent(crop) + '&sowDate=' + encodeURIComponent(sowDate)
      + '&planned=' + planned, { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (b) {
        box.innerHTML = '';
        if (!b || !b.data) { box.appendChild(el('p', 'f05-note', '统计接口暂时不可用')); return; }
        var d = b.data;
        var head = el('div', 'f05-stats-head');
        head.appendChild(el('strong', null, '作业回填统计'));
        head.appendChild(el('span', 'f05-sample', d.sampleNote));
        box.appendChild(head);

        var row = el('div', 'f05-metrics');
        [['计划完成率', d.planCompletionRate], ['天气延期占比', d.weatherDelayRatio],
         ['规避坏天气率', d.avoidanceRate]].forEach(function (m) {
          var cell = el('div', 'f05-metric');
          cell.appendChild(el('span', 'f05-metric-label', m[0]));
          var valueNode = el('b', 'f05-metric-value', '0%');
          cell.appendChild(valueNode);
          countUp(valueNode, Math.round(Number(m[1]) * 100), '%');
          cell.appendChild(el('span', 'f05-metric-sub',
            '样本 ' + d.sample + ' · ' + d.formulas.split('；')[0].split('=')[1]));
          row.appendChild(cell);
        });
        box.appendChild(row);

        var counts = el('p', 'f05-counts',
          '已完成 ' + d.done + ' · 延期 ' + d.delayed + ' · 跳过 ' + d.skipped
          + ' · 其中天气延期 ' + d.delayedByWeather);
        box.appendChild(counts);

        var shifted = records.filter(function (r) { return r.status === 'delayed' && Number(r.shiftDays) > 0; });
        if (shifted.length) {
          var ul = el('ul', 'f05-shift-list');
          shifted.forEach(function (r) {
            ul.appendChild(el('li', null, r.nodeId + ' 顺延 ' + r.shiftDays + ' 天'
              + (r.reason ? '（' + r.reason + '）' : '')));
          });
          box.appendChild(ul);
        }
      })
      .catch(function () { box.textContent = '统计读取失败'; });
  }

  function decorate(card) {
    if (card.getAttribute('data-completion-ready')) return;
    card.setAttribute('data-completion-ready', '1');
    var oldBtn = card.querySelector('.tl-done-btn');
    if (oldBtn) oldBtn.style.display = 'none';

    var nodeId = card.getAttribute('data-node-id') || '';
    var date = card.getAttribute('data-date') || '';
    var key = crop + '|' + sowDate + '|' + nodeId + '|' + date;
    var rec = findRecord(key);
    var row = el('div', 'f05-row');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', '作业回填三态');
    row.appendChild(el('span', 'f05-label', '回填'));

    var status = el('span', 'f05-status', rec ? label(rec.status) : '未回填');
    row.appendChild(status);

    var avoidLabel = el('label', 'f05-avoid');
    var avoid = el('input');
    avoid.type = 'checkbox';
    if (rec && rec.avoidedBadWeather) avoid.checked = true;
    avoidLabel.appendChild(avoid);
    avoidLabel.appendChild(el('span', null, '避开坏天气'));
    row.appendChild(avoidLabel);

    function setStatus(s) {
      status.textContent = label(s);
      status.className = 'f05-status f05-' + s;
    }

    [['done', '完成'], ['delayed', '延期'], ['skipped', '跳过']].forEach(function (pair) {
      var btn = el('button', 'f05-btn f05-btn-' + pair[0], pair[1]);
      btn.type = 'button';
      if (rec && rec.status === pair[0]) btn.classList.add('on');
      var submitting = false;
      btn.addEventListener('click', function () {
        if (submitting) return;
        submitting = true;
        row.querySelectorAll('.f05-btn').forEach(function (b) { b.disabled = true; });
        var payload = {
          key: key, nodeId: nodeId, status: pair[0], crop: crop, sowDate: sowDate,
          plannedDate: date, actualDate: date, reason: '', shiftDays: 0,
          avoidedBadWeather: pair[0] === 'done' && avoid.checked
        };
        if (pair[0] === 'delayed') {
          openDelayForm(row, payload, function (finalPayload) {
            post(finalPayload, function (r, httpStatus) {
              submitting = false;
              row.querySelectorAll('.f05-btn').forEach(function (b) { b.disabled = false; });
              if (httpStatus === 401) { status.textContent = '请先登录后回填'; return; }
              if (r) { rec = r.record; setStatus('delayed'); renderStats(); }
            });
          });
          return;
        }
        post(payload, function (r, httpStatus) {
          submitting = false;
          row.querySelectorAll('.f05-btn').forEach(function (b) { b.disabled = false; });
          if (httpStatus === 401) { status.textContent = '请先登录后回填'; return; }
          if (!r) { status.textContent = '保存失败'; return; }
          rec = r.record;
          setStatus(pair[0]);
          row.querySelectorAll('.f05-btn').forEach(function (b) { b.classList.remove('on'); });
          btn.classList.add('on');
          renderStats();
        });
      });
      row.appendChild(btn);
    });
    card.appendChild(row);
  }

  function openDelayForm(row, payload, done) {
    var old = row.parentNode.querySelector('.f05-delay-form');
    if (old) old.remove();
    var box = el('div', 'f05-delay-form');
    var dateLabel = el('label', null, '实际日期');
    var input = el('input');
    input.type = 'date';
    input.value = payload.actualDate || payload.plannedDate;
    dateLabel.appendChild(input);
    var reasonLabel = el('label', null, '原因');
    var sel = el('select');
    [['rain', '下雨'], ['weather', '天气不宜'], ['other', '其他']].forEach(function (o) {
      var opt = el('option', null, o[1]);
      opt.value = o[0];
      sel.appendChild(opt);
    });
    reasonLabel.appendChild(sel);
    var save = el('button', 'f05-delay-save', '保存顺延');
    save.type = 'button';
    save.addEventListener('click', function () {
      payload.actualDate = input.value || payload.plannedDate;
      payload.reason = sel.value;
      payload.shiftDays = daysBetween(payload.plannedDate, payload.actualDate);
      payload.avoidedBadWeather = sel.value === 'rain' || sel.value === 'weather';
      box.remove();
      done(payload);
    });
    box.appendChild(dateLabel);
    box.appendChild(reasonLabel);
    box.appendChild(save);
    row.parentNode.appendChild(box);
  }

  function label(s) {
    return ({ done: '✓ 已完成', delayed: '↷ 已顺延', skipped: '— 已跳过' })[s] || '未回填';
  }

  function scan() {
    var cards = document.querySelectorAll('.tl-card[data-node-id]');
    for (var i = 0; i < cards.length; i++) decorate(cards[i]);
    // 只有节点数变化才重算统计：统计卡自身也会触发 MutationObserver，
    // 不设这道闸会形成「渲染→统计→再渲染」的死循环。
    if (cards.length && cards.length !== lastNodeCount) {
      lastNodeCount = cards.length;
      renderStats();
    }
  }

  loadRecords(function () {
    scan();
    observer = new MutationObserver(scan);
    observer.observe(document.body, { childList: true, subtree: true });
    // 节点是异步渲染的，轮询几轮避免 MutationObserver 与重绘时序错位
    var tries = 0;
    var timer = setInterval(function () { scan(); if (++tries > 20) clearInterval(timer); }, 700);
  });
})();
