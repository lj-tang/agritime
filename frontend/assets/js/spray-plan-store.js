/**
 * 病害排药 → 日历节点（W05）
 *
 * 病害识别结果卡上点「排进日历」，就把打药日与最早采收日落到这里。
 * 时间线页按作物读出来，渲染成两个本地节点（打药 / 最早可采收），
 * 与后端生成的农事节点按日期混排。
 *
 * 数据边界：只存日期、病害名与「药剂类别」，不存商品名/剂量/复配方案。
 */
(function () {
  'use strict';

  var KEY = 'agritime.spray-plans.v1';
  var MAX = 60;

  function getStore() {
    try { return typeof localStorage !== 'undefined' ? localStorage : null; }
    catch (e) { return null; }
  }

  function list(store) {
    var s = store || getStore();
    if (!s) return [];
    try {
      var arr = JSON.parse(s.getItem(KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function save(arr, store) {
    var s = store || getStore();
    if (!s) return false;
    try { s.setItem(KEY, JSON.stringify(arr)); return true; }
    catch (e) { return false; }
  }

  function genId() {
    return 'sp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  /** 同一作物 + 同一病害 + 同一打药日只留一条，重复点不叠加节点 */
  function add(plan, store) {
    var s = store || getStore();
    if (!s) return null;
    var arr = list(s);
    var same = null;
    arr.forEach(function (p) {
      if (p.diseaseId === plan.diseaseId && p.sprayDate === plan.sprayDate
        && (p.cropName || '') === (plan.cropName || '')) same = p;
    });
    if (same) {
      same.earliestHarvest = plan.earliestHarvest;
      same.intervalDays = plan.intervalDays;
      same.categoryLabel = plan.categoryLabel || same.categoryLabel;
      same.shiftDays = plan.shiftDays || 0;
      same.originalHarvest = plan.originalHarvest || null;
      same.updatedAt = new Date().toISOString();
      save(arr, s);
      return same;
    }
    var rec = {
      id: genId(),
      cropId: plan.cropId || '',
      cropName: plan.cropName || '',
      disease: plan.disease || '',
      diseaseId: plan.diseaseId || '',
      categoryLabel: plan.categoryLabel || '',
      intervalDays: Number(plan.intervalDays) || 0,
      sprayDate: plan.sprayDate || '',
      earliestHarvest: plan.earliestHarvest || '',
      originalHarvest: plan.originalHarvest || null,
      shiftDays: Number(plan.shiftDays) || 0,
      createdAt: new Date().toISOString()
    };
    arr.unshift(rec);
    if (arr.length > MAX) arr = arr.slice(0, MAX);
    save(arr, s);
    return rec;
  }

  function remove(id, store) {
    var s = store || getStore();
    var arr = list(s);
    var next = arr.filter(function (p) { return p.id !== id; });
    if (next.length === arr.length) return false;
    return save(next, s);
  }

  function clear(store) {
    var s = store || getStore();
    if (!s) return;
    try { s.removeItem(KEY); } catch (e) { /* 隐私模式忽略 */ }
  }

  /** 作物名两边归一：水稻 / rice / 水稻（早稻） 都能对上，空作物的计划视为通用 */
  function sameCrop(plan, cropName) {
    var a = String(plan.cropName || '').trim();
    var b = String(cropName || '').trim();
    if (!a) return true;
    if (!b) return false;
    if (a === b) return true;
    return a.indexOf(b) >= 0 || b.indexOf(a) >= 0
      || (plan.cropId && (plan.cropId === b || b.indexOf(plan.cropId) >= 0));
  }

  function forCrop(cropName, store) {
    return list(store).filter(function (p) { return sameCrop(p, cropName); });
  }

  /**
   * 把排药计划转成时间线节点（与后端节点同构，TimelineUI 直接渲染）。
   * 只看日期与类别，不掺商品名/剂量。
   */
  function timelineNodes(plan) {
    var out = [];
    var disease = plan.disease || '病害';
    out.push({
      nodeId: 'spray-' + plan.id,
      date: plan.sprayDate,
      name: '打药：' + disease,
      copy: '按登记标签施药，避开高温强光与大风时段；不提供药名与剂量',
      why: '病害识别结果：' + disease + (plan.categoryLabel ? '（' + plan.categoryLabel + '）' : ''),
      support: '按安全间隔倒推排期，未叠加天气；施药后 ' + plan.intervalDays + ' 天内不采收',
      confidenceTag: '按标签',
      labor: { people: 1, hours: 2, tools: ['喷雾器', '口罩手套'] },
      status: 'yellow',
      precision: 'forecast',
      certainty: 'certain',
      source: 'spray-plan',
      rescheduleAdvice: '遇雨顺延，别在 10:00-16:00 高温时段作业'
    });
    if (plan.earliestHarvest) {
      var shifted = plan.shiftDays > 0 && plan.originalHarvest;
      out.push({
        nodeId: 'harvest-' + plan.id,
        date: plan.earliestHarvest,
        name: '最早可采收',
        copy: shifted
          ? '原计划 ' + plan.originalHarvest + ' 采收，安全间隔到期后才能采'
          : '安全间隔到期，从这天起可以采收',
        why: '施药日 ' + plan.sprayDate + ' + 安全间隔 ' + plan.intervalDays + ' 天',
        support: shifted
          ? '采收日后移 ' + plan.shiftDays + ' 天：' + plan.originalHarvest + ' → ' + plan.earliestHarvest
          : '此前采收的不要上市；如需再用药，重新计算',
        confidenceTag: '按标签',
        status: shifted ? 'yellow' : 'green',
        precision: 'forecast',
        certainty: 'certain',
        source: 'spray-plan',
        rescheduleAdvice: shifted ? '别提前采；要提前就换更短间隔的登记类别并重新算' : ''
      });
    }
    return out;
  }

  var api = {
    KEY: KEY,
    list: list,
    add: add,
    remove: remove,
    clear: clear,
    forCrop: forCrop,
    timelineNodes: timelineNodes
  };

  if (typeof window !== 'undefined') { window.SprayPlanStore = api; }
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
})();
