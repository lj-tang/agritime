const api = require('../../utils/api');
const config = require('../../config');
const DateWindow = require('../../utils/shared/date-window.js');
const TimelineLogic = require('../../utils/shared/timeline-logic.js');

// 后端 guidance 是 JSON 字符串；小程序 WXML 不做解析，这里先拍平。
function parseGuidance(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

// 把后端节点拍平成 WXML 能直接渲染的结构（WXML 里不做复杂表达式）
function toView(n, index) {
  const g = parseGuidance(n.guidance);
  const lines = [];
  if (g && g.watering) {
    lines.push({ section: '浇水', text: (g.watering.method || '') + ' · ' + (g.watering.duration || '') + ' · ' + (g.watering.waterPerMu || '') });
    if (g.watering.basis) lines.push({ section: '', text: '依据：' + g.watering.basis });
  }
  if (g && g.fertilize && g.fertilize.type) {
    lines.push({ section: '施肥', text: g.fertilize.type + ' · N-P-K ' + (g.fertilize.npk || '') + ' · ' + (g.fertilize.amount || '') });
  }
  if (g && g.pest && g.pest.length) {
    g.pest.forEach(function (p) {
      lines.push({ section: '病虫害', text: p.name + '：' + (p.symptom || '') });
    });
  }
  if (g && g.tools && g.tools.length) {
    lines.push({ section: '农具', text: g.tools.join('、') });
  }

  const severe = TimelineLogic.getSevereAlert(n.severeWeatherAlert);
  return {
    index: index,
    name: n.name || n.operationType || '',
    date: n.date,
    copy: n.copy || '',
    status: n.status || 'green',
    severeAlert: severe ? severe.label : '',
    forecastNote: !!n.forecastNote || DateWindow.needsForecastNote(n.date, new Date(), 5),
    lines: lines,
    open: false
  };
}

// I4：先取真实定位；失败（拒绝授权 / 系统关闭 / 模拟器）回退到与后端一致的默认坐标。
// 同时把"坐标来自哪里"回传给用户，避免默认坐标被误当成用户所在地。
function resolveLocation(requestedName) {
  return new Promise(function (resolve) {
    wx.getLocation({
      type: 'gcj02',
      success: function (res) {
        resolve({
          lat: res.latitude,
          lon: res.longitude,
          source: 'gps',
          note: requestedName ? ('已按「' + requestedName + '」计算（坐标取当前定位）') : '已按你的当前位置计算'
        });
      },
      fail: function () {
        resolve({
          lat: config.defaultLat,
          lon: config.defaultLon,
          source: 'default',
          note: requestedName
            ? ('已按「' + requestedName + '」计算（未获取到定位，坐标用默认值）')
            : '未获取到定位，按默认地点计算（可在系统设置中允许位置权限）'
        });
      }
    });
  });
}

Page({
  data: {
    loading: true,
    error: '',
    cropName: '',
    propsText: '',
    locationNote: '',
    nodes: []
  },

  onLoad: function (options) {
    const self = this;
    // 微信已经把 query 解码一次，不能再 decodeURIComponent，否则含 % 的作物名会抛 URIError。
    const crop = options.crop || '';
    const sowDate = options.sowDate || '';
    const requestedLocation = options.location || '';
    if (!crop || !sowDate) {
      this.setData({ loading: false, error: '缺少作物或播种日期' });
      return;
    }
    wx.setNavigationBarTitle({ title: crop + ' · 农事日历' });

    resolveLocation(requestedLocation).then(function (loc) {
      self.setData({ locationNote: loc.note });
      return api.timeline(crop, sowDate, loc.lat, loc.lon, requestedLocation || undefined).then(function (data) {
        const nodes = (data.nodes || []).map(toView);
        const p = data.cropProperties || null;
        const propsText = p
          ? [p.lifespan === 'perennial' ? '多年生' : '一年生',
             p.croppingSystem === 'single' ? '一年一熟' : (p.croppingSystem === 'double' ? '一年多熟' : '一年多茬'),
             '全生育期约 ' + p.totalDays + ' 天'].join(' · ')
          : '';
        self.setData({
          loading: false,
          cropName: data.cropName || crop,
          propsText: propsText,
          nodes: nodes
        });
      });
    }).catch(function (err) {
      self.setData({ loading: false, error: err.message || '加载失败' });
    });
  },

  toggle: function (e) {
    const i = e.currentTarget.dataset.i;
    const key = 'nodes[' + i + '].open';
    const patch = {};
    patch[key] = !this.data.nodes[i].open;
    this.setData(patch);
  }
});
