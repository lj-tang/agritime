/* 知农时 Service Worker
 * 目标：弱网/离线下页面壳与静态资源可用，接口数据一律不缓存（避免看到隔夜天气与旧时间线）。
 * 版本号只在需要强制刷新缓存时递增。
 */
var VERSION = 'v16';  // 删页面下方历史盒子后递增  // W09：样式/脚本改动后递增，客户端才会换新缓存
var SHELL_CACHE = 'agritime-shell-' + VERSION;
var ASSET_CACHE = 'agritime-asset-' + VERSION;

var SHELL = [
  '/index.html',
  '/timeline.html',
  '/auth.html',
  '/404.html',
  '/manifest.json',
  '/assets/css/common.css',
  // 时间线是第二个重点离线页面，缺这些资源会变成无样式/点不动的空壳。
  '/assets/css/tokens.css',
  '/assets/css/state.css',
  '/assets/css/timeline.css',
  '/assets/css/completion.css',
  '/components/location-picker/location-picker.css',
  '/components/reminder-center/reminder-center.css',
  '/assets/css/theme-dark.css',
  '/assets/css/theme-decor.css',
  '/assets/css/a11y.css',
  '/assets/js/theme.js',
  '/assets/js/theme-decor.js',
  '/assets/js/icons.js',
  '/assets/js/api.js',
  '/assets/js/ui-state.js',
  '/assets/js/crop-map.js',
  '/assets/js/my-crops-store.js',
  '/assets/js/spray-plan-store.js',
  '/shared/utils/timeline-logic.js',
  '/assets/js/timeline-ui.js',
  '/components/location-picker/location-picker.js',
  '/components/reminder-center/reminder-center.js',
  '/assets/js/evidence-drawer.js',
  '/assets/js/worklog.js',
  '/assets/js/completion.js',
  '/assets/js/font-scale.js',
  '/assets/js/a11y.js',
  '/assets/js/file-guard.js',
  // 首页是独立 bundle：不预缓存这 3 个文件，离线打开 index.html 会是无样式空壳。
  '/assets/css/home.css?v=20261216',
  '/assets/css/home-layout.css?v=20261216',
  '/assets/js/home.js?v=20261216',
  '/assets/js/aqua-catalog.js',
  '/assets/js/pwa.js',
  '/assets/img/common-logo.svg',
  '/assets/icons/icon-192.png'
];

function isApi(path) {
  return path.indexOf('/api/') === 0 || path === '/health' || path.indexOf('/api?') === 0;
}

function isStatic(path) {
  return (
    path.indexOf('/assets/') === 0 ||
    path.indexOf('/components/') === 0 ||
    path.indexOf('/shared/') === 0 ||
    path.indexOf('/data/voice/') === 0
  );
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(function (cache) {
      // 逐个加入：个别文件 404 不应让整个安装失败
      return Promise.all(
        SHELL.map(function (url) {
          return cache.add(new Request(url, { cache: 'reload' })).catch(function (e) { console.warn('[sw] 预缓存失败：', url, e && e.message); });
        })
      );
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (key) {
          return key.indexOf('agritime-') === 0 && key !== SHELL_CACHE && key !== ASSET_CACHE;
        }).map(function (key) { return caches.delete(key); })
      );
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  var url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (isApi(url.pathname)) return;

  // 页面导航：先网络（保证拿到最新 html），失败回退缓存的壳
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(SHELL_CACHE).then(function (cache) { cache.put(req, copy); });
        }
        return res;
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          if (hit) return hit;
          // 不能把首页内容冒充成 /history.html：给一个诚实的离线提示页。
          return new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8">'
            + '<title>离线 · 知农时</title><body style="font:16px system-ui;padding:48px;text-align:center">'
            + '<h1>当前离线</h1><p>这个页面还没有离线缓存，联网打开一次即可。</p>'
            + '<p><a href="/index.html">返回已缓存的首页</a></p></body></html>',
            { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        });
      })
    );
    return;
  }

  if (!isStatic(url.pathname)) return;

  // 静态资源：stale-while-revalidate，命中即返回后台更新
  event.respondWith(
    caches.open(ASSET_CACHE).then(function (cache) {
      return cache.match(req).then(function (hit) {
        var network = fetch(req).then(function (res) {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        }).catch(function () { return hit; });
        return hit || network;
      });
    })
  );
});
