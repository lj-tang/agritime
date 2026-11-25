/**
 * 病害检查（V4 T13 / V5 T16）
 * 文字描述 → /api/disease/detect → 命中的病害 + 判断依据 + 用药安全。
 * 图片只做颜色特征辅助排序，不承诺识别率；没命中时给转人工入口，不硬凑 Top3。
 */
(function () {
  var API = '/api/disease/detect';
  var TYPE_LABEL = { disease: '病害', pest: '虫害' };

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
    photoBtn.addEventListener('click', function () { photoInput.click(); });
    photoInput.addEventListener('change', function () {
      var f = photoInput.files && photoInput.files[0];
      photoName.textContent = f ? ('已选择：' + f.name) : '';
    });
    document.getElementById('disease-reset').addEventListener('click', reset);

    // 进来先给一个引导态，别让右侧结果区空着
    showMessage('在左侧写下症状，点「开始判断」，这里会给出最可能的三条判断和应对策略');
  }

  function reset() {
    form.reset();
    photoName.textContent = '';
    showMessage('在左侧写下症状，点「开始判断」，这里会给出最可能的三条判断和应对策略');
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
    return;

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
              var form = document.getElementById('disease-form');
              if (form && form.requestSubmit) form.requestSubmit();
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
    var d = document.createElement('div');
    d.className = 'disease-empty';
    d.textContent = text;
    resultBox.appendChild(d);
  }

  function render(data) {
    resultBox.innerHTML = '';
    if (data.note) {
      var note = document.createElement('div');
      note.className = 'disease-note';
      note.textContent = data.note;
      resultBox.appendChild(note);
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

  function renderCard(m, index) {
    var card = document.createElement('div');
    card.className = 'disease-card';

    var head = document.createElement('div');
    head.className = 'disease-card-head';
    // 匹配度 = 该病害的典型症状被描述覆盖的比例，和下面的"判断依据"成对出现，
    // 不再是孤零零一个 44% 让人猜
    var rate = m.matchRate != null ? m.matchRate : Math.round((m.confidence || 0) * 100);
    head.innerHTML =
      '<span class="disease-rank">' + (index + 1) + '</span>' +
      '<span class="disease-name"></span>' +
      '<span class="disease-type disease-type--' + (m.type === 'pest' ? 'pest' : 'disease') + '">' +
      (TYPE_LABEL[m.type] || '病害') + '</span>' +
      '<span class="disease-conf">匹配度 ' + rate + '%</span>';
    head.querySelector('.disease-name').textContent = m.name;
    card.appendChild(head);

    var bar = document.createElement('div');
    bar.className = 'disease-bar';
    var fill = document.createElement('div');
    fill.className = 'disease-bar-fill';
    fill.style.width = Math.max(4, rate) + '%';
    bar.appendChild(fill);
    card.appendChild(bar);

    if (m.evidence && m.evidence.length) {
      var ev = document.createElement('div');
      ev.className = 'disease-evidence';
      var evTitle = document.createElement('div');
      evTitle.className = 'disease-evidence-title';
      evTitle.textContent = '判断依据';
      ev.appendChild(evTitle);
      m.evidence.forEach(function (t) {
        var chip = document.createElement('span');
        chip.className = 'disease-evidence-chip';
        chip.textContent = t;
        ev.appendChild(chip);
      });
      card.appendChild(ev);
    }

    if (m.conditions) {
      var cond = document.createElement('p');
      cond.className = 'disease-cond';
      cond.textContent = '发生条件：' + m.conditions;
      card.appendChild(cond);
    }

    card.appendChild(section('典型症状', m.symptoms));
    card.appendChild(section('怎么处理', m.treatment));
    card.appendChild(section('可用药剂', m.medicine, true));

    // T16：用药必须能查到安全间隔期，否则"打完就采"会出事
    if (m.safetyInterval != null || m.safetyNote) {
      var safety = document.createElement('div');
      safety.className = 'disease-safety';
      var sTitle = document.createElement('div');
      sTitle.className = 'disease-safety-title';
      sTitle.textContent = m.safetyInterval != null
        ? '安全间隔期 ' + m.safetyInterval + ' 天'
        : '用药安全';
      safety.appendChild(sTitle);
      if (m.safetyNote) {
        var sNote = document.createElement('p');
        sNote.className = 'disease-safety-note';
        sNote.textContent = m.safetyNote;
        safety.appendChild(sNote);
      }
      card.appendChild(safety);
    }

    // F02：诊断之后要能落到日历上——打药日、安全间隔、采收最早什么时候
    if (m.safetyInterval != null) {
      card.appendChild(renderSprayPlan(m));
    }

    card.appendChild(section('下次预防', m.prevention));

    if (m.scope || m.source) {
      var src = document.createElement('p');
      src.className = 'disease-source';
      src.textContent = [m.scope ? '适用范围：' + m.scope : '', m.source ? '来源：' + m.source : '']
        .filter(Boolean).join(' · ');
      card.appendChild(src);
    }

    return card;
  }

  /** 今天（本地时区）的 yyyy-MM-dd */
  function todayStr() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  /**
   * 打药与采收（F02）：调 /api/disease/plan 算最早采收日，并可一键加入提醒。
   * 不给药名剂量 —— 这块只回答「什么时候打、什么时候能采」。
   */
  function renderSprayPlan(m) {
    var box = document.createElement('div');
    box.className = 'disease-plan';

    var title = document.createElement('div');
    title.className = 'disease-plan-title';
    title.textContent = '打药与采收';
    box.appendChild(title);

    var row = document.createElement('div');
    row.className = 'disease-plan-row';

    var sprayLabel = document.createElement('label');
    sprayLabel.textContent = '打药日期';
    var sprayInput = document.createElement('input');
    sprayInput.type = 'date';
    sprayInput.value = todayStr();
    sprayLabel.appendChild(sprayInput);
    row.appendChild(sprayLabel);

    var harvestLabel = document.createElement('label');
    harvestLabel.textContent = '原计划采收（选填）';
    var harvestInput = document.createElement('input');
    harvestInput.type = 'date';
    harvestLabel.appendChild(harvestInput);
    row.appendChild(harvestLabel);
    box.appendChild(row);

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary disease-plan-btn';
    btn.textContent = '算安全间隔';
    box.appendChild(btn);

    var out = document.createElement('div');
    out.className = 'disease-plan-out';
    box.appendChild(out);

    function run() {
      var payload = { diseaseId: m.id, sprayDate: sprayInput.value || todayStr() };
      if (harvestInput.value) payload.harvestDate = harvestInput.value;
      out.textContent = '正在计算…';
      fetch('/api/disease/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload)
      })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (body) {
          if (!body || body.code !== 0 || !body.data) {
            out.textContent = '排期接口不可用，请稍后再试';
            return;
          }
          renderPlanResult(out, body.data);
        })
        .catch(function () { out.textContent = '排期失败，请检查网络'; });
    }

    btn.addEventListener('click', run);
    return box;
  }

  function renderPlanResult(out, p) {
    out.innerHTML = '';

    var head = document.createElement('div');
    head.className = 'disease-plan-head';
    head.innerHTML = '<strong>打药 ' + p.sprayDate + '</strong>'
      + ' → 最早 <strong>' + p.earliestHarvest + '</strong> 才能采收'
      + '（安全间隔 ' + p.safetyIntervalDays + ' 天）';
    out.appendChild(head);

    (p.warnings || []).forEach(function (w) {
      var line = document.createElement('p');
      line.className = 'disease-plan-warn';
      line.textContent = w;
      out.appendChild(line);
    });

    if (p.harvestShifted) {
      var shift = document.createElement('p');
      shift.className = 'disease-plan-shift';
      shift.textContent = '采收需要后移 ' + p.harvestShiftDays + ' 天：'
        + p.harvestDate + ' → ' + p.earliestHarvest;
      out.appendChild(shift);
    }

    var addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn btn-ghost';
    addBtn.textContent = '把这两天加入提醒';
    addBtn.addEventListener('click', function () {
      if (!window.ReminderCenter) { addBtn.textContent = '提醒组件未加载'; return; }
      (p.reminders || []).forEach(function (r) {
        window.ReminderCenter.add({
          id: 'spray-' + p.diseaseId + '-' + r.date,
          type: r.type === 'harvest' ? 'window' : 'disease',
          level: r.type === 'harvest' ? 'medium' : 'high',
          title: r.title,
          detail: r.note,
          advice: r.note,
          date: r.date,
          source: 'manual'
        });
      });
      addBtn.textContent = '已加入提醒';
      addBtn.disabled = true;
    });
    out.appendChild(addBtn);

    if (p.notes && p.notes.length) {
      var det = document.createElement('details');
      det.className = 'disease-plan-notes';
      var sum = document.createElement('summary');
      sum.textContent = '用药注意事项';
      det.appendChild(sum);
      var ul = document.createElement('ul');
      p.notes.forEach(function (n) {
        var li = document.createElement('li');
        li.textContent = n;
        ul.appendChild(li);
      });
      det.appendChild(ul);
      out.appendChild(det);
    }
  }

  /**
   * 未匹配到时的转人工入口（T16）。
   * 不在病害页重复造一个工单表单：切到「反馈」板块，用现有新建咨询表单，
   * 把作物与症状描述带过去，用户只需补一句就能提交。
   */
  function renderNeedHuman(hint, desc) {
    var text = hint || '没有匹配到已知病害，可以转人工让农技人员判断';
    if (window.UiState) {
      window.UiState.empty(resultBox, {
        icon: '🌾',
        text: text,
        actionText: '转人工',
        onAction: function () { goHuman(desc); }
      });
    } else {
      resultBox.innerHTML = '<div class="disease-empty">' + text + '</div>';
    }
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-ghost disease-human-btn';
    btn.textContent = '把这段描述转给反馈';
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
      if (subject) subject.value = '病害问诊未匹配，请帮忙判断';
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

  function section(title, items, pill) {
    var box = document.createElement('div');
    box.className = 'disease-section';
    var h = document.createElement('div');
    h.className = 'disease-section-title';
    h.textContent = title;
    box.appendChild(h);

    var list = document.createElement('div');
    list.className = pill ? 'disease-pills' : 'disease-list';
    (items || []).forEach(function (t) {
      var el = document.createElement(pill ? 'span' : 'div');
      if (pill) el.className = 'disease-pill';
      el.textContent = t;
      list.appendChild(el);
    });
    box.appendChild(list);
    return box;
  }

  if (typeof window !== 'undefined') {
    window.Disease = { init: init };
    if (document.readyState !== 'loading') { init(); }
    else { document.addEventListener('DOMContentLoaded', init); }
  }
})();
