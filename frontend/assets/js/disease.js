/**
 * 病害检查（V4 T13 / V5 T16 / W05）
 *
 * 文字描述 → /api/disease/detect → 识别结果卡：
 *   识别结果：稻瘟病〔中等置信度〕
 *   处置类别：登记用于稻瘟病的药剂类别（只到类别）
 *   安全间隔期：14 天
 *   最早可采收：2026-12-09
 *   [排进日历] [查看登记信息]
 *
 * 三条红线：
 *   1. 不出现商品名、剂量与复配方案 —— 库里只下发 categoryLabel，medicine 字段已从接口移除；
 *   2. 安全间隔期与最早采收日来自登记类别，不由前端拍脑袋；
 *   3. 没有登记类别的病害，明确写「未识别，建议转人工」，不硬凑一个类别。
 */
(function () {
  'use strict';

  var API = '/api/disease/detect';
  var PLAN_API = '/api/disease/plan';
  var TYPE_LABEL = { disease: '病害', pest: '虫害' };
  var CONF_LABEL = { high: '高置信度', medium: '中等置信度', low: '低置信度' };
  var DISCLAIMER = '不提供具体药名、剂量与复配方案；按标签并咨询当地植保站。';

  var form, cropSel, textInput, photoInput, photoBtn, photoName, resultBox;

  function init() {
    form = document.getElementById('disease-form');
    cropSel = document.getElementById('disease-crop');
    textInput = document.getElementById('disease-text');
    photoInput = document.getElementById('disease-photo');
    photoBtn = document.getElementById('disease-photo-btn');
    photoName = document.getElementById('disease-photo-name');
    resultBox = document.getElementById('disease-result');
    if (!form || !resultBox) return;

    form.addEventListener('submit', onSubmit);
    if (photoBtn) photoBtn.addEventListener('click', function () { photoInput.click(); });
    if (photoInput) {
      photoInput.addEventListener('change', function () {
        var f = photoInput.files && photoInput.files[0];
        photoName.textContent = f ? ('已选择：' + f.name) : '';
      });
    }
    var resetBtn = document.getElementById('disease-reset');
    if (resetBtn) resetBtn.addEventListener('click', reset);

    showMessage('在左侧写下症状，点「开始判断」，这里会给出识别结果与处置类别');
  }

  function reset() {
    form.reset();
    if (photoName) photoName.textContent = '';
    showMessage('在左侧写下症状，点「开始判断」，这里会给出识别结果与处置类别');
  }

  /**
   * 从图片里提取颜色特征（T13）。
   *
   * 说明：这里做的是像素颜色统计，不是病害识别模型——
   * 缩到 64×64 后统计褐斑/黄化/白粉的占比，作为"看图"的辅助信号交给后端排序。
   * 之所以不用大模型，是因为当前环境的 openPangu 是纯文本模型，不收图像输入。
   */
  function extractColorFeatures(file, cb) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      try {
        var size = 64;
        var canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, size, size);
        var data = ctx.getImageData(0, 0, size, size).data;
        var brown = 0, yellow = 0, white = 0, green = 0, total = 0;
        for (var i = 0; i < data.length; i += 4) {
          var r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
          if (a < 32) continue;
          total++;
          var max = Math.max(r, g, b), min = Math.min(r, g, b);
          var sat = max === 0 ? 0 : (max - min) / max;
          if (r > 195 && g > 195 && b > 185 && sat < 0.12) white++;
          else if (r > 110 && r < 205 && g > 80 && g < 165 && b < 100 && sat > 0.22) brown++;
          else if (r > 150 && g > 140 && b < 115 && sat > 0.22) yellow++;
          else if (g > 80 && g >= r * 1.03 && g >= b * 1.03) green++;
        }
        if (!total) { cb(null); return; }
        cb({
          brown: Math.round(brown / total * 1000) / 1000,
          yellow: Math.round(yellow / total * 1000) / 1000,
          white: Math.round(white / total * 1000) / 1000,
          green: Math.round(green / total * 1000) / 1000
        });
      } catch (e) {
        cb(null);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = function () { URL.revokeObjectURL(url); cb(null); };
    img.src = url;
  }

  function onSubmit(e) {
    e.preventDefault();
    var q = (textInput.value || '').trim();
    var hasImage = !!(photoInput.files && photoInput.files.length);
    if (!q && !hasImage) {
      showMessage('请先描述症状，或者拍照上传');
      return;
    }
    var file = hasImage ? (photoInput.files && photoInput.files[0]) : null;

    // 有图就先提颜色特征，再带着特征去查；提不出来就只按文字查
    if (file) {
      photoName.textContent = '正在分析图片颜色…';
      extractColorFeatures(file, function (f) { run(f); });
    } else {
      run(null);
    }

    function run(f) {
      var url = API + '?crop=' + encodeURIComponent(cropSel.value || '') +
        '&q=' + encodeURIComponent(q) +
        '&hasImage=' + (hasImage ? '1' : '0');
      if (f) {
        url += '&brown=' + f.brown + '&yellow=' + f.yellow + '&white=' + f.white;
        photoName.textContent = '已选图片：' + file.name + '（褐斑 ' + Math.round(f.brown * 100)
          + '% · 黄化 ' + Math.round(f.yellow * 100) + '% · 白粉 ' + Math.round(f.white * 100) + '%）';
      }

      showLoading();
      var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = setTimeout(function () { if (controller) controller.abort(); }, 20000);

      fetch(url, { method: 'GET', signal: controller ? controller.signal : undefined })
        .then(function (res) {
          clearTimeout(timer);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then(function (data) { render(data); })
        .catch(function (err) {
          clearTimeout(timer);
          var msg = err && err.name === 'AbortError' ? '查询超时' : '查询失败：' + (err.message || '网络异常');
          // 错误态给重试：重新提交同一份描述，用户不用重填
          if (window.UiState) {
            window.UiState.error(resultBox, {
              text: msg,
              hint: '可能是网络不稳或服务繁忙，重试一次通常就好了。',
              onRetry: function () {
                var f2 = document.getElementById('disease-form');
                if (f2 && f2.requestSubmit) f2.requestSubmit();
              }
            });
          } else {
            showMessage(msg);
          }
        });
    }
  }

  function showLoading() {
    if (window.UiState) {
      window.UiState.loading(resultBox, '正在比对病害库…');
    } else {
      resultBox.innerHTML = '<div class="disease-empty">正在比对病害库…</div>';
    }
  }

  function showMessage(text) {
    if (window.UiState) {
      window.UiState.empty(resultBox, {
        icon: '🔍',
        text: text,
        hint: '补充部位（叶背/茎基）、颜色变化、有没有霉层或虫体，命中率会高很多。'
      });
      return;
    }
    resultBox.innerHTML = '';
    var d = el('div', 'disease-empty', text);
    resultBox.appendChild(d);
  }

  function render(data) {
    resultBox.innerHTML = '';
    if (data.note) {
      resultBox.appendChild(el('div', 'disease-note', data.note));
    }
    var matches = data.matches || [];
    // T16：没命中就明确说"没匹配到"，并给转人工入口，不硬凑 Top3
    if (data.needHuman) {
      renderNeedHuman(data.humanHint || data.note, data.query);
      return;
    }
    if (!matches.length) {
      showMessage('没有匹配到已知病害，建议补充症状细节（部位、颜色、有没有霉层或虫体）');
      return;
    }
    matches.forEach(function (m, i) { resultBox.appendChild(renderCard(m, i)); });
  }

  /* ------------------------------ 结果卡 ------------------------------ */

  function renderCard(m, index) {
    var covered = isCovered(m);
    var card = el('article', 'dz-card' + (covered ? '' : ' dz-card--uncovered'));
    card.setAttribute('data-disease-id', m.id || '');

    /* 头：识别结果 + 置信度 */
    var head = el('div', 'dz-head');
    var titleWrap = el('div', 'dz-title-wrap');
    titleWrap.appendChild(el('span', 'dz-eyebrow', '识别结果'));
    var h3 = el('h3', 'dz-name', m.displayName || m.name || '');
    titleWrap.appendChild(h3);
    head.appendChild(titleWrap);

    var level = m.confidenceLevel || guessLevel(m.confidence);
    var conf = el('span', 'dz-conf dz-conf--' + level, m.confidenceLabel || CONF_LABEL[level] || '置信度');
    conf.title = '按症状命中度与病名命中综合分档，不是确诊';
    head.appendChild(conf);
    card.appendChild(head);

    /* 副行：匹配度 + 类型（匹配度必须和"凭什么"一起出现） */
    var meta = el('div', 'dz-meta');
    if (m.matchRate != null) meta.appendChild(el('span', 'dz-rate', '匹配度 ' + m.matchRate + '%'));
    meta.appendChild(el('span', 'dz-type', TYPE_LABEL[m.type] || '病害'));
    if (index > 0) meta.appendChild(el('span', 'dz-rank', '候选 ' + (index + 1)));
    card.appendChild(meta);

    if (m.evidence && m.evidence.length) {
      var ev = el('div', 'disease-evidence dz-evidence');
      ev.appendChild(el('span', 'disease-evidence-title', '判断依据'));
      m.evidence.forEach(function (t) {
        ev.appendChild(el('span', 'disease-evidence-chip', t));
      });
      card.appendChild(ev);
    }

    /* 主体：处置类别 / 安全间隔期 / 最早可采收 */
    card.appendChild(renderFacts(m, covered));

    /* 操作：排进日历 / 查看登记信息 */
    var actions = el('div', 'dz-actions');
    if (covered) {
      var planBtn = el('button', 'btn btn-primary dz-plan-btn', '排进日历');
      planBtn.type = 'button';
      actions.appendChild(planBtn);

      var regBtn = el('button', 'btn btn-ghost dz-reg-btn', '查看登记信息');
      regBtn.type = 'button';
      actions.appendChild(regBtn);
    } else {
      var humanBtn = el('button', 'btn btn-primary dz-human-btn2', '转人工');
      humanBtn.type = 'button';
      actions.appendChild(humanBtn);
      humanBtn.addEventListener('click', function () { goHuman(m.name); });
    }
    card.appendChild(actions);

    var planOut = el('div', 'dz-plan-out');
    planOut.hidden = true;
    card.appendChild(planOut);

    if (covered) {
      var plan = actions.querySelector('.dz-plan-btn');
      var reg = actions.querySelector('.dz-reg-btn');
      plan.addEventListener('click', function () { addToCalendar(m, plan, planOut); });
      reg.addEventListener('click', function () { openRegistration(m); });
    }

    /* 免责提示：卡上必须常驻，不能只在页脚写一次 */
    card.appendChild(el('p', 'dz-disclaimer', DISCLAIMER));

    /* 长内容收起，卡片保持"一眼能读完" */
    var det = el('details', 'dz-more');
    det.appendChild(el('summary', null, '更多：典型症状 · 怎么处理 · 下次预防'));
    ['典型症状', '怎么处理', '下次预防'].forEach(function (label, i) {
      var key = ['symptoms', 'treatment', 'prevention'][i];
      det.appendChild(section(label, m[key]));
    });
    if (m.conditions) det.appendChild(el('p', 'dz-cond', '发生条件：' + m.conditions));
    if (m.scope || m.source) {
      det.appendChild(el('p', 'disease-source',
        [m.scope ? '适用范围：' + m.scope : '', m.source ? '来源：' + m.source : ''].filter(Boolean).join(' · ')));
    }
    card.appendChild(det);
    return card;
  }

  function isCovered(m) {
    return m.covered !== false && m.covered !== 'false' && !!m.categoryLabel;
  }

  function guessLevel(score) {
    if (score >= 0.7) return 'high';
    if (score >= 0.45) return 'medium';
    return 'low';
  }

  /** 三行事实：处置类别 / 安全间隔期 / 最早可采收。未覆盖时只写"未识别 + 转人工" */
  function renderFacts(m, covered) {
    var dl = el('dl', 'dz-facts');

    if (!covered) {
      var reg = m.registration || {};
      addFact(dl, '处置类别', '未识别，建议转人工', 'warning');
      var why = reg.reason
        || '这个病害还没有核对过登记药剂类别，不猜；请让农技人员确认要不要用药、用哪一类';
      addFact(dl, '原因', why, 'muted');
      return dl;
    }

    addFact(dl, '处置类别', m.categoryLabel, 'normal');

    var interval = m.safetyInterval != null ? m.safetyInterval : (m.registration && m.registration.intervalDays);
    addFact(dl, '安全间隔期',
      interval > 0 ? interval + ' 天' : '无（非农药处置）',
      interval > 0 ? 'normal' : 'muted',
      interval > 0 ? ((m.registration && m.registration.intervalNote) || '') : '生理性病害，喷钙后即可采收');

    if (m.earliestHarvest) {
      addFact(dl, '最早可采收', m.earliestHarvest, 'strong', '按今天施药、安全间隔 ' + interval + ' 天推算');
    }
    return dl;
  }

  function addFact(dl, key, value, tone, note) {
    var row = el('div', 'dz-fact' + (tone ? ' dz-fact--' + tone : ''));
    row.appendChild(el('dt', 'dz-fact-k', key));
    var dd = el('dd', 'dz-fact-v', value);
    if (note) dd.appendChild(el('span', 'dz-fact-note', note));
    row.appendChild(dd);
    dl.appendChild(row);
  }

  /* ------------------------- 排进日历（打药节点） ------------------------- */

  function todayStr() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  /** 找这块作物最近一条记录：拿播期和原计划采收日，用来判断采收要不要后移 */
  function findCropRecord(name) {
    if (!window.MyCropsStore || !name) return null;
    var list = window.MyCropsStore.list() || [];
    var hit = null;
    list.forEach(function (r) {
      var rn = r.cropName || '';
      var same = rn === name || (rn && (rn.indexOf(name) >= 0 || name.indexOf(rn) >= 0));
      if (!same) return;
      if (!hit || String(r.sownDate || '') > String(hit.sownDate || '')) hit = r;
    });
    return hit;
  }

  /**
   * F02 增量：尽力取诊断日之后 5 天的天气，供后端打分选最佳打药日。
   * 取不到（无坐标 / 网络失败 / 超时）就返回 null —— 后端老逻辑照常按诊断日排药，
   * 绝不让"锦上添花"的天气功能挡住核心的排期闭环。
   */
  function buildForecast(rec, fromDate) {
    var lat = (rec && rec.lat != null) ? rec.lat
      : (window.__markerLatLon && window.__markerLatLon.lat);
    var lon = (rec && rec.lon != null) ? rec.lon
      : (window.__markerLatLon && window.__markerLatLon.lon);
    if (lat == null || lon == null) return Promise.resolve(null);
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 4500) : null;
    var url = '/api/weather?latitude=' + encodeURIComponent(lat)
      + '&longitude=' + encodeURIComponent(lon)
      + '&daily=precipitation_sum,wind_speed_10m_max,temperature_2m_max,temperature_2m_min';
    return fetch(url, ctrl ? { signal: ctrl.signal, credentials: 'same-origin' } : { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (w) {
        var d = w && w.daily;
        if (!d || !Array.isArray(d.time)) return null;
        var start = fromDate || todayStr();
        var out = [];
        for (var i = 0; i < d.time.length && out.length < 5; i++) {
          if (d.time[i] < start) continue;
          var tmax = Number(d.temperature_2m_max && d.temperature_2m_max[i]);
          var tmin = Number(d.temperature_2m_min && d.temperature_2m_min[i]);
          var tavg = (isFinite(tmax) && isFinite(tmin)) ? (tmax + tmin) / 2
            : (isFinite(tmax) ? tmax : NaN);
          out.push({
            date: d.time[i],
            rainMm: Number(d.precipitation_sum && d.precipitation_sum[i]) || 0,
            windMs: Number(d.wind_speed_10m_max && d.wind_speed_10m_max[i]) || 0,
            tempC: isFinite(tavg) ? tavg : null
          });
        }
        return out.length ? out : null;
      })
      .catch(function () { return null; })
      .then(function (v) { if (timer) clearTimeout(timer); return v; });
  }

  function addToCalendar(m, btn, out) {
    var cropName = (cropSel && cropSel.value) || (m.registration && m.registration.crop) || '';
    if (!cropName) {
      out.hidden = false;
      out.innerHTML = '';
      out.appendChild(el('p', 'dz-plan-warn', '先在左侧选作物，才能排进对应作物的日历'));
      return;
    }
    if (!window.SprayPlanStore) {
      out.hidden = false;
      out.innerHTML = '';
      out.appendChild(el('p', 'dz-plan-warn', '排期组件未加载，刷新一次再试'));
      return;
    }

    var rec = findCropRecord(cropName);
    var payload = { diseaseId: m.id, sprayDate: todayStr() };
    if (rec && rec.harvestDate) {
      payload.harvestDate = rec.harvestDate;
      // F02 增量：把所有原计划采收日一并交给后端核对后移（老字段 harvestDate 仍保留）
      payload.harvestDates = [rec.harvestDate];
    }

    btn.disabled = true;
    var old = btn.textContent;
    btn.textContent = '正在排期…';
    out.hidden = false;
    out.innerHTML = '';
    out.appendChild(el('p', 'dz-plan-warn', '正在按登记类别计算安全间隔…'));

    // F02 增量：先尽力取天气（失败就跳过），再按分析结果排期
    buildForecast(rec, payload.sprayDate).then(function (forecast) {
      if (forecast) payload.forecast = forecast;
      return fetch(PLAN_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload)
      });
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (body) {
        // 排期接口直接返回数据本体（没有 {code,data} 包装）；两种形状都兼容
        var p = body && body.data ? body.data : body;
        if (!p || !p.sprayDate || !p.earliestHarvest) throw new Error('排期接口不可用');
        var plan = window.SprayPlanStore.add({
          cropId: (rec && rec.cropId) || '',
          cropName: cropName,
          disease: m.displayName || m.name,
          diseaseId: m.id,
          categoryLabel: m.categoryLabel,
          intervalDays: p.safetyIntervalDays,
          sprayDate: p.sprayDate,
          earliestHarvest: p.earliestHarvest,
          originalHarvest: p.harvestDate,
          shiftDays: p.harvestShiftDays
        });
        btn.textContent = '已排进日历';
        btn.classList.add('on');
        renderPlanConfirm(out, p, plan, cropName, rec);
      })
      .catch(function (err) {
        btn.disabled = false;
        btn.textContent = old;
        out.innerHTML = '';
        out.appendChild(el('p', 'dz-plan-warn', '排期失败：' + (err.message || '网络异常') + '，再点一次试试'));
      });
  }

  function renderPlanConfirm(out, p, plan, cropName, rec) {
    out.innerHTML = '';
    var box = el('div', 'dz-plan-confirm');

    var title = el('p', 'dz-plan-title');
    title.appendChild(el('strong', null, '✓ 已排进「' + cropName + '」的日历'));
    box.appendChild(title);

    var line = el('p', 'dz-plan-line');
    line.textContent = '打药 ' + p.sprayDate + ' · 最早可采收 ' + p.earliestHarvest
      + '（安全间隔 ' + p.safetyIntervalDays + ' 天）';
    box.appendChild(line);

    // F02 增量：天气打分选日说明（只在后端真的按天气改了打药日时显示）
    if (p.weatherPick && p.weatherPick.date && p.weatherPick.date !== (p.weatherPick.fallbackDate || '')) {
      var wp = el('p', 'dz-plan-shift');
      wp.textContent = '已按未来天气选最佳打药日：' + p.weatherPick.date
        + '（' + (p.weatherPick.reasons || []).join('、') + '，' + p.weatherPick.score + '/100 分）';
      box.appendChild(wp);
    }

    if (p.harvestShifted) {
      var shift = el('p', 'dz-plan-shift');
      shift.textContent = '采收日后移 ' + p.harvestShiftDays + ' 天：'
        + p.harvestDate + ' → ' + p.earliestHarvest;
      box.appendChild(shift);
    }
    // F02 增量：多采收节点后移，逐条列出（覆盖规划书"多采收节点都检查"）
    if (p.harvestShifts && Array.isArray(p.harvestShifts.shifts) && p.harvestShifts.shifts.length > 1) {
      p.harvestShifts.shifts.forEach(function (s) {
        var one = el('p', 'dz-plan-shift');
        one.textContent = '采收节点后移 ' + s.days + ' 天：' + s.originalDate + ' → ' + s.newDate;
        box.appendChild(one);
      });
    }

    var go = el('button', 'btn btn-ghost dz-plan-go', '查看时间线');
    go.type = 'button';
    go.addEventListener('click', function () { location.href = timelineHref(cropName, rec); });
    box.appendChild(go);

    out.appendChild(box);
    if (window.showToast) window.showToast('已生成打药节点：' + plan.sprayDate, 'success');
  }

  function timelineHref(cropName, rec) {
    var params = new URLSearchParams();
    var crop = (rec && (rec.cropId || rec.cropName)) || cropName;
    params.set('crop', crop);
    if (cropName) params.set('cropName', cropName);
    if (rec && rec.sownDate) params.set('sowDate', rec.sownDate);
    if (rec && rec.lat != null) params.set('lat', rec.lat);
    if (rec && rec.lon != null) params.set('lon', rec.lon);
    return 'timeline.html?' + params.toString();
  }

  /* ---------------------------- 查看登记信息 ---------------------------- */

  function openRegistration(m) {
    var reg = m.registration || {};
    var items = [];
    var name = m.displayName || m.name;

    if (reg.crop) {
      items.push({ label: '登记作物', value: reg.crop, confidence: 'high',
        source: reg.source || '农药登记查询', method: '按登记作物 + 防治对象检索', resolution: '作物级' });
    }
    if (reg.target) {
      items.push({ label: '防治对象', value: reg.target, confidence: 'high',
        source: reg.source || '农药登记查询', method: '与病害库名称对齐', resolution: '病害级' });
    }
    if (m.categoryLabel) {
      items.push({ label: '药剂类别', value: m.categoryLabel, confidence: 'high',
        source: reg.source || '农药登记查询', method: '按有效成分归入化学/作用方式类别',
        resolution: '类别级（不含商品名、剂量、复配）', extra: reg.intervalNote || '' });
    }
    if (m.safetyInterval != null) {
      items.push({ label: '安全间隔期', value: String(m.safetyInterval), unit: '天', confidence: 'medium',
        source: '登记标签', method: '同类药剂标签中的常见值', resolution: '按天',
        extra: reg.intervalNote || '实际以所购药剂标签为准' });
    }
    if (m.earliestHarvest) {
      items.push({ label: '最早可采收', value: m.earliestHarvest, confidence: 'medium',
        source: '按今天施药推算', method: '施药日 + 安全间隔期', resolution: '按天' });
    }
    if (reg.reason) {
      items.push({ label: '为什么没给类别', value: reg.reason, confidence: 'none', source: '登记查询结论' });
    }

    var footer = '登记信息只到药剂类别：不给商品名、剂量与复配方案。买药时按标签登记作物与防治对象核对，'
      + '拿不准就问当地植保站。';

    if (window.EvidenceDrawer && window.EvidenceDrawer.openItems) {
      window.EvidenceDrawer.openItems('登记信息：' + name, items, footer);
      return;
    }
    // 抽屉组件没加载时的兜底：把关键信息直接念出来，不给空白
    var text = items.map(function (it) { return it.label + '：' + it.value + (it.unit ? ' ' + it.unit : ''); }).join('；');
    if (window.showToast) window.showToast(text, 'info');
  }

  /**
   * 未匹配 / 未覆盖时的转人工入口（T16 / W05）。
   * 不在病害页重复造一个工单表单：切到「反馈」板块，用现有新建咨询表单，
   * 把作物与症状描述带过去，用户只需补一句就能提交。
   */
  function renderNeedHuman(hint, desc) {
    var text = hint || '未识别，建议转人工：没有匹配到已知病害，让农技人员看一眼';
    if (window.UiState) {
      window.UiState.empty(resultBox, {
        icon: '🌾',
        text: text,
        actionText: '转人工',
        onAction: function () { goHuman(desc); }
      });
    } else {
      resultBox.innerHTML = '';
      resultBox.appendChild(el('div', 'disease-empty', text));
    }
    var btn = el('button', 'btn btn-ghost disease-human-btn', '把这段描述转给反馈');
    btn.type = 'button';
    btn.addEventListener('click', function () { goHuman(desc); });
    resultBox.appendChild(btn);
  }

  function goHuman(desc) {
    try {
      if (window.Sidebar && window.Sidebar.switchModule) window.Sidebar.switchModule('service');
      var newBtn = document.getElementById('service-new-btn');
      if (newBtn) newBtn.click();
      var subject = document.getElementById('service-subject');
      var content = document.getElementById('service-content');
      var category = document.getElementById('service-category');
      if (subject) subject.value = '病害问诊未识别，请帮忙判断';
      if (content) {
        content.value = '作物：' + ((cropSel && cropSel.value) || '未填')
          + '\n症状描述：' + (desc || (textInput && textInput.value) || '');
      }
      if (category) category.value = '病虫害';
      if (content) content.focus();
    } catch (e) {
      showMessage('打开反馈面板失败，请在左侧「反馈」里新建咨询并粘贴描述');
    }
  }

  /* ------------------------------ 小工具 ------------------------------ */

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function section(title, items) {
    var box = el('div', 'disease-section');
    box.appendChild(el('div', 'disease-section-title', title));
    var list = el('div', 'disease-list');
    (items || []).forEach(function (t) { list.appendChild(el('div', null, t)); });
    box.appendChild(list);
    return box;
  }

  if (typeof window !== 'undefined') {
    window.Disease = { init: init, renderCard: renderCard, addToCalendar: addToCalendar, DISCLAIMER: DISCLAIMER };
    if (document.readyState !== 'loading') { init(); }
    else { document.addEventListener('DOMContentLoaded', init); }
  }
})();
