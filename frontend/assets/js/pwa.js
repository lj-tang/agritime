/* 知农时 PWA 支持：Service Worker 注册 + 网络状态提示。
 * 只在 http(s) 下注册（file:// 直接打开时跳过），失败静默，不影响页面功能。
 */
(function () {
  'use strict';

  var BANNER_ID = 'agritime-net-banner';
  var banner = null;
  var hideTimer = null;

  function ensureBanner() {
    if (banner) return banner;
    banner = document.createElement('div');
    banner.id = BANNER_ID;
    banner.className = 'net-banner';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    document.body.appendChild(banner);
    return banner;
  }

  function showBanner(text, tone, autoHideMs) {
    var el = ensureBanner();
    el.textContent = text;
    el.className = 'net-banner show' + (tone ? ' ' + tone : '');
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    if (autoHideMs) {
      hideTimer = setTimeout(function () { hideBanner(); }, autoHideMs);
    }
  }

  function hideBanner() {
    if (!banner) return;
    banner.className = 'net-banner';
  }

  function syncNetwork() {
    if (navigator.onLine) {
      hideBanner();
    } else {
      showBanner('当前网络不可用，部分数据可能不是最新', 'warn');
    }
  }

  window.addEventListener('online', function () {
    showBanner('网络已恢复', 'ok', 2400);
  });
  window.addEventListener('offline', syncNetwork);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncNetwork);
  } else {
    syncNetwork();
  }

  if ('serviceWorker' in navigator) {
    var register = function () {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function (e) { console.warn('[pwa] serviceWorker 注册失败：', e && e.message); });
    };
    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register);
    }

    // SKIP_WAITING 会让新 SW 静默接管；旧 DOM 配新 JS 容易出错，必须提示用户刷新。
    var notified = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (notified) return;
      notified = true;
      var bar = document.createElement('div');
      bar.setAttribute('role', 'status');
      bar.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99999;'
        + 'background:#1f2937;color:#fff;padding:10px 18px;border-radius:999px;box-shadow:0 8px 24px #0003;font:14px system-ui';
      bar.innerHTML = '知农时已更新，<a href="javascript:location.reload()" style="color:#fff;text-decoration:underline">点此刷新</a>';
      document.body.appendChild(bar);
    });
  }
})();
