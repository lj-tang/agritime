/**
 * 知农时 · 状态机与四态组件（W08）
 *
 * 一个容器在同一时刻只该有一种状态，而这件事以前是各面板自己用 innerHTML
 * 拼的：加载中甩一句「正在加载…」、空列表就一行灰字、接口挂了白屏。
 * 这里收成一个显式状态机：
 *
 *   loading    → skeleton（保留布局的灰块，不转圈）
 *   success    → content
 *   empty      → 空态插图 + 一个能直接点的 CTA
 *   error      → 原因 + 重试按钮
 *   generating → 进度条（可确定百分比，也可不确定）
 *   stale      → 内容照旧显示，顶部一条「上游暂时不可用，显示上次结果」
 *
 * 三条硬约束（对应验收）：
 *   1. 慢网 2 秒内必须有骨架：load() 同步先画骨架，再去 await 网络；
 *      超过 1.2 秒再加一句「网络有点慢」，让人知道不是卡死了。
 *   2. 多请求不互相覆盖：每次 load 领一个序号，旧请求回来发现序号不对就丢弃，
 *      同时用 AbortController 掐掉上一次的请求；容器被移出文档也一律不写。
 *   3. 错误态一定带重试：重试按钮重跑同一个 loader，不用刷新整页。
 *
 * 旧 API（UiState.loading / empty / error / partial / guard / run / showToast）
 * 保持不变，老页面不受影响；新代码用 UiState.machine()。
 */
