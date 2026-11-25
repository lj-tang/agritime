/**
 * 种植业收支账与保本价（F04）
 *
 * 八项成本（元/亩）+ 亩产(kg) + 单价(元/kg) + 价格日期 → /api/cost。
 * 后端按"只汇总已填项"计算，缺项标未填，产量/价格为 0 不崩。
 * 挂在哪：disease.html 底部（病害排期后自然关心这笔账），独立脚本，不进 home.js 打包链。
 */
(function () {
  'use strict';

  var API = '/api/cost';
  var ITEMS = [
    ['seed', '种子/种苗'], ['baseFertilizer', '基肥'], ['topDressing', '追肥'],
    ['pesticide', '农药'], ['irrigation', '灌溉'], ['machinery', '机械'],
    ['labor', '人工'], ['rent', '地租']
  ];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      + '-' + String(d.getDate()).padStart(2, '0');
  }

  function build(root) {
    var box = el('section', 'crop-cost');
    box.appendChild(el('h3', 'crop-cost-title', '收支账与保本价'));
    box.appendChild(el('p', 'crop-cost-hint', '只汇总已填项；未填的标出来，补齐后重算更接近真实成本。价格请填采集日期。'));

    var grid = el('div', 'crop-cost-grid');
    var fields = {};
    ITEMS.forEach(function (it) {
      var label = el('label', 'crop-cost-field');
      label.appendChild(el('span', null, it[1] + '（元/亩）'));
      var input = el('input');
      input.type = 'number';
      input.min = '0';
      input.step = '0.01';
      input.placeholder = '未填';
      input.dataset.key = it[0];
      fields[it[0]] = input;
      label.appendChild(input);
      grid.appendChild(label);
    });
    box.appendChild(grid);

    var meta = el('div', 'crop-cost-meta');
    [['yieldKgPerMu', '亩产（kg）'], ['pricePerKg', '单价（元/kg）'], ['priceDate', '价格日期']].forEach(function (m) {
      var label = el('label', 'crop-cost-field');
      label.appendChild(el('span', null, m[1]));
      var input = el('input');
      if (m[0] === 'priceDate') { input.type = 'date'; input.value = todayStr(); }
      else { input.type = 'number'; input.min = '0'; input.step = '0.01'; }
      input.dataset.key = m[0];
      fields[m[0]] = input;
      label.appendChild(input);
      meta.appendChild(label);
    });
    box.appendChild(meta);

    var actions = el('div', 'crop-cost-actions');
    var btn = el('button', 'btn btn-primary', '算一算');
    btn.type = 'button';
    actions.appendChild(btn);
    box.appendChild(actions);

    var out = el('div', 'crop-cost-out');
    out.hidden = true;
    box.appendChild(out);

    btn.addEventListener('click', function () {
      var costs = {};
      ITEMS.forEach(function (it) {
        var v = fields[it[0]].value.trim();
        if (v !== '') costs[it[0]] = Number(v);
      });
      var payload = {
        costs: costs,
        yieldKgPerMu: fields.yieldKgPerMu.value ? Number(fields.yieldKgPerMu.value) : 0,
        pricePerKg: fields.pricePerKg.value ? Number(fields.pricePerKg.value) : 0,
        priceDate: fields.priceDate.value
      };
      btn.disabled = true;
      btn.textContent = '计算中…';
      var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 6000) : null;
      fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
        signal: ctrl ? ctrl.signal : undefined
      })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (body) {
          var d = body && body.data ? body.data : body;
          if (!d || d.filledCostPerMu == null) throw new Error('核算接口不可用');
          render(out, d);
        })
        .catch(function (e) {
          out.hidden = false;
          out.innerHTML = '';
          out.appendChild(el('p', 'crop-cost-warn', '算失败：' + (e.message || '网络异常') + '，再试一次'));
        })
        .then(function () {
          if (timer) clearTimeout(timer);
          btn.disabled = false;
          btn.textContent = '算一算';
        });
    });

    root.appendChild(box);
  }

  function render(out, d) {
    out.hidden = false;
    out.innerHTML = '';
    var rows = [
      ['已填成本', d.filledCostPerMu + ' 元/亩'],
      ['收入', d.revenuePerMu + ' 元/亩'],
      ['净收益', d.netProfitPerMu + ' 元/亩'],
      ['保本价', d.breakEvenAvailable ? (d.breakEvenPerJin + ' 元/斤') : '无法计算']
    ];
    var table = el('div', 'crop-cost-summary');
    rows.forEach(function (r) {
      var row = el('div', 'crop-cost-summary-row');
      row.appendChild(el('span', null, r[0]));
      row.appendChild(el('b', null, r[1]));
      table.appendChild(row);
    });
    out.appendChild(table);
    if (d.priceDate) out.appendChild(el('p', 'crop-cost-note', '价格日期：' + d.priceDate));
    if (d.unfilledLabels && d.unfilledLabels.length) {
      out.appendChild(el('p', 'crop-cost-note', '未填：' + d.unfilledLabels.join('、')));
    }
    out.appendChild(el('p', 'crop-cost-note', d.breakEvenNote));
    out.appendChild(el('p', 'crop-cost-note', d.note));
  }

  function init() {
    var host = document.getElementById('crop-cost-host')
      || document.getElementById('disease-result');
    if (!host) return;
    build(host);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.CropCostUI = { build: build, render: render, ITEMS: ITEMS };
})();
