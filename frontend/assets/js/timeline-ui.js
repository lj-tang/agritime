/**
 * 知农时 · 时间线节点 UI（W03）
 *
 * 节点四段式卡片：
 *   ① 做什么 —— 操作名 + 日期 + 人工投入（人数/时长/工具）
 *   ② 为什么 —— 判定依据（why / reasons），每个节点都必须有
 *   ③ 天气/水质支持 —— 一句话支持理由，可信度标签紧跟其后
 *   ④ 备选    —— 改期建议 + [改期] [完成]
 *
 * 页面专属 helper（noteRow / nodeIcon / renderWeather / 改期编辑器 / 提醒）仍在
 * timeline.html 内，经 ctx 传进来 —— 本文件不复制业务逻辑，只负责四段式结构。
 */
(function () {
  'use strict';

  /** F06：工时说人话——4 小时≈半天，8 小时≈一天，其余保留"约 N 小时" */
  function hoursPhrase(hours) {
    var h = Number(hours);
    if (!isFinite(h) || h <= 0) return '';
    if (h <= 2) return '约 ' + h + ' 小时';
    if (h <= 4) return '半天';
    if (h <= 8) return '约 1 天';
    return '约 ' + Math.round(h / 8 * 10) / 10 + ' 天';
  }

  /* ---- 节点完成状态：localStorage 按 作物|播期|节点|日期 记，换季自动失效 ---- */
  function doneStore() {
    try { return JSON.parse(localStorage.getItem('agritime.nodeDone') || '{}') || {}; }
    catch (e) { return {}; }
  }
  function saveDoneStore(store) {
    try { localStorage.setItem('agritime.nodeDone', JSON.stringify(store)); } catch (e) { /* 隐私模式忽略 */ }
  }
  function isDone(key) { return !!doneStore()[key]; }
  function toggleDone(key) {
    var store = doneStore();
    if (store[key]) delete store[key]; else store[key] = true;
    saveDoneStore(store);
    return !!store[key];
  }

  function renderNode(node, index, ctx) {
    var doc = document;
    var wrap = doc.createElement('div');
    var seasonal = node.precision === 'season';
    // W05：病害识别「排进日历」带过来的节点，不参与改期推演，单独标出来源
    var isSpray = node.source === 'spray-plan';
    wrap.className = 'tl-node '
      + (seasonal ? 'seasonal' : (node.certainty === 'predicted' ? 'predicted' : 'certain'))
      + ' status-' + (node.status || 'green')
      + (isSpray ? ' tl-spray' : '');

    var dot = doc.createElement('span');
    dot.className = 'tl-dot';
    wrap.appendChild(dot);

    var card = doc.createElement('div');
    card.className = 'tl-card';
    card.addEventListener('click', function () { card.classList.toggle('open'); });

    var doneKey = ctx.doneKeyFor ? ctx.doneKeyFor(node) : ((node.nodeId || index) + '|' + (node.date || ''));
    var alreadyDone = isDone(doneKey);
    if (alreadyDone) card.classList.add('tl-done');

    /* ---- ① 做什么：操作名 + 日期 + 状态徽标 ---- */
    var action = doc.createElement('div');
    action.className = 'tl-action';
    var name = doc.createElement('span');
    name.className = 'name';
    name.textContent = node.name || '';
    var date = doc.createElement('span');
    date.className = 'date';
    date.textContent = node.date || '';
    action.appendChild(name);
    action.appendChild(date);

    if (isSpray) {
      var spBadge = doc.createElement('span');
      spBadge.className = 'tl-spray-badge';
      spBadge.textContent = '病害排药';
      action.appendChild(spBadge);
    }

    if (node.manualReschedule) {
      var rbadge = doc.createElement('span');
      rbadge.className = 'tl-reschedule-badge';
      rbadge.textContent = '已改期 · 原 ' + (node.originalDate || '');
      action.appendChild(rbadge);
    } else if (node.rescheduled) {
      var sbadge = doc.createElement('span');
      sbadge.className = 'tl-shift-badge';
      sbadge.textContent = '顺延';
      action.appendChild(sbadge);
    }
    if (alreadyDone) {
      var doneBadge = doc.createElement('span');
      doneBadge.className = 'tl-done-badge';
      doneBadge.textContent = '✓ 已完成';
      action.appendChild(doneBadge);
    }
    card.appendChild(action);

    var secWhat = doc.createElement('span');
    secWhat.className = 'tl-sec-label';
    secWhat.textContent = '做什么';
    card.appendChild(secWhat);

    var decision = doc.createElement('div');
    decision.className = 'tl-decision';
    decision.textContent = node.copy || '';
    card.appendChild(decision);

    /* 人工投入：人多不多、要干多久、带什么工具，出发前一眼看清 */
    if (node.labor && (node.labor.people || node.labor.hours || (node.labor.tools || []).length)) {
      var labor = doc.createElement('div');
      labor.className = 'tl-labor';
      var bits = [];
      if (node.labor.people) bits.push(node.labor.people + ' 人');
      if (node.labor.hours) bits.push(hoursPhrase(node.labor.hours));
      labor.textContent = '人工 · ' + bits.join(' · ')
        + ((node.labor.tools || []).length ? ' · 工具：' + node.labor.tools.join('、') : '');
      card.appendChild(labor);
    }

    /* ---- ② 为什么：判定依据，紧跟在做什么后面 ---- */
    var secWhy = doc.createElement('span');
    secWhy.className = 'tl-sec-label';
    secWhy.textContent = '为什么';
    card.appendChild(secWhy);

    var why = doc.createElement('div');
    why.className = 'tl-why';
    why.textContent = node.why || (node.reasons && node.reasons[0]) || '按农事规程排定';
    card.appendChild(why);
    if (node.reasons && node.reasons.length > 1) {
      var ul = doc.createElement('ul');
      ul.className = 'tl-reasons';
      node.reasons.slice(1).forEach(function (r) {
        var li = doc.createElement('li'); li.textContent = r; ul.appendChild(li);
      });
      card.appendChild(ul);
    }

    /* ---- ③ 天气/水质支持：一句话理由 + 可信度标签紧跟其后 ---- */
    var secWeather = doc.createElement('span');
    secWeather.className = 'tl-sec-label';
    secWeather.textContent = '天气/水质支持';
    card.appendChild(secWeather);

    if (node.support) {
      var supportRow = doc.createElement('div');
      supportRow.className = 'tl-support-row';
      var sup = doc.createElement('span');
      sup.className = 'tl-support';
      sup.textContent = node.support;
      supportRow.appendChild(sup);
      /* 可信度标签必须紧跟 support：用户先看结论、再看这话有多可信 */
      if (node.confidenceTag) {
        var tag = doc.createElement('span');
        tag.className = 'tl-conf-tag'
          + (node.confidenceTag === '短期预报' ? ' forecast' : ' normal');
        tag.textContent = node.confidenceTag;
        supportRow.appendChild(tag);
      }
      card.appendChild(supportRow);
    }
    /* 病害排药节点不带天气预报：说明它是按安全间隔倒推的，别让用户以为看过天气 */
    if (!isSpray) ctx.renderWeather(card, node);

    /* 节气注记：说明这活儿为什么排在这个节气前后 */
    if (node.solarTerm) {
      var termNote = ctx.noteRow('tl-term');
      termNote.appendChild(ctx.svgIcon('term'));
      var tt = doc.createElement('span');
      tt.textContent = '节气 · ' + node.solarTerm + (node.solarTermTip ? '：' + node.solarTermTip : '');
      termNote.appendChild(tt);
      card.appendChild(termNote);
    }

    /* T04：未来第 5 天起标注天气为预报值 */
    if (node.forecastNote) {
      var fn = doc.createElement('span');
      fn.className = 'tl-forecast-note';
      fn.textContent = '天气为预测数据，仅供参考';
      card.appendChild(fn);
    }
    /* 远期节点：只说时段气候，不给具体某天的结论 */
    if (seasonal) {
      var chip = doc.createElement('span');
      chip.className = 'tl-season-chip';
      chip.textContent = '远期计划 · 非预报';
      card.appendChild(chip);

      var o = node.outlook;
      if (o && o.available) {
        var ol = doc.createElement('div');
        ol.className = 'tl-outlook';
        ol.textContent = '常年同期：日均 ' + o.meanTempC + '℃（'
          + o.minTempC + '~' + o.maxTempC + '℃），约 '
          + Math.round((o.rainDayRatio || 0) * 100) + '% 的日子有雨 · 近 '
          + o.years + ' 年统计';
        card.appendChild(ol);
      }
    }

    /* ---- ④ 备选：改期建议 + [改期] [完成] ---- */
    var secAlt = doc.createElement('span');
    secAlt.className = 'tl-sec-label';
    secAlt.textContent = '备选';
    card.appendChild(secAlt);

    if (node.rescheduleAdvice) {
      var advice = doc.createElement('div');
      advice.className = 'tl-advice';
      advice.textContent = '↳ ' + node.rescheduleAdvice;
      card.appendChild(advice);
    }

    var altRow = doc.createElement('div');
    altRow.className = 'tl-alt-row';
    var canReschedule = node.date && node.precision !== 'season' && !isSpray;
    if (canReschedule) {
      var editBtn = doc.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'tl-edit-date';
      editBtn.textContent = '改期';
      editBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        ctx.openDateEditor(card, index, node);
      });
      altRow.appendChild(editBtn);
    }
    if (node.date && node.date >= ctx.todayStr()) {
      var doneBtn = doc.createElement('button');
      doneBtn.type = 'button';
      doneBtn.className = 'tl-done-btn';
      doneBtn.textContent = alreadyDone ? '↺ 撤销完成' : '完成';
      if (alreadyDone) doneBtn.classList.add('on');
      doneBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var now = toggleDone(doneKey);
        card.classList.toggle('tl-done', now);
        doneBtn.textContent = now ? '↺ 撤销完成' : '完成';
        doneBtn.classList.toggle('on', now);
        /* 完成徽标在 ① 行内，重渲染当前列表让徽标同步 */
        if (ctx.onDoneToggle) ctx.onDoneToggle();
      });
      altRow.appendChild(doneBtn);

      /* T04：未来关键节点可开启提醒，前端展示倒计时。病害排药节点已自带两条提醒，不重复挂 */
      if (!isSpray) {
        var rb = doc.createElement('button');
        rb.type = 'button';
        rb.className = 'tl-remind';
        var key = ctx.reminderKey(node);
        var on = ctx.isReminded(node);
        rb.textContent = on ? '🔔 已设提醒' : '🔔 设提醒';
        if (on) rb.classList.add('on');
        rb.addEventListener('click', function (ev) {
          ev.stopPropagation();
          ctx.toggleReminder(node);
          var nowOn = ctx.isReminded(node);
          rb.textContent = nowOn ? '🔔 已设提醒' : '🔔 设提醒';
          rb.classList.toggle('on', nowOn);
          ctx.renderMyReminders();
        });
        altRow.appendChild(rb);
      }
    }
    if (altRow.children.length) card.appendChild(altRow);

    /* ---- 收起明细：规程用量/植保方案等长内容 ---- */
    var detail = doc.createElement('div');
    detail.className = 'tl-detail';
    var desc = doc.createElement('p');
    desc.textContent = node.description || '';
    if (node.description) detail.appendChild(desc);
    ctx.renderGuidance(detail, node.guidance);
    if (detail.children.length) card.appendChild(detail);

    wrap.appendChild(card);
    return wrap;
  }

  window.TimelineUI = {
    renderNode: renderNode,
    isDone: isDone,
    toggleDone: toggleDone,
    hoursPhrase: hoursPhrase
  };
})();