(function () {
  'use strict';

  /* ---------------------------------------------------------------- 文案 */

  var COPY = {
    loading: '正在加载',
    slow: '网络有点慢，还在加载…',
    empty: '这里还没有内容，去添加一块地',
    error: '网络开了小差，重试',
    stale: '上游暂时不可用，显示上次结果',
    retry: '重试'
  };

  /* ---------------------------------------------------------------- 工具 */

  function resolve(host) {
    if (typeof host === 'string') return document.getElementById(host);
    return host || null;
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function sr(text) {
    return el('span', 'ui-sr', text);
  }

  /** 空态插图：一块虚线围起来的地 + 冒头的小苗，用 currentColor 跟随主题 */
  function emptyArt() {
    var wrap = el('div', 'ui-art');
    wrap.setAttribute('aria-hidden', 'true');
    wrap.innerHTML = [
      '<svg viewBox="0 0 120 96" width="120" height="96" fill="none" ',
      'stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">',
      '<path d="M14 66 L44 42 L96 40 L108 62 L74 82 L22 82 Z" stroke-dasharray="5 6" opacity=".55"/>',
      '<path d="M60 66 L60 50"/>',
      '<path d="M60 52 C52 52 48 46 48 41 C55 41 60 45 60 52 Z" fill="currentColor" stroke="none" opacity=".85"/>',
      '<path d="M60 56 C68 56 72 50 72 45 C65 45 60 49 60 56 Z" fill="currentColor" stroke="none" opacity=".55"/>',
      '<path d="M30 70 L30 62 M38 70 L38 64" opacity=".5"/>',
      '<path d="M86 68 L86 60 M94 68 L94 62" opacity=".5"/>',
      '</svg>'
    ].join('');
    return wrap;
  }

  function errorArt() {
    var wrap = el('div', 'ui-art ui-art--error');
    wrap.setAttribute('aria-hidden', 'true');
    wrap.innerHTML = [
      '<svg viewBox="0 0 120 96" width="120" height="96" fill="none" ',
      'stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">',
      '<path d="M40 34 h40 a6 6 0 0 1 6 6 v26 a6 6 0 0 1 -6 6 h-40 a6 6 0 0 1 -6 -6 v-26 a6 6 0 0 1 6 -6 z" opacity=".5"/>',
      '<path d="M60 26 v34" opacity=".55"/>',
      '<path d="M60 70 v6" />',
      '<circle cx="92" cy="28" r="11" opacity=".45"/>',
      '<path d="M88 24 l8 8 M96 24 l-8 8" opacity=".8"/>',
      '</svg>'
    ].join('');
    return wrap;
  }

  /* ---------------------------------------------------------------- 骨架 */

  /**
   * 骨架按「像什么」分档，不是一根灰条：
   *   cards —— 列表卡片（标题 + 两行 + 底部按钮位）
   *   rows  —— 表格/清单行（圆点 + 两行）
   *   text  —— 纯段落
   *   hero  —— 结论卡（大块 + 两行）
   */
  function buildSkeleton(preset, count) {
    var wrap = el('div', 'ui-skel-wrap');
    wrap.setAttribute('aria-hidden', 'true');
    var n = Math.max(1, Math.min(6, count || (preset === 'text' ? 3 : 2)));
    var i;
    if (preset === 'rows') {
      for (i = 0; i < n; i++) {
        var row = el('div', 'ui-skel-row');
        row.appendChild(el('div', 'ui-skel ui-skel--dot'));
        var lines = el('div', 'ui-skel-lines');
        lines.appendChild(el('div', 'ui-skel ui-skel--line w-70'));
        lines.appendChild(el('div', 'ui-skel ui-skel--line w-40'));
        row.appendChild(lines);
        wrap.appendChild(row);
      }
    } else if (preset === 'text') {
      for (i = 0; i < n; i++) {
        wrap.appendChild(el('div', 'ui-skel ui-skel--line ' + (i === n - 1 ? 'w-60' : 'w-100')));
      }
    } else if (preset === 'hero') {
      wrap.appendChild(el('div', 'ui-skel ui-skel--hero'));
      wrap.appendChild(el('div', 'ui-skel ui-skel--line w-70'));
      wrap.appendChild(el('div', 'ui-skel ui-skel--line w-40'));
    } else {
      for (i = 0; i < n; i++) {
        var card = el('div', 'ui-skel-card');
        card.appendChild(el('div', 'ui-skel ui-skel--line w-45'));
        card.appendChild(el('div', 'ui-skel ui-skel--line w-100'));
        card.appendChild(el('div', 'ui-skel ui-skel--line w-70'));
        var foot = el('div', 'ui-skel-foot');
        foot.appendChild(el('div', 'ui-skel ui-skel--pill'));
        foot.appendChild(el('div', 'ui-skel ui-skel--pill'));
        card.appendChild(foot);
        wrap.appendChild(card);
      }
    }
    return wrap;
  }

  /* ---------------------------------------------------------------- 状态机 */

  /**
   * @param {Element|string} host 容器
   * @param {Object} opts
   *   skeleton: 'cards'|'rows'|'text'|'hero'|function(host)
   *   skeletonCount: number
   *   render(data, host): 成功/陈旧时怎么画（容器已清空）
   *   empty: { art, title, text, hint, actionText, onAction }
   *   error: { title, hint, retryText }
   *   onStaleRetry(): 顶部提示条上的「重试」做什么
   */
  function machine(host, opts) {
    var box = resolve(host);
    var o = opts || {};
    if (!box) return null;

    var seq = 0;
    var state = 'idle';
    var data = null;
    var lastLoader = null;
    var controller = null;
    var slowTimer = null;
    var destroyed = false;
    var lastStaleText = '';

    function setState(name) {
      state = name;
      box.setAttribute('data-state', name);
      if (name === 'loading' || name === 'generating') box.setAttribute('aria-busy', 'true');
      else box.removeAttribute('aria-busy');
    }

    function clear() {
      while (box.firstChild) box.removeChild(box.firstChild);
    }

    function alive(ticket) {
      return !destroyed && ticket === seq && box.isConnected !== false;
    }

    function stopSlowTimer() {
      if (slowTimer) { clearTimeout(slowTimer); slowTimer = null; }
    }

    /* ---- loading：同步画骨架，1.2 秒后再补一句解释 ---- */
    function paintLoading() {
      clear();
      setState('loading');
      box.appendChild(sr(COPY.loading));
      if (typeof o.skeleton === 'function') {
        var custom = o.skeleton(box);
        if (custom) box.appendChild(custom);
      } else {
        box.appendChild(buildSkeleton(o.skeleton || 'cards', o.skeletonCount));
      }
      stopSlowTimer();
      // 骨架不撤、页面不跳，只在下面补一句「网络有点慢」
      slowTimer = setTimeout(function () {
        if (state !== 'loading' || destroyed) return;
        var hint = el('p', 'ui-skel-slow', o.slowText || COPY.slow);
        box.appendChild(hint);
      }, 1200);
    }

    /* ---- empty ---- */
    function paintEmpty(opt) {
      var c = Object.assign({}, o.empty || {}, opt || {});
      clear();
      setState('empty');
      var panel = el('div', 'ui-panel ui-panel--empty');
      panel.setAttribute('role', 'status');
      if (c.art !== false) panel.appendChild(emptyArt());
      panel.appendChild(el('p', 'ui-title', c.title || c.text || COPY.empty));
      if (c.hint) panel.appendChild(el('p', 'ui-desc', c.hint));
      if (c.actionText && typeof c.onAction === 'function') {
        var act = el('button', 'ui-cta', c.actionText);
        act.type = 'button';
        act.setAttribute('data-act', 'cta');
        act.addEventListener('click', c.onAction);
        panel.appendChild(act);
      }
      box.appendChild(panel);
    }

    /* ---- error ---- */
    function paintError(reason, retry) {
      clear();
      setState('error');
      var c = o.error || {};
      var panel = el('div', 'ui-panel ui-panel--error');
      panel.setAttribute('role', 'alert');
      panel.appendChild(errorArt());
      panel.appendChild(el('p', 'ui-title', c.title || COPY.error));
      var desc = reason || c.hint || '';
      if (desc) panel.appendChild(el('p', 'ui-desc', desc));
      var btn = el('button', 'ui-cta ui-cta--primary', c.retryText || COPY.retry);
      btn.type = 'button';
      btn.setAttribute('data-act', 'retry');
      btn.addEventListener('click', function () {
        if (typeof retry === 'function') retry();
        else if (lastLoader) load(lastLoader);
      });
      panel.appendChild(btn);
      box.appendChild(panel);
    }

    /* ---- generating：进度条 ---- */
    function paintGenerating(label, pct) {
      var bar = box.querySelector('.ui-progress');
      if (!bar) {
        clear();
        setState('generating');
        bar = el('div', 'ui-progress');
        bar.setAttribute('role', 'progressbar');
        bar.appendChild(sr(label || '正在生成'));
        bar.appendChild(el('p', 'ui-progress-label', label || '正在生成…'));
        var track = el('div', 'ui-progress-track');
        track.appendChild(el('i', 'ui-progress-bar'));
        bar.appendChild(track);
        bar.appendChild(el('p', 'ui-progress-pct', ''));
        box.appendChild(bar);
      }
      var fill = bar.querySelector('.ui-progress-bar');
      var num = bar.querySelector('.ui-progress-pct');
      if (pct == null || isNaN(pct)) {
        bar.classList.add('is-indeterminate');
        bar.removeAttribute('aria-valuenow');
        num.textContent = '';
      } else {
        var p = Math.max(0, Math.min(100, Math.round(pct)));
        bar.classList.remove('is-indeterminate');
        bar.setAttribute('aria-valuenow', String(p));
        bar.setAttribute('aria-valuemin', '0');
        bar.setAttribute('aria-valuemax', '100');
        fill.style.width = p + '%';
        num.textContent = p + '%';
      }
      if (label) bar.querySelector('.ui-progress-label').textContent = label;
    }

    /* ---- stale：内容不撤，顶部一条说明 ---- */
    function paintStale(note) {
      var text = note || lastStaleText || COPY.stale;
      lastStaleText = text;
      box.setAttribute('data-stale', 'true');
      var bar = box.querySelector('.ui-stale');
      if (!bar) {
        bar = el('div', 'ui-stale');
        bar.setAttribute('role', 'status');
        box.insertBefore(bar, box.firstChild);
      }
      bar.textContent = '';
      bar.appendChild(el('span', 'ui-stale-icon', '⚠'));
      bar.appendChild(el('span', 'ui-stale-text', text));
      if (typeof o.onStaleRetry === 'function') {
        var re = el('button', 'ui-stale-retry', COPY.retry);
        re.type = 'button';
        re.addEventListener('click', function () {
          re.disabled = true;
          var r = o.onStaleRetry();
          if (r && typeof r.then === 'function') {
            r.then(function () { re.disabled = false; }, function () { re.disabled = false; });
          } else {
            re.disabled = false;
          }
        });
        bar.appendChild(re);
      }
    }

    /* ---- success ---- */
    function paintSuccess(payload) {
      clear();
      box.removeAttribute('data-stale');
      setState('success');
      data = payload;
      if (typeof o.render === 'function') o.render(payload, box);
    }

    /* ---- load ---- */
    /**
     * loader(signal) 可以返回：
     *   普通数据                        → success
     *   { state:'empty', ... }          → empty（可带 title/hint）
     *   { state:'stale', data, note }   → 画内容 + 顶部提示
     * 抛错 / reject → error（自动带重试）
     */
    function load(loader) {
      if (destroyed) return Promise.resolve(null);
      if (typeof loader === 'function') lastLoader = loader;
      if (!lastLoader) return Promise.resolve(null);

      var ticket = ++seq;
      if (controller && controller.abort) {
        try { controller.abort(); } catch (e) { /* 已结束的请求不用管 */ }
      }
      var aborter = typeof AbortController === 'function' ? new AbortController() : null;
      controller = aborter;

      paintLoading();

      var run = Promise.resolve().then(function () {
        return lastLoader(aborter ? aborter.signal : undefined);
      });

      return run.then(function (res) {
        if (!alive(ticket)) return null;      // 旧请求：直接丢弃，不碰 DOM
        stopSlowTimer();
        var kind = res && res.state;
        if (kind === 'empty') {
          paintEmpty(res);
          return res;
        }
        if (kind === 'stale') {
          paintSuccess(res.data);
          paintStale(res.note);
          return res;
        }
        paintSuccess(res);
        return res;
      }, function (err) {
        if (!alive(ticket)) return null;
        stopSlowTimer();
        if (err && err.name === 'AbortError') return null; // 主动取消，不当成错误
        var reason = (err && (err.userMessage || err.message)) || '';
        paintError(reason, function () { load(lastLoader); });
        return null;
      });
    }

    return {
      get state() { return state; },
      get data() { return data; },
      host: box,
      load: load,
      reload: function () { return load(lastLoader); },
      succeed: function (payload) { paintSuccess(payload); },
      empty: function (opt) { paintEmpty(opt); },
      fail: function (reason) { paintError(reason); },
      progress: function (label, pct) { paintGenerating(label, pct); },
      stale: function (note) { paintStale(note); },
      destroy: function () {
        destroyed = true;
        seq++;
        stopSlowTimer();
        if (controller && controller.abort) {
          try { controller.abort(); } catch (e) { /* noop */ }
        }
      }
    };
  }

  /* ---------------------------------------------------------------- 旧 API（保持不变） */

  function resolveBox(box) {
    if (typeof box === 'string') return document.getElementById(box);
    return box || null;
  }

  function clearBox(box) {
    var node = resolveBox(box);
    if (node) node.innerHTML = '';
    return node;
  }

  function buildLegacy(kind, opts) {
    var o = opts || {};
    var wrap = document.createElement('div');
    wrap.className = 'ui-state ui-state--' + kind;
    wrap.setAttribute('role', kind === 'error' ? 'alert' : 'status');

    var icon = document.createElement('div');
    icon.className = 'ui-state-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = o.icon || (kind === 'loading' ? '⏳' : kind === 'error' ? '⚠️' : '🌱');
    wrap.appendChild(icon);

    var text = document.createElement('p');
    text.className = 'ui-state-text';
    text.textContent = o.text || '';
    wrap.appendChild(text);

    if (o.hint) {
      var hint = document.createElement('p');
      hint.className = 'ui-state-hint';
      hint.textContent = o.hint;
      wrap.appendChild(hint);
    }

    if (o.actionText && typeof o.onAction === 'function') {
      var action = document.createElement('button');
      action.type = 'button';
      action.className = 'ui-state-action';
      action.textContent = o.actionText;
      action.addEventListener('click', o.onAction);
      wrap.appendChild(action);
    } else if (o.retryText !== false && typeof o.onRetry === 'function') {
      var retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'ui-state-action';
      retry.textContent = o.retryText || '重新加载';
      retry.addEventListener('click', o.onRetry);
      wrap.appendChild(retry);
    }
    return wrap;
  }

  function mountLegacy(box, kind, opts) {
    var node = clearBox(box);
    if (!node) return null;
    var built = buildLegacy(kind, opts);
    node.appendChild(built);
    return built;
  }

  var UiState = {
    loading: function (box, text) {
      // 不传文案 → 用布局灰块（W08 起）；传了文案 → 保留原来的说明块
      if (!text) {
        var node = clearBox(box);
        if (!node) return null;
        var skel = buildSkeleton('text', 3);
        // 骨架本身 aria-hidden，label 不会被读屏念出来；补一个独立 live region。
        var status = el('div', 'ui-loading-status');
        status.setAttribute('role', 'status');
        status.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap';
        status.textContent = COPY.loading;
        node.appendChild(skel);
        node.appendChild(status);
        return skel;
      }
      return mountLegacy(box, 'loading', { text: text, icon: '⏳' });
    },
    empty: function (box, opts) { return mountLegacy(box, 'empty', opts || {}); },
    error: function (box, opts) { return mountLegacy(box, 'error', opts || {}); },
    /** 部分数据：不替换内容，只在顶部插一条提示条 */
    partial: function (box, text) {
      var node = resolveBox(box);
      if (!node) return null;
      var old = node.querySelector('.ui-state--partial');
      if (old) old.remove();
      var bar = document.createElement('div');
      bar.className = 'ui-state ui-state--partial';
      bar.setAttribute('role', 'status');
      bar.textContent = text;
      node.insertBefore(bar, node.firstChild);
      return bar;
    },
    clear: clearBox,

    /**
     * 请求版本号：切换筛选/快速重复查询时，只认最后一次请求的响应，
     * 旧响应回来直接丢弃（pageState + requestVersion 防旧覆盖）。
     */
    guard: function () {
      UiState.__seq = (UiState.__seq || 0) + 1;
      var id = UiState.__seq;
      return { current: function () { return UiState.__seq === id; } };
    },

    /**
     * 一站式四态：加载 → load() → 空 / 渲染 / 错误（自动带重试）。
     * opts: {
     *   loadingText, load,                       // load 返回 Promise<data>
     *   isEmpty(data)->bool, emptyText, emptyActionText, onEmptyAction,
     *   render(data),                            // 有数据时渲染（容器已清空）
     *   errorText, errorHint, retryText
     * }
     * 返回 guard，可中途 invalidate 掉本次请求。
     */
    run: function (box, opts) {
      var o = opts || {};
      var node = resolveBox(box);
      if (!node || typeof o.load !== 'function') return null;
      var g = UiState.guard();
      function attempt() {
        UiState.loading(node, o.loadingText || '正在加载…');
        Promise.resolve().then(function () { return o.load(); }).then(function (data) {
          if (!g.current()) return; // 旧请求的响应，丢弃
          if (o.isEmpty && o.isEmpty(data)) {
            node.hidden = false;
            UiState.empty(node, {
              icon: o.emptyIcon,
              text: o.emptyText || '暂无数据',
              actionText: o.emptyActionText,
              onAction: o.onEmptyAction
            });
          } else if (typeof o.render === 'function') {
            UiState.clear(node);
            o.render(data);
          }
        }).catch(function () {
          if (!g.current()) return;
          node.hidden = false;
          UiState.error(node, {
            icon: o.errorIcon,
            text: o.errorText || '加载失败',
            hint: o.errorHint || '网络恢复后点下面重新加载。',
            retryText: o.retryText || '重新加载',
            onRetry: attempt
          });
        });
      }
      attempt();
      return g;
    }
  };

  /* ---------------------------------------------------------------- 导出 */

  UiState.machine = machine;
  UiState.skeleton = buildSkeleton;
  UiState.copy = COPY;
  window.UiState = UiState;
  // 新名字只是别名：两套写法都指向同一个对象，避免页面里出现两种风格
  window.UIState = UiState;

  /**
   * 全局轻提示（保存成功 / 已复制 等）。各面板统一用这一个，
   * 不再各自 alert —— alert 打断操作，toast 只在底部闪一下。
   */
  window.showToast = function (msg, type) {
    var t = document.getElementById('global-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'global-toast';
      t.className = 'toast';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.className = 'toast show ' + (type || '');
    if (t.__timer) clearTimeout(t.__timer);
    t.__timer = setTimeout(function () { t.className = 'toast'; }, 2600);
  };
})();
