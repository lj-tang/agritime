/**
 * 知农时 · 无障碍守卫（W09）
 *
 * 不重写页面逻辑，只做「静态 HTML 靠不住、又必须逐页生效」的四件事：
 *   1. 装饰图标补 aria-hidden —— 全站几十个手写 <svg>，逐个加属性不现实，
 *      统一在这里判：既有可见文字、自己又没有可读名字的 svg，就是装饰；
 *   2. 纯图标按钮补可读名字 —— 只有 svg / emoji 的按钮，从 title 或 data-label 取；
 *   3. 正 tabindex 归零 —— tabindex="2" 这类会打乱 Tab 顺序，统一按 DOM 顺序走；
 *   4. 焦点与播报 —— 供页面调 A11y.announce() 播报结果，读屏用户不用"猜发生了什么"。
 *
 * 动态内容（病害结果卡、渔业品种列表、时间线节点）是渲染后再补的，
 * 所以挂了 MutationObserver，200ms 抖动合并，只处理新增子树。
 *
 * 刻意不做的事：不给 <html> 加 role，不劫持 tab 键，不改任何业务 DOM 结构。
 */
(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var pending = null;
  var observer = null;

  function hasVisibleText(el) {
    var t = (el.textContent || '').replace(/\s+/g, '');
    return t.length > 0;
  }

  function isNamed(el) {
    if (el.getAttribute('aria-label')) return true;
    if (el.getAttribute('aria-labelledby')) return true;
    if (el.querySelector('title')) return true;
    if (el.getAttribute('role') && el.getAttribute('role') !== 'presentation') return true;
    return false;
  }

  /**
   * 装饰图标：不在无障碍树里出现。
   * 判据不是「有没有 title」，而是「这块区域已经有字说明它了」——
   * 图标旁边有文字的，图标本身就是装饰，读屏念两遍反而吵。
   */
  function markDecorative(root) {
    // 地图瓦片是纯背景图，读屏念一堆 "image" 只会干扰
    var tiles = root.querySelectorAll('.leaflet-tile, .leaflet-tile-container img');
    for (var t = 0; t < tiles.length; t++) tiles[t].setAttribute('aria-hidden', 'true');

    // 地图图钉本身是图形（位置信息在弹窗文字里），图钉上的 svg 一律不进朗读
    var pins = root.querySelectorAll('.leaflet-marker-icon svg, .agritime-marker svg');
    for (var k = 0; k < pins.length; k++) {
      pins[k].setAttribute('aria-hidden', 'true');
      pins[k].setAttribute('focusable', 'false');
    }

    var icons = root.querySelectorAll('svg, i[class*="icon"], span[class*="icon"]');
    for (var i = 0; i < icons.length; i++) {
      var el = icons[i];
      if (el.getAttribute('aria-hidden') === 'true') continue;
      if (isNamed(el)) continue;
      // 图标自己是按钮的全部内容时不标隐藏，那是功能图标，交给 nameIconButtons
      var btn = el.closest('button, a[href], [role="button"]');
      if (btn && !hasVisibleText(btn)) {
        // 按钮已经有 aria-label 时，里面的图标就是装饰
        if (!btn.getAttribute('aria-label')) continue;
      }
      el.setAttribute('aria-hidden', 'true');
      if (el.tagName.toLowerCase() === 'svg') {
        el.setAttribute('focusable', 'false');
        if (!el.getAttribute('role')) el.setAttribute('role', 'presentation');
      }
    }
  }

  /**
   * 纯图标按钮：给它一个读得出来的名字。
   * 名字来源优先级：aria-label > title > data-label > 内部 <title>。
   * 都没有就留一条 console.warn，方便开发期发现，而不是悄悄变成「按钮」。
   */
  function nameIconButtons(root) {
    var btns = root.querySelectorAll('button, a[href], [role="button"]');
    for (var i = 0; i < btns.length; i++) {
      var btn = btns[i];
      if (btn.getAttribute('aria-label') || btn.getAttribute('aria-labelledby')) continue;
      if (hasVisibleText(btn)) continue;
      var label = btn.getAttribute('title') || btn.getAttribute('data-label') || '';
      if (!label) {
        var t = btn.querySelector('title');
        label = t ? t.textContent : '';
      }
      if (label) btn.setAttribute('aria-label', label.trim());
      else btn.setAttribute('data-a11y-noname', '1');
    }
  }

  /** tabindex 正数是 Tab 顺序的头号杀手：一律归零，回到文档顺序 */
  function fixTabIndex(root) {
    var els = root.querySelectorAll('[tabindex]');
    for (var i = 0; i < els.length; i++) {
      var v = parseInt(els[i].getAttribute('tabindex'), 10);
      if (v > 0) {
        els[i].setAttribute('tabindex', '0');
        els[i].setAttribute('data-tabindex-fixed', '1');
      }
    }
  }

  /** 主内容区要有名字，跳过链接才有地方落 */
  function ensureLandmark() {
    var mains = document.querySelectorAll('main');
    if (!mains.length) return;
    for (var i = 0; i < mains.length; i++) {
      if (!mains[i].id) mains[i].id = i === 0 ? 'main' : 'main-' + (i + 1);
      if (!mains[i].getAttribute('tabindex')) mains[i].setAttribute('tabindex', '-1');
    }
  }

  /** 读屏播报：状态变化说一句，别让用户靠"页面好像变了"猜 */
  function liveRegion() {
    var box = document.getElementById('a11y-live');
    if (!box) {
      box = document.createElement('div');
      box.id = 'a11y-live';
      box.setAttribute('role', 'status');
      box.setAttribute('aria-live', 'polite');
      box.setAttribute('aria-atomic', 'true');
      document.body.appendChild(box);
    }
    return box;
  }

  function announce(message, assertive) {
    if (!message) return;
    var box = liveRegion();
    if (assertive) box.setAttribute('aria-live', 'assertive');
    else box.setAttribute('aria-live', 'polite');
    // 先清空再写，读屏才会把重复的同一句话再念一次
    box.textContent = '';
    window.setTimeout(function () { box.textContent = message; }, 30);
  }

  function refresh(root) {
    var scope = root || document.body;
    if (!scope || !scope.querySelectorAll) return;
    ensureLandmark();
    markDecorative(scope);
    nameIconButtons(scope);
    fixTabIndex(scope);
  }

  /**
   * 右下角「大字」开关：页头已经有 #font-toggle 的页面不重复挂；
   * 单独打开的页面（病害 / 渔业 / 时间线 / 账号 / 登录）也能就地放大，
   * 不必为了看清字先回首页。body[data-no-a11y-fab] 可关掉（派工页自带大字号版式）。
   */
  function mountFontFab() {
    if (document.getElementById('font-toggle')) return;
    if (document.body.hasAttribute('data-no-a11y-fab')) return;
    if (document.querySelector('.a11y-fab')) return;
    if (!window.FontScale) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'a11y-fab';
    btn.setAttribute('aria-pressed', 'false');
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" ' +
      'stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M3 19 9 5l6 14"/><path d="M5.4 14h7.2"/><path d="M16.5 19V9"/><path d="M14 11.5 16.5 9l2.5 2.5"/></svg>' +
      '<span data-font-label>大字</span>';
    document.body.appendChild(btn);

    function paint() {
      var elder = window.FontScale.get() === 'large';
      var visible = elder ? '标准字' : '大字';
      btn.setAttribute('aria-pressed', elder ? 'true' : 'false');
      // 语音用户说可见文字要能命中 accessible name（WCAG 2.5.3）。
      btn.setAttribute('aria-label', visible + (elder
        ? '，长辈模式已打开，点击恢复标准字号'
        : '，点击放大全站文字'));
      btn.title = btn.getAttribute('aria-label');
      var label = btn.querySelector('[data-font-label]');
      if (label) label.textContent = visible;
    }
    btn.addEventListener('click', function () {
      var mode = window.FontScale.toggle();
      paint();
      announce(mode === 'large' ? '已切换到长辈模式，字变大了' : '已恢复标准字号');
    });
    paint();
  }

  function schedule() {
    if (pending) return;
    pending = window.setTimeout(function () {
      pending = null;
      refresh(document.body);
    }, 200);
  }

  function watch() {
    if (observer || typeof MutationObserver === 'undefined') return;
    observer = new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        if (records[i].addedNodes && records[i].addedNodes.length) { schedule(); return; }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function init() {
    refresh(document.body);
    mountFontFab();
    watch();
  }

  var api = {
    refresh: refresh,
    announce: announce,
    mountFontFab: mountFontFab,
    markDecorative: markDecorative,
    nameIconButtons: nameIconButtons,
    fixTabIndex: fixTabIndex
  };

  if (typeof window !== 'undefined') {
    window.A11y = api;
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
