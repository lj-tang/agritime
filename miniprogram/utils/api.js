/**
 * 小程序端请求封装（T11）。
 *
 * 与网页端共用同一套 /api/*，不另开后端分支；
 * 做四件事：拼 baseUrl、统一超时与错误文案、GET/POST 双方法、把 HTTP 非 2xx 变成可读错误。
 */
const config = require('../config');
const app = getApp();

const TIMEOUT_MS = (app && app.globalData && app.globalData.timeoutMs) || config.timeoutMs || 20000;

function base() {
  return (app && app.globalData && app.globalData.apiBase) || config.apiBase || '';
}

function request(method, path, data) {
  const isGet = method === 'GET';
  const query = isGet
    ? Object.keys(data || {})
        .filter(function (k) { return data[k] !== undefined && data[k] !== null && data[k] !== ''; })
        .map(function (k) { return k + '=' + encodeURIComponent(data[k]); })
        .join('&')
    : '';
  const url = base() + path + (query ? '?' + query : '');

  return new Promise(function (resolve, reject) {
    wx.request({
      url: url,
      method: method,
      timeout: TIMEOUT_MS,
      // POST 统一用 JSON；后端所有 Handler 均接受 JSON body。
      header: isGet ? { 'content-type': 'application/json' }
                    : { 'content-type': 'application/json;charset=utf-8' },
      data: isGet ? undefined : (data || {}),
      success: function (res) {
        if (res.statusCode >= 200 && res.statusCode < 300 && res.data) {
          // 202 表示规程还在生成，res.data.nodes 为空；不能当成功渲染成空日历。
          var code = String(res.data.code === undefined ? 0 : res.data.code);
          if (code !== '0') {
            reject(new Error(res.data.message || '服务繁忙，请稍后重试'));
            return;
          }
          resolve(res.data);
          return;
        }
        const msg = (res.data && (res.data.message || res.data.error)) || ('HTTP ' + res.statusCode);
        reject(new Error(msg));
      },
      fail: function (err) {
        const timedOut = err && /timeout/i.test(err.errMsg || '');
        reject(new Error(timedOut
          ? '请求超时（' + Math.round(TIMEOUT_MS / 1000) + ' 秒），请检查网络后重试'
          : '网络异常，请检查域名白名单与服务器状态'));
      }
    });
  });
}

function get(path, params) {
  return request('GET', path, params);
}

// I5：补 POST，供后续登录/回填类接口使用；超时与 GET 共用同一常量。
function post(path, body) {
  return request('POST', path, body);
}

module.exports = {
  get: get,
  post: post,
  TIMEOUT_MS: TIMEOUT_MS,
  timeline: function (crop, sowDate, lat, lon, location) {
    return get('/api/timeline', { crop: crop, sowDate: sowDate, lat: lat, lon: lon, location: location });
  },
  crops: function (q) {
    return get('/api/crops', q ? { q: q } : {});
  },
  sowWindow: function (crop) {
    return get('/api/sow-window', { crop: crop });
  },
  disease: function (crop, q) {
    return get('/api/disease/detect', { crop: crop, q: q });
  }
};
