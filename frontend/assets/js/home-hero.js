/* 首页今日安排：复用天气第二行，不再渲染与侧栏重复的 Hero 导航。 */
(function () {
  'use strict';

  function latestCrop() {
    if (!window.MyCropsStore || !window.MyCropsStore.list) return null;
    var items = (window.MyCropsStore.list() || []).filter(function (r) { return r && r.sownDate; });
    if (!items.length) return null;
    items.sort(function (a, b) { return a.sownDate < b.sownDate ? 1 : -1; });
    return items[0];
  }

  function coordsOf(rec) {
    if (rec.lat != null && rec.lon != null) return [rec.lat, rec.lon];
    if (rec.center && rec.center.lat != null) return [rec.center.lat, rec.center.lon];
    if (rec.plotId && window.MyPlotsStore && window.MyPlotsStore.getById) {
      var p = window.MyPlotsStore.getById(rec.plotId);
      if (p && p.lat != null && p.lon != null) return [p.lat, p.lon];
      if (p && p.center && p.center.lat != null) return [p.center.lat, p.center.lon];
    }
    return null;
  }

  function cropParam(rec) {
    if (window.CropMap && window.CropMap.buildCropParam) {
      try { return window.CropMap.buildCropParam(rec.cropName); } catch (e) { /* 使用原名 */ }
    }
    return rec.cropId || rec.cropName || '';
  }

  function renderToday(rec) {
    var ll = coordsOf(rec);
    if (!ll) return;
    var qs = 'crop=' + encodeURIComponent(cropParam(rec))
      + '&sowDate=' + encodeURIComponent(rec.sownDate)
      + '&lat=' + ll[0] + '&lon=' + ll[1];
    var url = '/timeline.html?' + qs + (rec.plotId ? '&plotId=' + encodeURIComponent(rec.plotId) : '');
    fetch('/api/timeline?' + qs, { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        var advice = data && data.todayConclusion;
        var el = document.getElementById('weather-farm');
        if (!advice || !advice.copy || !el) return;
        el.hidden = false;
        el.className = 'weather-farm weather-farm--' + (advice.status === 'red' || advice.status === 'yellow' ? 'care' : 'ok');
        el.textContent = advice.copy;
        el.title = '查看完整农事日历';
        el.setAttribute('role', 'link');
        el.tabIndex = 0;
        function open() { location.href = url; }
        el.addEventListener('click', open);
        el.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } });
      })
      .catch(function () { /* 保留天气接口给出的今日建议 */ });
  }

  var rec = latestCrop();
  if (rec) renderToday(rec);
})();
