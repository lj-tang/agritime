// 知农时 · 微信小程序入口（T11）
// 与网页端共用同一套 /api/*，不另开后端分支。
const config = require('./config');

App({
  globalData: {
    apiBase: config.apiBase,
    timeoutMs: config.timeoutMs,
    defaultLat: config.defaultLat,
    defaultLon: config.defaultLon,
    lastQuery: null
  },

  onLaunch: function () {
    // I1：占位配置在真机上必然请求失败，启动时主动提示，避免"白屏且不知原因"。
    if (/your-domain\.example\.com|<ECS-IP>/.test(config.apiBase)) {
      console.warn('[知农时] apiBase 仍为占位值，请先在 miniprogram/config.js 填入已备案 HTTPS 域名。');
    }
  }
});
