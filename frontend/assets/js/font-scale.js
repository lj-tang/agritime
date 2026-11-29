/**
 * 长辈模式：给看不清小字的用户一个开关，而不是只把字号整体调大了事。
 *
 * W02 设计系统：字号收进 tokens.css 的四档令牌（标题/主文字/正文/辅助），
 * 开关给 <html> 挂 data-font-scale="elder"，令牌整体上调为 30/24/20/16，
 * 所以放大是全局且成比例的，不会出现"标题变大、说明还是小字"的错位。
 * 旧版本写的是 data-font="large"，tokens.css 保留等价选择器兜底。
 *
 * 无闪烁：各页面 <head> 里有一行内联脚本在首帧前就按 localStorage 写好属性，
 * 本脚本只负责开关按钮与持久化（与 theme.js 的分工一致）。
 */
(function () {
  var KEY = 'agritime.fontscale';
  var MODES = ['normal', 'large'];

  function get() {
    try {
      var v = localStorage.getItem(KEY);
      return MODES.indexOf(v) >= 0 ? v : 'normal';
    } catch (e) { return 'normal'; }
  }

  function apply(mode) {
    var elder = mode === 'large';
    document.documentElement.setAttribute('data-font-scale', elder ? 'elder' : 'normal');
    return mode;
  }

  function set(mode) {
    if (MODES.indexOf(mode) < 0) mode = 'normal';
    try { localStorage.setItem(KEY, mode); } catch (e) { /* 隐私模式下忽略 */ }
    apply(mode);
    try {
      window.dispatchEvent(new CustomEvent('agritime:font-changed', { detail: { mode: mode } }));
    } catch (e) { /* 老浏览器忽略 */ }
    return mode;
  }

  function toggle() {
    return set(get() === 'large' ? 'normal' : 'large');
  }

  /**
   * 绑定开关按钮。按钮文案说清"现在是什么/点了会怎样"，
   * 而不是只放一个 A+ 图标让用户猜。
   */
  function bind(btn) {
    if (!btn) return;
    function paint() {
      var elder = get() === 'large';
      btn.setAttribute('aria-pressed', elder ? 'true' : 'false');
      btn.classList.toggle('is-active', elder);
      btn.title = elder ? '当前为长辈模式，点击恢复标准字号' : '字太小？点这里切换长辈模式';
      /* W09：按钮的可读名字要跟着状态走，读屏用户才知道"现在是什么、按了会怎样" */
      btn.setAttribute('aria-label', elder ? '长辈模式已打开，点一下恢复标准字号' : '长辈模式：把全站字放大');
      var label = btn.querySelector('[data-font-label]');
      if (label) label.textContent = elder ? '长辈模式已开' : '长辈模式';
    }
    btn.addEventListener('click', function () {
      var mode = toggle();
      paint();
      if (window.A11y && window.A11y.announce) {
        window.A11y.announce(mode === 'large' ? '已切换到长辈模式，字变大了' : '已恢复标准字号');
      }
    });
    paint();
  }

  function init() {
    apply(get());
    bind(document.getElementById('font-toggle'));
  }

  var api = { get: get, set: set, toggle: toggle, apply: apply, bind: bind, init: init };
  if (typeof window !== 'undefined') {
    window.FontScale = api;
    if (document.readyState !== 'loading') init();
    else document.addEventListener('DOMContentLoaded', init);
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
