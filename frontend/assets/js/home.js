/*

 * home.js 脚本包 —— 首页打包产物（W01 首屏性能），由 tools/build-home-bundle.py 生成。

 * 不要直接改这个文件：改对应的源文件，然后重新运行打包脚本。

 * 源文件的整行注释已剥离以压体积；源文件本身的注释不受影响。

 * 打包顺序 = index.html 原先逐个引入的顺序，主题深色兜底/装饰层在最后。

 */

/* ==== shared/utils/date-window.js ==== */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.DateWindow = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  function startOfDay(d) {
    var x = new Date(d.getTime());
    x.setHours(0, 0, 0, 0);
    return x;
  }

  function addDays(d, n) {
    var x = new Date(d.getTime());
    x.setDate(x.getDate() + n);
    return x;
  }

  function addYears(d, n) {
    var x = new Date(d.getTime());
    x.setFullYear(x.getFullYear() + n);
    return x;
  }

  function toISO(d) {
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  }

  function parseISO(s) {
    if (!s || typeof s !== 'string') return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
    if (!m) return null;
    var y = +m[1], mo = +m[2], da = +m[3];
    if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
    var d = new Date(y, mo - 1, da);
    if (d.getFullYear() !== y || d.getMonth() !== mo - 1 || d.getDate() !== da) return null;
    return d;
  }

  function windowFor(today, pastYears, futureDays) {
    var base = startOfDay(today || new Date());
    var min = addYears(base, -(pastYears || 0));
    var max = addDays(base, futureDays || 0);
    return { min: min, max: max, minISO: toISO(min), maxISO: toISO(max) };
  }

  function within(value, win) {
    var d = value instanceof Date ? startOfDay(value) : parseISO(value);
    if (!d || !win) return false;
    return d.getTime() >= startOfDay(win.min).getTime() && d.getTime() <= startOfDay(win.max).getTime();
  }

  function daysBetween(a, b) {
    var x = startOfDay(a instanceof Date ? a : parseISO(a));
    var y = startOfDay(b instanceof Date ? b : parseISO(b));
    if (!x || !y) return NaN;
    return Math.round((y.getTime() - x.getTime()) / 86400000);
  }

  function needsForecastNote(date, today, fromDay) {
    var n = daysBetween(today || new Date(), date);
    if (isNaN(n)) return false;
    return n >= (fromDay == null ? 5 : fromDay);
  }

  return {
    startOfDay: startOfDay,
    addDays: addDays,
    addYears: addYears,
    toISO: toISO,
    parseISO: parseISO,
    windowFor: windowFor,
    within: within,
    daysBetween: daysBetween,
    needsForecastNote: needsForecastNote
  };
});

/* ==== assets/js/dialect.js ==== */

(function () {
  'use strict';

  var URL_MAP = '/data/voice/dialect-map.json';
  var cache = null;
  var loading = null;

  function fetchMap() {
    if (cache) return Promise.resolve(cache);
    if (loading) return loading;
    loading = fetch(URL_MAP, { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        cache = data && Array.isArray(data.regions) ? data : { regions: [] };
        return cache;
      })
      .catch(function () {
        cache = { regions: [] };
        return cache;
      });
    return loading;
  }

  function regionOf(map, provinceOrAddress) {
    var addr = provinceOrAddress || '';
    for (var i = 0; i < map.regions.length; i++) {
      var r = map.regions[i];
      var provinces = r.provinces || [];
      for (var j = 0; j < provinces.length; j++) {
        if (addr.indexOf(provinces[j]) !== -1) return r;
      }
    }
    return null;
  }

  function sortedWords(region) {
    return (region.words || []).slice().sort(function (a, b) {
      return (b.from || '').length - (a.from || '').length;
    });
  }

  function correct(text, address) {
    var map = cache || { regions: [] };
    var out = { text: text || '', corrections: [], region: null, matched: false };
    if (!out.text) return out;

    var region = regionOf(map, address);
    var words = region ? sortedWords(region) : (function () {
      var all = [];
      map.regions.forEach(function (r) { all = all.concat(sortedWords(r)); });
      all.sort(function (a, b) { return (b.from || '').length - (a.from || '').length; });
      return all;
    })();

    out.region = region ? region.name : null;

    var usable = words.filter(function (w) { return w.from && w.to && w.from !== w.to; });
    if (!usable.length) return out;
    var working = '', last = 0, text = out.text;
    var re = new RegExp(usable
      .map(function (w) { return w.from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); })
      .sort(function (a, b) { return b.length - a.length; }).join('|'), 'g');
    var hit = null;
    while ((hit = re.exec(text)) !== null) {
      var w = words.find(function (x) { return x.from === hit[0]; });
      if (!w) continue;
      working += text.slice(last, hit.index) + w.to;
      out.corrections.push({ from: w.from, to: w.to });
      last = hit.index + hit[0].length;
    }
    working += text.slice(last);

    out.text = working;
    out.matched = out.corrections.length > 0;
    return out;
  }

  window.Dialect = {
    load: fetchMap,
    correct: correct,
    regionOf: function (address) { return regionOf(cache || { regions: [] }, address); }
  };
})();

/* ==== assets/js/page-url.js ==== */

(function () {
  function normalizePath(pathname) {
    var s = String(pathname == null ? '/' : pathname);
    if (s.charAt(0) !== '/') s = '/' + s;
    return s.replace(/\/{2,}/g, '/');
  }

  function timelineUrl(pathname) {
    var p = normalizePath(pathname)
      .replace(/\/index\.html$/i, '')
      .replace(/\/+$/, '');
    return p + '/timeline.html';
  }

  var api = { normalizePath: normalizePath, timelineUrl: timelineUrl };
  if (typeof window !== 'undefined') window.PageUrl = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();

/* ==== assets/js/api.js ==== */

(function () {
  'use strict';

  var TIMEOUT_MS = 20000;
  var VISITOR_KEY = 'agritime.visitorId';
  var nativeFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;

  function visitorId() {
    try {
      var v = localStorage.getItem(VISITOR_KEY);
      if (v && /^[A-Za-z0-9_-]{8,64}$/.test(v)) return v;
      var buf = new Uint8Array(16);
      (window.crypto || window.msCrypto).getRandomValues(buf);
      v = Array.prototype.map.call(buf, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      localStorage.setItem(VISITOR_KEY, v);
      return v;
    } catch (e) {
      return '';
    }
  }

  function withVisitor(headers) {
    var h = {};
    if (typeof Headers !== 'undefined' && headers instanceof Headers) {
      headers.forEach(function (v, k) { h[k] = v; });
    } else if (headers && typeof headers.forEach === 'function') {
      headers.forEach(function (v, k) { h[k] = v; });
    } else if (headers) {
      Object.keys(headers).forEach(function (k) { h[k] = headers[k]; });
    }
    var v = visitorId();
    if (v && !h['X-Visitor-Id'] && !h['x-visitor-id']) h['X-Visitor-Id'] = v;
    return h;
  }

  function isInternal(url) {
    return typeof url === 'string' && (url.indexOf('/api/') === 0 || url === '/api');
  }

  function request(url, opts) {
    var o = opts || {};
    if (!nativeFetch || !isInternal(url) || o.signal || o.skipWrapper) {
      return nativeFetch(url, o);
    }

    var method = String(o.method || 'GET').toUpperCase();
    var timeout = o.timeout == null ? TIMEOUT_MS : o.timeout;
    var canRetry = o.retry !== false && method === 'GET';

    function attempt(n) {
      var controller = null;
      var init = {};
      Object.keys(o).forEach(function (k) { init[k] = o[k]; });
      init.headers = withVisitor(o.headers);
      init.credentials = o.credentials || 'same-origin';
      if (typeof AbortController !== 'undefined' && timeout > 0) {
        controller = new AbortController();
        init.signal = controller.signal;
      }
      var timedOut = false;
      var timer = controller && timeout > 0 ? setTimeout(function () {
        timedOut = true;
        controller.abort();
      }, timeout) : null;

      return nativeFetch(url, init).then(function (res) {
        if (timer) clearTimeout(timer);
        return res;
      }, function (err) {
        if (timer) clearTimeout(timer);
        if (timedOut) {
          var e = new Error('请求超时（' + Math.round(timeout / 1000) + ' 秒），请检查网络后重试');
          e.name = 'AbortError';
          throw e;
        }
        if (n === 0 && canRetry && err && err.name !== 'AbortError') {
          return new Promise(function (resolve) { setTimeout(resolve, 400); }).then(function () {
            return attempt(1);
          });
        }
        throw err;
      });
    }

    return attempt(0);
  }

  function parse(url, opts) {
    return request(url, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        return { res: res, body: body || {} };
      });
    });
  }

  function json(url, opts) {
    return request(url, opts).then(function (res) {
      if (!res.ok) return null;
      return res.json().catch(function () { return null; });
    });
  }

  function checked(url, opts) {
    return parse(url, opts).then(function (out) {
      var body = out.body;
      if (!out.res.ok) throw new Error(body.message || ('HTTP ' + out.res.status));
      if (body.code != null && body.code !== 0) {
        throw new Error(body.message || '请求失败');
      }
      return body;
    });
  }

  function get(url, opts) {
    var o = {};
    Object.keys(opts || {}).forEach(function (k) { o[k] = opts[k]; });
    o.method = 'GET';
    return checked(url, o);
  }

  function post(url, body, opts) {
    var o = {};
    Object.keys(opts || {}).forEach(function (k) { o[k] = opts[k]; });
    o.method = 'POST';
    o.headers = o.headers || {};
    o.headers['Content-Type'] = 'application/json';
    o.body = typeof body === 'string' ? body : JSON.stringify(body == null ? {} : body);
    return checked(url, o);
  }

  window.Api = {
    request: request,
    json: json,
    get: get,
    post: post,
    visitorId: visitorId,
    TIMEOUT_MS: TIMEOUT_MS
  };

  if (nativeFetch && !window.__APIFETCH_SKIP) {
    window.fetch = function (url, opts) { return request(url, opts); };
  }
})();

/* ==== assets/js/crop-map.js ==== */

(function () {
  var CROP_IDS = ['dry_garlic', 'wheat_winter', 'corn_summer', 'rice', 'soybean'];

  var CROPS = [
    { name: '山东金乡大蒜', cropId: 'dry_garlic', lat: 35.07, lng: 116.31, city: '山东省济宁市金乡县' },
    { name: '河南新乡小麦', cropId: 'wheat_winter', lat: 35.30, lng: 113.93, city: '河南省新乡市' },
    { name: '黑龙江绥化玉米', cropId: 'corn_summer', lat: 46.65, lng: 126.99, city: '黑龙江省绥化市' },
    { name: '湖北荆州水稻', cropId: 'rice', lat: 30.33, lng: 112.24, city: '湖北省荆州市' },
    { name: '河南开封大豆', cropId: 'soybean', lat: 34.75, lng: 114.30, city: '河南省开封市' },
    { name: '山东寿光番茄', cropId: null, lat: 36.86, lng: 118.79, city: '山东省潍坊市寿光市' }
  ];

  var CROP_KEYWORDS = {
    '大蒜': 'dry_garlic',
    '蒜': 'dry_garlic',
    '小麦': 'wheat_winter',
    '玉米': 'corn_summer',
    '水稻': 'rice',
    '稻': 'rice',
    '大豆': 'soybean',
    '黄豆': 'soybean'
  };

  var CROP_LIST_ALL = [
    {cropId:'C001',name:'水稻'},{cropId:'C002',name:'小麦'},{cropId:'C003',name:'玉米'},{cropId:'C004',name:'大豆'},
    {cropId:'C005',name:'棉花'},{cropId:'C006',name:'油菜'},{cropId:'C007',name:'花生'},{cropId:'C008',name:'芝麻'},
    {cropId:'C009',name:'向日葵'},{cropId:'C010',name:'高粱'},{cropId:'C011',name:'谷子'},{cropId:'C012',name:'红薯'},
    {cropId:'C013',name:'马铃薯'},{cropId:'C014',name:'甘蔗'},{cropId:'C015',name:'甜菜'},{cropId:'C016',name:'烟草'},
    {cropId:'C017',name:'茶'},{cropId:'C018',name:'桑'},{cropId:'C019',name:'苎麻'},{cropId:'C020',name:'亚麻'},
    {cropId:'C021',name:'大白菜'},{cropId:'C022',name:'小白菜'},{cropId:'C023',name:'菠菜'},{cropId:'C024',name:'芹菜'},
    {cropId:'C025',name:'生菜'},{cropId:'C026',name:'空心菜'},{cropId:'C027',name:'韭菜'},{cropId:'C028',name:'蒜苗'},
    {cropId:'C029',name:'花椰菜'},{cropId:'C030',name:'西兰花'},{cropId:'C031',name:'番茄'},{cropId:'C032',name:'茄子'},
    {cropId:'C033',name:'辣椒'},{cropId:'C034',name:'黄瓜'},{cropId:'C035',name:'冬瓜'},{cropId:'C036',name:'南瓜'},
    {cropId:'C037',name:'丝瓜'},{cropId:'C038',name:'苦瓜'},{cropId:'C039',name:'西葫芦'},{cropId:'C040',name:'西瓜'},
    {cropId:'C041',name:'豆角'},{cropId:'C042',name:'豇豆'},{cropId:'C043',name:'豌豆'},{cropId:'C044',name:'蚕豆'},
    {cropId:'C045',name:'葱'},{cropId:'C046',name:'洋葱'},{cropId:'C047',name:'大蒜'},{cropId:'C048',name:'甘蓝'},
    {cropId:'C049',name:'苋菜'},{cropId:'C050',name:'茼蒿'},{cropId:'C051',name:'萝卜'},{cropId:'C052',name:'胡萝卜'},
    {cropId:'C053',name:'莲藕'},{cropId:'C054',name:'茭白'},{cropId:'C055',name:'芋头'},{cropId:'C056',name:'山药'},
    {cropId:'C057',name:'生姜'},{cropId:'C058',name:'莴笋'},{cropId:'C059',name:'苹果'},{cropId:'C060',name:'梨'},
    {cropId:'C061',name:'桃'},{cropId:'C062',name:'李子'},{cropId:'C063',name:'杏'},{cropId:'C064',name:'樱桃'},
    {cropId:'C065',name:'草莓'},{cropId:'C066',name:'葡萄'},{cropId:'C067',name:'柑橘'},{cropId:'C068',name:'橙子'},
    {cropId:'C069',name:'柚子'},{cropId:'C070',name:'柠檬'},{cropId:'C071',name:'甜瓜'},{cropId:'C072',name:'哈密瓜'},
    {cropId:'C073',name:'猕猴桃'},{cropId:'C074',name:'石榴'},{cropId:'C075',name:'柿子'},{cropId:'C076',name:'枣'},
    {cropId:'C077',name:'芒果'},{cropId:'C078',name:'百香果'},{cropId:'C079',name:'橡胶'},{cropId:'C080',name:'咖啡'},
    {cropId:'C081',name:'可可'},{cropId:'C082',name:'枸杞'},{cropId:'C083',name:'金银花'},{cropId:'C084',name:'黄芪'},
    {cropId:'C085',name:'人参'},{cropId:'C086',name:'当归'},{cropId:'C087',name:'三七'},{cropId:'C088',name:'板蓝根'},
    {cropId:'C089',name:'薄荷'},{cropId:'C090',name:'薰衣草'},{cropId:'C091',name:'荞麦'},{cropId:'C092',name:'燕麦'},
    {cropId:'C093',name:'大麦'},{cropId:'C094',name:'黑豆'},{cropId:'C095',name:'绿豆'},{cropId:'C096',name:'红小豆'},
    {cropId:'C097',name:'薏米'},{cropId:'C098',name:'黍子'},{cropId:'C099',name:'糜子'},{cropId:'C100',name:'青稞'},
    {cropId:'C101',name:'大葱'},{cropId:'C102',name:'分葱'},{cropId:'C103',name:'香葱'},{cropId:'C104',name:'韭黄'},
    {cropId:'C105',name:'蒜薹'},{cropId:'C106',name:'芥菜'},{cropId:'C107',name:'雪里蕻'},{cropId:'C108',name:'榨菜'},
    {cropId:'C109',name:'大头菜'},{cropId:'C110',name:'儿菜'},{cropId:'C111',name:'抱子甘蓝'},{cropId:'C112',name:'羽衣甘蓝'},
    {cropId:'C113',name:'紫甘蓝'},{cropId:'C114',name:'芥蓝'},{cropId:'C115',name:'菜心'},{cropId:'C116',name:'奶白菜'},
    {cropId:'C117',name:'乌塌菜'},{cropId:'C118',name:'木耳菜'},{cropId:'C119',name:'秋葵'},{cropId:'C120',name:'黄秋葵'},
    {cropId:'C121',name:'红秋葵'},{cropId:'C122',name:'娃娃菜'},{cropId:'C123',name:'快菜'},{cropId:'C124',name:'鸡毛菜'},
    {cropId:'C125',name:'油麦菜'},{cropId:'C126',name:'苦菊'},{cropId:'C127',name:'芝麻菜'},{cropId:'C128',name:'穿心莲'},
    {cropId:'C129',name:'紫苏'},{cropId:'C130',name:'罗勒'},{cropId:'C131',name:'香椿'},{cropId:'C132',name:'蕨菜'},
    {cropId:'C133',name:'马齿苋'},{cropId:'C134',name:'蒲公英'},{cropId:'C135',name:'鱼腥草'},{cropId:'C136',name:'益母草'},
    {cropId:'C137',name:'车前草'},{cropId:'C138',name:'紫背天葵'},{cropId:'C139',name:'雪莲果'},{cropId:'C140',name:'佛手瓜'},
    {cropId:'C141',name:'红富士'},{cropId:'C142',name:'嘎啦果'},{cropId:'C143',name:'国光苹果'},{cropId:'C144',name:'鸭梨'},
    {cropId:'C145',name:'雪花梨'},{cropId:'C146',name:'砀山梨'},{cropId:'C147',name:'库尔勒梨'},{cropId:'C148',name:'水蜜桃'},
    {cropId:'C149',name:'油桃'},{cropId:'C150',name:'蟠桃'},{cropId:'C151',name:'黄桃'},{cropId:'C152',name:'冬枣'},
    {cropId:'C153',name:'灰枣'},{cropId:'C154',name:'骏枣'},{cropId:'C155',name:'板栗'},{cropId:'C156',name:'核桃'},
    {cropId:'C157',name:'巴旦木'},{cropId:'C158',name:'开心果'},{cropId:'C159',name:'碧根果'},{cropId:'C160',name:'夏威夷果'},
    {cropId:'C161',name:'腰果'},{cropId:'C162',name:'榛子'},{cropId:'C163',name:'松子'},{cropId:'C164',name:'莲子'},
    {cropId:'C165',name:'桂圆'},{cropId:'C166',name:'荔枝'},{cropId:'C167',name:'龙眼'},{cropId:'C168',name:'山竹'},
    {cropId:'C169',name:'榴莲'},{cropId:'C170',name:'菠萝'},{cropId:'C171',name:'凤梨'},{cropId:'C172',name:'椰子'},
    {cropId:'C173',name:'芭乐'},{cropId:'C174',name:'番石榴'},{cropId:'C175',name:'莲雾'},{cropId:'C176',name:'杨桃'},
    {cropId:'C177',name:'释迦果'},{cropId:'C178',name:'无花果'},{cropId:'C179',name:'桑葚'},{cropId:'C180',name:'蓝莓'},
    {cropId:'C181',name:'香菇'},{cropId:'C182',name:'平菇'},{cropId:'C183',name:'金针菇'},{cropId:'C184',name:'杏鲍菇'},
    {cropId:'C185',name:'白灵菇'},{cropId:'C186',name:'茶树菇'},{cropId:'C187',name:'猴头菇'},{cropId:'C188',name:'竹荪'},
    {cropId:'C189',name:'木耳菌'},{cropId:'C190',name:'银耳'},{cropId:'C191',name:'松茸'},{cropId:'C192',name:'羊肚菌'},
    {cropId:'C193',name:'鸡枞菌'},{cropId:'C194',name:'灰树花'},{cropId:'C195',name:'双孢菇'},{cropId:'C196',name:'水芹'},
    {cropId:'C197',name:'莼菜'},{cropId:'C198',name:'蒲菜'},{cropId:'C199',name:'菱角'},{cropId:'C200',name:'芡实'},
    {cropId:'C201',name:'桔梗'},{cropId:'C202',name:'麦冬'},{cropId:'C203',name:'柴胡'},{cropId:'C204',name:'白术'},
    {cropId:'C205',name:'白芍'},{cropId:'C206',name:'甘草'},{cropId:'C207',name:'苦参'},{cropId:'C208',name:'黄连'},
    {cropId:'C209',name:'黄柏'},{cropId:'C210',name:'杜仲'},{cropId:'C211',name:'厚朴'},{cropId:'C212',name:'肉桂'},
    {cropId:'C213',name:'五味子'},{cropId:'C214',name:'决明子'},{cropId:'C215',name:'薏苡仁'},{cropId:'C216',name:'车前子'},
    {cropId:'C217',name:'菟丝子'},{cropId:'C218',name:'蛇床子'},{cropId:'C219',name:'山茱萸'},{cropId:'C220',name:'连翘'},
    {cropId:'C221',name:'丹参'},{cropId:'C222',name:'玄参'},{cropId:'C223',name:'生地'},{cropId:'C224',name:'白芷'},
    {cropId:'C225',name:'藿香'},{cropId:'C226',name:'荆芥'},{cropId:'C227',name:'防风'},{cropId:'C228',name:'羌活'},
    {cropId:'C229',name:'独活'},{cropId:'C230',name:'前胡'},{cropId:'C231',name:'玫瑰'},{cropId:'C232',name:'月季'},
    {cropId:'C233',name:'牡丹'},{cropId:'C234',name:'芍药花'},{cropId:'C235',name:'菊花'},{cropId:'C236',name:'康乃馨'},
    {cropId:'C237',name:'百合花'},{cropId:'C238',name:'郁金香'},{cropId:'C239',name:'茉莉花'},{cropId:'C240',name:'桂花'},
    {cropId:'C241',name:'栀子花'},{cropId:'C242',name:'杜鹃花'},{cropId:'C243',name:'茶花'},{cropId:'C244',name:'梅花'},
    {cropId:'C245',name:'兰花'},{cropId:'C246',name:'水仙花'},{cropId:'C247',name:'荷花'},{cropId:'C248',name:'睡莲'},
    {cropId:'C249',name:'鸢尾'},{cropId:'C250',name:'大丽花'},{cropId:'C251',name:'一串红'},{cropId:'C252',name:'万寿菊'},
    {cropId:'C253',name:'孔雀草'},{cropId:'C254',name:'三色堇'},{cropId:'C255',name:'矮牵牛'},{cropId:'C256',name:'金鱼草'},
    {cropId:'C257',name:'石竹'},{cropId:'C258',name:'满天星'},{cropId:'C259',name:'葵花'},{cropId:'C260',name:'油菜花'},
    {cropId:'C261',name:'紫菜苔'},{cropId:'C262',name:'红菜苔'},{cropId:'C263',name:'洪山菜苔'},{cropId:'C264',name:'有机花菜'},
    {cropId:'C265',name:'松花菜'},{cropId:'C266',name:'白菜花'},{cropId:'C267',name:'黄花菜'},{cropId:'C268',name:'百合球'},
    {cropId:'C269',name:'芦笋'},{cropId:'C270',name:'竹笋'},{cropId:'C271',name:'荠菜'},{cropId:'C272',name:'马兰头'},
    {cropId:'C273',name:'艾草'},{cropId:'C274',name:'灰灰菜'},{cropId:'C275',name:'苜蓿'},{cropId:'C276',name:'豌豆尖'},
    {cropId:'C277',name:'红薯叶'},{cropId:'C278',name:'南瓜藤'},{cropId:'C279',name:'丝瓜尖'},{cropId:'C280',name:'辣椒叶'},
    {cropId:'C281',name:'芝麻叶'},{cropId:'C282',name:'花椒芽'},{cropId:'C283',name:'香椿苗'},{cropId:'C284',name:'萝卜苗'},
    {cropId:'C285',name:'黄豆芽'},{cropId:'C286',name:'绿豆芽'},{cropId:'C287',name:'黑豆芽'},{cropId:'C288',name:'萝卜芽'},
    {cropId:'C289',name:'荞麦芽'},{cropId:'C290',name:'苜蓿芽'},{cropId:'C291',name:'豌豆苗'},{cropId:'C292',name:'香椿芽'},
    {cropId:'C293',name:'蒜黄'},{cropId:'C294',name:'韭黄苗'},{cropId:'C295',name:'姜芽'},{cropId:'C296',name:'葱芽'},
    {cropId:'C297',name:'彩椒'},{cropId:'C298',name:'尖椒'},{cropId:'C299',name:'朝天椒'},{cropId:'C300',name:'小米椒'},
    {cropId:'C301',name:'藜麦'},{cropId:'C302',name:'籽粒苋'},{cropId:'C303',name:'莜麦'},{cropId:'C304',name:'黑麦'},
    {cropId:'C305',name:'红米'},{cropId:'C306',name:'黑米'},{cropId:'C307',name:'紫米'},{cropId:'C308',name:'糯米稻'},
    {cropId:'C309',name:'粳稻'},{cropId:'C310',name:'籼稻'},{cropId:'C311',name:'旱稻'},{cropId:'C312',name:'陆稻'},
    {cropId:'C313',name:'鹰嘴豆'},{cropId:'C314',name:'小扁豆'},{cropId:'C315',name:'木豆'},{cropId:'C316',name:'饭豆'},
    {cropId:'C317',name:'眉豆'},{cropId:'C318',name:'龙爪豆'},{cropId:'C319',name:'草豌豆'},{cropId:'C320',name:'刀豆'},
    {cropId:'C321',name:'扁豆'},{cropId:'C322',name:'菜豆'},{cropId:'C323',name:'芸豆'},{cropId:'C324',name:'红芸豆'},
    {cropId:'C325',name:'白芸豆'},{cropId:'C326',name:'黑芸豆'},{cropId:'C327',name:'花芸豆'},{cropId:'C328',name:'绿豆种'},
    {cropId:'C329',name:'赤小豆'},{cropId:'C330',name:'赤豆'},{cropId:'C331',name:'四季豆'},{cropId:'C332',name:'蔓生豆'},
    {cropId:'C333',name:'矮生豆'},{cropId:'C334',name:'红花菜豆'},{cropId:'C335',name:'龙芽豆'},{cropId:'C336',name:'甜豌豆'},
    {cropId:'C337',name:'食荚豌豆'},{cropId:'C338',name:'皱粒豌豆'},{cropId:'C339',name:'甜玉米'},{cropId:'C340',name:'糯玉米'},
    {cropId:'C341',name:'黑莓'},{cropId:'C342',name:'树莓'},{cropId:'C343',name:'蔓越莓'},{cropId:'C344',name:'鹅莓'},
    {cropId:'C345',name:'金桔'},{cropId:'C346',name:'砂糖橘'},{cropId:'C347',name:'蜜橘'},{cropId:'C348',name:'血橙'},
    {cropId:'C349',name:'脐橙'},{cropId:'C350',name:'冰糖橙'},{cropId:'C351',name:'丑橘'},{cropId:'C352',name:'沃柑'},
    {cropId:'C353',name:'皇帝柑'},{cropId:'C354',name:'红心柚'},{cropId:'C355',name:'葡萄柚'},{cropId:'C356',name:'青柠'},
    {cropId:'C357',name:'丑柠檬'},{cropId:'C358',name:'佛手柑'},{cropId:'C359',name:'金枣'},{cropId:'C360',name:'酸枣'},
    {cropId:'C361',name:'蜜枣'},{cropId:'C362',name:'毛樱桃'},{cropId:'C363',name:'酸樱桃'},{cropId:'C364',name:'甜樱桃种'},
    {cropId:'C365',name:'大樱桃'},{cropId:'C366',name:'杨梅'},{cropId:'C367',name:'青梅'},{cropId:'C368',name:'乌梅'},
    {cropId:'C369',name:'黄梅'},{cropId:'C370',name:'黑李'},{cropId:'C371',name:'红李'},{cropId:'C372',name:'黄李'},
    {cropId:'C373',name:'西梅'},{cropId:'C374',name:'布朗'},{cropId:'C375',name:'油奈'},{cropId:'C376',name:'寿桃'},
    {cropId:'C377',name:'蟠桃王'},{cropId:'C378',name:'黄蟠桃'},{cropId:'C379',name:'油蟠桃'},{cropId:'C380',name:'蟠桃种'},
    {cropId:'C381',name:'花椒'},{cropId:'C382',name:'八角'},{cropId:'C383',name:'桂皮'},{cropId:'C384',name:'丁香'},
    {cropId:'C385',name:'胡椒'},{cropId:'C386',name:'白胡椒'},{cropId:'C387',name:'肉豆蔻'},{cropId:'C388',name:'草果'},
    {cropId:'C389',name:'砂仁'},{cropId:'C390',name:'白蔻'},{cropId:'C391',name:'孜然'},{cropId:'C392',name:'小茴香'},
    {cropId:'C393',name:'大茴香'},{cropId:'C394',name:'香叶'},{cropId:'C395',name:'咖喱叶'},{cropId:'C396',name:'迷迭香'},
    {cropId:'C397',name:'百里香'},{cropId:'C398',name:'牛至'},{cropId:'C399',name:'鼠尾草'},{cropId:'C400',name:'番红花'}
  ];

  var ALIAS_MAP = {
    '番茄':['西红柿','tomato'],'西红柿':['番茄'],'马铃薯':['土豆','洋芋'],'土豆':['马铃薯','洋芋'],
    '红薯':['地瓜','番薯','甘薯'],'地瓜':['红薯'],'番薯':['红薯','地瓜'],
    '辣椒':['青椒','海椒'],'青椒':['辣椒'],'大白菜':['白菜'],'白菜':['大白菜'],
    '萝卜':['莱菔'],'胡萝卜':['红萝卜'],'红萝卜':['胡萝卜'],'洋葱':['圆葱'],
    '大蒜':['蒜','蒜头'],'韭菜':['韭'],'芹菜':['旱芹'],'菠菜':['波斯菜'],
    '黄瓜':['青瓜'],'南瓜':['倭瓜'],'冬瓜':['白瓜'],'丝瓜':['水瓜'],
    '茄子':['矮瓜'],'豆角':['豇豆'],'豌豆':['荷兰豆'],'花生':['落花生'],
    '玉米':['苞谷','玉蜀黍'],'苞谷':['玉米'],'水稻':['稻','稻谷'],'小麦':['麦'],
    '大豆':['黄豆','毛豆'],'黄豆':['大豆','毛豆'],'油菜':['油菜籽'],
    '芝麻':['胡麻'],'高粱':['蜀黍'],'谷子':['小米'],'小米':['谷子'],
    '棉花':['棉'],'茶':['茶叶'],'茶叶':['茶'],'甘蔗':['蔗'],
    '苹果':['苹'],'梨':['梨子'],'桃':['桃子'],'葡萄':['提子'],
    '柑橘':['橘子','橙子'],'橘子':['柑橘'],'橙子':['橙','柑橘'],
    '香蕉':['芭蕉'],'草莓':['士多啤梨'],'西瓜':['水瓜'],'甜瓜':['哈密瓜'],
    '哈密瓜':['甜瓜'],'猕猴桃':['奇异果'],'奇异果':['猕猴桃'],
    '樱桃':['车厘子'],'车厘子':['樱桃'],'蓝莓':['蓝梅'],'核桃':['胡桃'],
    '板栗':['栗子'],'栗子':['板栗'],'柿子':['柿'],'枣':['红枣'],'红枣':['枣'],
    '芒果':['杧果'],'荔枝':['荔'],'龙眼':['桂圆'],'桂圆':['龙眼'],
    '柚子':['柚'],'杨梅':['梅'],'李子':['李'],'杏':['杏子'],
    '石榴':['安石榴'],'芋头':['芋'],'山药':['薯蓣'],'生姜':['姜'],
    '莴笋':['莴苣'],'空心菜':['蕹菜'],'蕹菜':['空心菜'],'芫荽':['香菜'],
    '香菜':['芫荽'],'花椰菜':['菜花'],'菜花':['花椰菜'],'西蓝花':['青花菜'],
    '青花菜':['西蓝花'],'苦瓜':['凉瓜'],'芦笋':['竹笋'],'薏米':['薏苡仁'],
    '荞麦':['荞'],'燕麦':['雀麦'],'向日葵':['葵花'],'葵花':['向日葵'],
    '桑':['桑树'],'松':['松树'],'杨':['杨树'],'柳':['柳树'],
    '豇豆':['豆角'],'毛豆':['大豆','黄豆'],'油菜籽':['油菜'],
    '蒜':['大蒜','蒜头'],'蒜头':['大蒜'],'麦':['小麦'],
    '稻':['水稻','稻谷'],'稻谷':['水稻'],'棉':['棉花'],
    '橙':['橙子','柑橘'],'梨子':['梨'],'桃子':['桃'],
    '杏子':['杏'],'柚':['柚子'],'柿':['柿子'],'荔':['荔枝'],
    '槟榔':['槟'],'芋':['芋头'],'姜':['生姜'],
    '苋菜':['苋'],'茼蒿':['蒿'],'茴香':['小茴香'],
    '芥蓝':['甘蓝'],'甘蓝':['芥蓝'],'秋葵':['黄秋葵'],
    '佛手瓜':['隼人瓜'],'莙荙菜':['牛皮菜']
  };

  function normalize(name) {
    return (typeof name === 'string' ? name : '').trim();
  }

  function isCropId(value) {
    return CROP_IDS.indexOf(value) !== -1;
  }

  function getCropByName(name) {
    var n = normalize(name);
    if (!n) return undefined;
    for (var i = 0; i < CROPS.length; i += 1) {
      if (CROPS[i].name === n) return CROPS[i];
    }
    return undefined;
  }

  function resolveCropId(name) {
    var n = normalize(name);
    if (!n) return null;
    if (isCropId(n)) return n;
    var exact = getCropByName(n);
    if (exact && exact.cropId) return exact.cropId;
    var best = null;
    for (var i = 0; i < CROPS.length; i += 1) {
      var c = CROPS[i];
      if (!c.cropId) continue;
      if (c.name.indexOf(n) !== -1 || n.indexOf(c.name) !== -1) {
        if (!best || c.name.length > best.name.length) best = c;
      }
    }
    if (best) return best.cropId;
    for (var kw in CROP_KEYWORDS) {
      if (Object.prototype.hasOwnProperty.call(CROP_KEYWORDS, kw) && n.indexOf(kw) !== -1) {
        return CROP_KEYWORDS[kw];
      }
    }
    return null;
  }

  function buildCropParam(name) {
    var n = normalize(name);
    var id = resolveCropId(n);
    if (id) return id;
    if (n) return n;
    return CROPS[0].cropId;
  }

  function editDistance(a, b) {
    if (a === b) return 0;
    var la = a.length, lb = b.length;
    if (la === 0) return lb;
    if (lb === 0) return la;
    var prev = [], curr = [];
    for (var j = 0; j <= lb; j++) prev[j] = j;
    for (var i = 1; i <= la; i++) {
      curr[0] = i;
      for (j = 1; j <= lb; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      }
      prev = curr.slice();
    }
    return prev[lb];
  }

  function matchCrop(keyword) {
    var kw = normalize(keyword);
    if (!kw) return [];
    var lower = kw.toLowerCase();
    var scored = [];
    var seen = {};
    function push(name, score) {
      if (seen[name]) return;
      seen[name] = 1;
      scored.push({ name: name, score: score });
    }
    for (var i = 0; i < CROP_LIST_ALL.length; i++) {
      var c = CROP_LIST_ALL[i];
      var n = c.name;
      if (n === kw) { push(n, 0); continue; }
      if (ALIAS_MAP[n]) {
        for (var k = 0; k < ALIAS_MAP[n].length; k++) {
          if (ALIAS_MAP[n][k] === kw || ALIAS_MAP[n][k] === lower) { push(n, 1); break; }
        }
      }
      if (n.indexOf(kw) !== -1) { push(n, 2); continue; }
      if (ALIAS_MAP[n]) {
        for (k = 0; k < ALIAS_MAP[n].length; k++) {
          if (ALIAS_MAP[n][k].indexOf(kw) !== -1) { push(n, 3); break; }
        }
      }
      var ed = editDistance(kw, n);
      if (ed <= 2) { push(n, 10 + ed); continue; }
      if (ALIAS_MAP[n]) {
        for (k = 0; k < ALIAS_MAP[n].length; k++) {
          var ed2 = editDistance(kw, ALIAS_MAP[n][k]);
          if (ed2 <= 2) { push(n, 10 + ed2); break; }
        }
      }
    }
    scored.sort(function (a, b) { return a.score - b.score; });
    return scored.slice(0, 8).map(function (s) { return s.name; });
  }

  window.CropMap = {
    CROP_IDS: CROP_IDS,
    CROPS: CROPS,
    CROP_KEYWORDS: CROP_KEYWORDS,
    CROP_LIST_ALL: CROP_LIST_ALL,
    ALIAS_MAP: ALIAS_MAP,
    getCropByName: getCropByName,
    resolveCropId: resolveCropId,
    buildCropParam: buildCropParam,
    matchCrop: matchCrop,
    editDistance: editDistance
  };
})();

/* ==== shared/utils/storage.js ==== */

(function () {
  var KEY = 'agritime.history.v1';
  var MAX = 20;

  function getStore() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
    } catch (e) { /* 隐私模式等场景访问抛错 */ }
    return null;
  }

  function safeParse(raw) {
    if (!raw) return [];
    try {
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      return arr.filter(function (r) { return r && typeof r === 'object'; });
    } catch (e) {
      return [];
    }
  }

  function trim(v) {
    return typeof v === 'string' ? v.trim() : '';
  }

  function list(store) {
    var s = store || getStore();
    if (!s) return [];
    try {
      return safeParse(s.getItem(KEY)).slice(0, MAX);
    } catch (e) {
      return [];
    }
  }

  function add(record, store) {
    var s = store || getStore();
    if (!s || !record) return list(s);
    var entry = {
      cropName: trim(record.cropName),
      sowDate: trim(record.sowDate),
      location: trim(record.location)
    };
    if (!entry.cropName && !entry.sowDate && !entry.location) return list(s);
    try {
      var arr = list(s).filter(function (r) {
        return !(r.cropName === entry.cropName && r.sowDate === entry.sowDate && r.location === entry.location);
      });
      arr.unshift(entry);
      arr = arr.slice(0, MAX);
      s.setItem(KEY, JSON.stringify(arr));
      return arr;
    } catch (e) {
      return list(s);
    }
  }

  function clear(store) {
    var s = store || getStore();
    if (!s) return;
    try { s.removeItem(KEY); } catch (e) { /* 忽略 */ }
  }

  function remove(index, store) {
    var s = store || getStore();
    if (!s) return [];
    try {
      var arr = list(s);
      if (index >= 0 && index < arr.length) arr.splice(index, 1);
      s.setItem(KEY, JSON.stringify(arr));
      return arr;
    } catch (e) {
      return list(s);
    }
  }

  var api = { KEY: KEY, MAX: MAX, list: list, add: add, clear: clear, remove: remove };

  if (typeof window !== 'undefined') window.HistoryStore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();

/* ==== pages/photo-capture.js ==== */

(function () {
  var FALLBACK_TIMEOUT_MS = 25000;


  var state = { onConfirm: null, controller: null, seq: 0 };

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function injectStyle() {
    if (document.getElementById('pc-style')) return;
    var style = document.createElement('style');
    style.id = 'pc-style';
    style.textContent = [
      '.pc-mask{position:fixed;inset:0;z-index:1000;display:flex;align-items:flex-end;background:rgba(28,38,26,.42);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);animation:pc-fade .2s ease}',
      '.pc-panel{width:100%;max-width:460px;margin:0 auto;padding:12px 18px calc(22px + env(safe-area-inset-bottom));background:var(--card,#fffdf7);border-radius:24px 24px 0 0;box-shadow:0 -14px 40px rgba(28,38,26,.28);animation:pc-rise .28s cubic-bezier(.2,.8,.3,1)}',
      '.pc-grip{width:40px;height:4px;border-radius:999px;background:var(--line,#e4ddcb);margin:0 auto 14px}',
      '.pc-title{font-size:19px;font-weight:800;letter-spacing:1px;color:var(--ink,#23301f);margin-bottom:4px}',
      '.pc-status{font-size:13.5px;color:var(--muted,#8b9382);margin-bottom:14px;line-height:1.5;display:flex;align-items:center;gap:8px}',
      '.pc-candidate{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:14px;margin-bottom:10px;background:#f7f3e8;border:1.5px solid var(--line,#e4ddcb);border-radius:14px;font-family:inherit;text-align:left}',
      '.pc-candidate:active{background:var(--leaf-soft,#e6f0e3);border-color:var(--leaf-2,#3f8f56)}',
      '.pc-cand-main{flex:1;min-width:0}',
      '.pc-cand-name{display:block;font-size:17px;font-weight:700;color:var(--ink,#23301f);margin-bottom:6px}',
      '.pc-bar{height:5px;border-radius:999px;background:rgba(63,143,86,.16);overflow:hidden}',
      '.pc-bar i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,var(--leaf-2,#3f8f56),var(--sun,#d99b2b))}',
      '.pc-conf{flex:none;font-size:15px;font-weight:800;color:var(--leaf,#2f6b40);font-variant-numeric:tabular-nums}',
      '.pc-input{width:100%;font-family:inherit;font-size:16px;padding:13px;color:var(--ink,#23301f);background:#fbf8f0;border:1.5px solid var(--line,#e4ddcb);border-radius:12px;margin:8px 0 12px}',
      '.pc-input:focus{outline:none;border-color:var(--leaf-2,#3f8f56);box-shadow:0 0 0 4px rgba(63,143,86,.14)}',
      '.pc-actions{display:flex;gap:10px;margin-top:6px}',
      '.pc-btn{flex:1;display:flex;align-items:center;justify-content:center;gap:7px;font-family:inherit;font-size:16px;font-weight:700;letter-spacing:.5px;padding:14px;border-radius:13px;border:none}',
      '.pc-btn.primary{color:#fff;background:linear-gradient(155deg,var(--leaf-2,#3f8f56),var(--leaf,#2f6b40));box-shadow:0 12px 22px -12px rgba(47,107,64,.8)}',
      '.pc-btn.ghost{color:var(--ink-soft,#55634e);background:transparent;border:1.5px solid var(--line,#e4ddcb)}',
      '.pc-btn:disabled{opacity:.55}',
      '.pc-hidden{display:none}',
      '.pc-spinner{width:16px;height:16px;flex:none;border:2.5px solid rgba(63,143,86,.25);border-top-color:var(--leaf-2,#3f8f56);border-radius:50%;animation:pc-spin .7s linear infinite}',
      '@keyframes pc-spin{to{transform:rotate(360deg)}}',
      '@keyframes pc-fade{from{opacity:0}to{opacity:1}}',
      '@keyframes pc-rise{from{transform:translateY(24px)}to{transform:none}}'
    ].join('');
    document.head.appendChild(style);
  }

  function close() {
    if (state.controller) state.controller.abort();
    state.controller = null;
    var mask = document.getElementById('pc-mask');
    if (mask) mask.remove();
  }

  function buildOverlay() {
    injectStyle();
    var mask = el('div', 'pc-mask');
    mask.id = 'pc-mask';
    mask.addEventListener('click', function (e) { if (e.target === mask) close(); });

    var panel = el('div', 'pc-panel');
    panel.appendChild(el('div', 'pc-grip'));
    panel.appendChild(el('div', 'pc-title', '拍照识别作物'));

    var captureInput = el('input');
    captureInput.type = 'file';
    captureInput.accept = 'image/*';
    captureInput.setAttribute('capture', 'environment');
    captureInput.className = 'pc-hidden';
    panel.appendChild(captureInput);

    var uploadInput = el('input');
    uploadInput.type = 'file';
    uploadInput.accept = 'image/*';
    uploadInput.className = 'pc-hidden';
    panel.appendChild(uploadInput);

    var status = el('div', 'pc-status', '拍照或选图，识别只给候选，需你点一下确认');
    panel.appendChild(status);

    var candidatesBox = el('div');
    panel.appendChild(candidatesBox);

    var fallbackBox = el('div', 'pc-hidden');
    panel.appendChild(fallbackBox);

    var actions = el('div', 'pc-actions');
    var captureBtn = el('button', 'pc-btn primary', '拍照');
    var uploadBtn = el('button', 'pc-btn primary', '上传 / 选图');
    var cancelBtn = el('button', 'pc-btn ghost', '取消');
    actions.appendChild(captureBtn);
    actions.appendChild(uploadBtn);
    actions.appendChild(cancelBtn);
    panel.appendChild(actions);

    mask.appendChild(panel);
    document.body.appendChild(mask);

    var actionBtns = [captureBtn, uploadBtn];
    cancelBtn.addEventListener('click', close);
    captureBtn.addEventListener('click', function () { captureInput.click(); });
    uploadBtn.addEventListener('click', function () { uploadInput.click(); });

    function shrinkDataUrl(dataUrl, maxEdge, quality, cb) {
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
        var canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((img.width || 1) * scale));
        canvas.height = Math.max(1, Math.round((img.height || 1) * scale));
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        var out = canvas.toDataURL('image/jpeg', quality);
        while (out.length > 360000 && quality > 0.35) {
          quality = Math.max(0.35, quality - 0.15);
          out = canvas.toDataURL('image/jpeg', quality);
        }
        cb(out, true);
      };
      img.onerror = function () { cb(dataUrl, false); };
      img.src = dataUrl;
    }

    function handleFile(input) {
      var file = input.files && input.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        shrinkDataUrl(reader.result, 1024, 0.72, function (small, decoded) {
          if (!decoded && String(small).length > 500000) {
            status.textContent = '图片格式不支持或超过 512KB，请换一张 JPG/PNG';
            showFallback('也可手动搜索作物品种', fallbackBox, state.onConfirm);
            return;
          }
          runRecognition(small, status, candidatesBox, fallbackBox, actionBtns);
        });
      };
      reader.readAsDataURL(file);
    }
    captureInput.addEventListener('change', function () { handleFile(captureInput); });
    uploadInput.addEventListener('change', function () { handleFile(uploadInput); });

    return { status: status, candidatesBox: candidatesBox, fallbackBox: fallbackBox, captureInput: captureInput, uploadInput: uploadInput, actionBtns: actionBtns };
  }

  function renderCandidates(list, candidatesBox, onConfirm) {
    candidatesBox.innerHTML = '';
    list.forEach(function (c) {
      var btn = el('button', 'pc-candidate');
      var main = el('div', 'pc-cand-main');
      main.appendChild(el('span', 'pc-cand-name', c.crop));
      var bar = el('div', 'pc-bar');
      var fill = el('i');
      fill.style.width = Math.round(c.confidence * 100) + '%';
      bar.appendChild(fill);
      main.appendChild(bar);
      var conf = el('span', 'pc-conf', Math.round(c.confidence * 100) + '%');
      btn.appendChild(main);
      btn.appendChild(conf);
      btn.addEventListener('click', function () {
        var crop = c.crop;
        close();
        if (onConfirm) onConfirm(crop, c.confidence);
      });
      candidatesBox.appendChild(btn);
    });
  }

  function showFallback(message, fallbackBox, onConfirm) {
    fallbackBox.className = '';
    fallbackBox.innerHTML = '';
    fallbackBox.appendChild(el('div', 'pc-status', message));
    var input = el('input', 'pc-input');
    input.placeholder = '手动输入或搜索作物品种';
    var confirmBtn = el('button', 'pc-btn primary', '确认');
    var row = el('div', 'pc-actions');
    row.appendChild(confirmBtn);
    fallbackBox.appendChild(input);
    fallbackBox.appendChild(row);
    confirmBtn.addEventListener('click', function () {
      var value = input.value.trim();
      if (!value) return;
      close();
      if (onConfirm) onConfirm(value, null);
    });
    input.focus();
  }

  function setStatusSpinner(status, text) {
    status.innerHTML = '';
    status.appendChild(el('span', 'pc-spinner'));
    status.appendChild(el('span', null, text));
  }

  function setDisabled(btns, disabled) {
    (btns || []).forEach(function (b) { b.disabled = disabled; });
  }

  function runRecognition(image, status, candidatesBox, fallbackBox, actionBtns) {
    candidatesBox.innerHTML = '';
    fallbackBox.className = 'pc-hidden';
    setStatusSpinner(status, '正在识别…');
    setDisabled(actionBtns, true);

    if (state.controller) state.controller.abort();  // 新识别开始，旧候选不能再渲染
    var seq = ++state.seq;
    var controller = new AbortController();
    state.controller = controller;
    var timer = setTimeout(function () { controller.abort(); }, FALLBACK_TIMEOUT_MS);

    fetch('/api/recognition', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: image }),
      signal: controller.signal
    })
      .then(function (res) { if (!res.ok) throw new Error('识别服务返回 ' + res.status); return res.json(); })
      .then(function (data) {
        clearTimeout(timer);
        if (seq !== state.seq) return;
        setDisabled(actionBtns, false);
        if (!data.candidates || data.candidates.length === 0) {
          status.textContent = data.message || '未识别出品种，请手动搜索';
          showFallback('未识别出品种，请手动搜索', fallbackBox, state.onConfirm);
          return;
        }
        if (data.degraded) {
          status.textContent = '本地兜底候选，非真实识别；请务必人工确认';
        } else {
          status.textContent = '请点一下确认品种（识别只缩小范围，替你做的决定不做数）';
        }
        renderCandidates(data.candidates, candidatesBox, state.onConfirm);
      })
      .catch(function (err) {
        clearTimeout(timer);
        if (seq !== state.seq) return;
        setDisabled(actionBtns, false);
        var aborted = err && err.name === 'AbortError';
        status.textContent = aborted ? '识别超时，请重试或手动搜索' : '该功能需要后端服务支持，暂不可用';
        showFallback('也可手动搜索作物品种', fallbackBox, state.onConfirm);
      });
  }

  function open(onConfirm, prefer) {
    state.onConfirm = onConfirm;
    var refs = buildOverlay();
    if (prefer === 'capture' && refs.captureInput) refs.captureInput.click();
    else if (prefer === 'upload' && refs.uploadInput) refs.uploadInput.click();
  }

  window.PhotoCapture = { open: open };
})();

/* ==== assets/js/weather-visual.js ==== */

(function () {
  var OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';
  var REQUEST_TIMEOUT_MS = 8000;
  var WEATHER_BG_PATH = '../assets/weather-bg/';
  var DEFAULT_LAT = 39.9042;
  var DEFAULT_LON = 116.4074;
  var DEFAULT_LOC_NAME = '当前位置';
  var GEONAME_TIMEOUT_MS = 2500;
  var GEONAME_BUDGET_MS = 3000;

  var WMO_MAP = {
    0: 'sunny', 1: 'sunny', 2: 'cloudy', 3: 'cloudy',
    45: 'cloudy', 48: 'cloudy',
    51: 'rain', 53: 'rain', 55: 'rain',
    56: 'rain', 57: 'rain',
    61: 'rain', 63: 'rain', 65: 'rain',
    66: 'rain', 67: 'rain',
    71: 'snow', 73: 'snow', 75: 'snow',
    77: 'snow',
    80: 'rain', 81: 'rain', 82: 'rain',
    85: 'snow', 86: 'snow',
    95: 'rain', 96: 'rain', 99: 'rain'
  };

  var WEATHER_LABEL = {
    sunny: '晴', rain: '雨', cloudy: '多云', snow: '雪', default: '未知'
  };

  var WEATHER_ICON = {
    sunny: '☀️', rain: '🌧️', cloudy: '☁️', snow: '🌨️', default: '🌡️'
  };

  function normalizeWeather(code) {
    if (typeof code !== 'number' || isNaN(code)) return 'default';
    return WMO_MAP[code] || 'default';
  }

  function inferSeason(month) {
    if (month >= 3 && month <= 5) return 'spring';
    if (month >= 6 && month <= 8) return 'summer';
    if (month >= 9 && month <= 11) return 'autumn';
    return 'winter';
  }

  function getLocationByIP() {
    return fetchIpApi('/api/geo/ip', 4000).then(function (r) {
      if (r) return r;
      return fetchIpApi('https://ipinfo.io/json', 5000);
    }).then(function (r) {
      if (r) r.source = 'ip';
      return r;
    });
  }

  function fetchIpApi(url, timeoutMs) {
    return new Promise(function (resolve) {
      var controller = new AbortController();
      var timer = setTimeout(function () { controller.abort(); }, timeoutMs);
      fetch(url, { signal: controller.signal })
        .then(function (r) { clearTimeout(timer); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (body) {
          var data = (body && body.data && typeof body.data === 'object') ? body.data : body;
          var lat = parseFloat(data && data.lat);
          var lon = parseFloat(data && data.lon);
          if (!isFinite(lat) && data && data.loc) {
            var parts = String(data.loc).split(',');
            lat = parseFloat(parts[0]);
            lon = parseFloat(parts[1]);
          }
          if (isFinite(lat) && isFinite(lon)) {
            resolve({ lat: lat, lon: lon, name: data.city || data.region || null });
          } else {
            resolve(null);
          }
        })
        .catch(function () { clearTimeout(timer); resolve(null); });
    });
  }


  function getLocation() {
    return new Promise(function (resolve) {
      if (window.Prefs && window.Prefs.get('location') === false) { getLocationByIP().then(resolve); return; }
      if (!navigator.geolocation) { getLocationByIP().then(resolve); return; }
      navigator.geolocation.getCurrentPosition(
        function (pos) {
          resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude, source: 'gps' });
        },
        function () { getLocationByIP().then(resolve); },
        { timeout: 5000, maximumAge: 600000 }
      );
    });
  }

  function isChinese(s) { return /[\u4e00-\u9fa5]/.test(s || ''); }

  function lookupChineseName(raw, lat, lon) {
    if (!raw) return Promise.resolve(null);
    if (isChinese(raw)) return Promise.resolve(raw);
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, GEONAME_TIMEOUT_MS);
    return fetch('/api/geo/search?q=' + encodeURIComponent(raw)
        + '&lat=' + lat + '&lon=' + lon, { signal: controller.signal })
      .then(function (r) { clearTimeout(timer); return r.ok ? r.json() : null; })
      .then(function (body) {
        var items = (body && body.data && body.data.items) || [];
        for (var i = 0; i < items.length; i += 1) {
          var it = items[i] || {};
          if (!isChinese(it.title)) continue;
          var addr = it.address || '';
          if (addr && addr.indexOf(it.title) < 0 && addr.indexOf('·') < 0) return addr + it.title;
          return it.title;
        }
        return null;
      })
      .catch(function () { clearTimeout(timer); return null; });
  }

  function reverseName(lat, lon) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, GEONAME_TIMEOUT_MS);
    return fetch('/api/geo/reverse?lat=' + lat + '&lon=' + lon, { signal: controller.signal })
      .then(function (r) { clearTimeout(timer); return r.ok ? r.json() : null; })
      .then(function (body) {
        var d = (body && body.data) || {};
        var name = d.city || d.district || d.name || '';
        return isChinese(name) ? name : null;
      })
      .catch(function () { clearTimeout(timer); return null; });
  }

  function resolvePlaceName(loc, lat, lon) {
    if (loc && loc.name) return lookupChineseName(loc.name, lat, lon);
    return reverseName(lat, lon).then(function (n) {
      if (n) return n;
      return getLocationByIP().then(function (ip) {
        return ip && ip.name ? lookupChineseName(ip.name, lat, lon) : null;
      });
    });
  }

  function withTimeout(p, ms) {
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        resolve(null);
      }, ms);
      p.then(function (v) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(v);
      });
    });
  }

  function requestJson(url, timeoutMs) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, timeoutMs);
    return fetch(url, { signal: controller.signal })
      .then(function (r) {
        clearTimeout(timer);
        if (!r.ok) return null;
        return r.json();
      })
      .catch(function () {
        clearTimeout(timer);
        return null;
      });
  }

  function fetchWeather(lat, lon) {
    var qs = '?latitude=' + lat + '&longitude=' + lon +
      '&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m' +
      '&daily=sunrise,sunset&timezone=auto';
    return requestJson('/api/weather/now' + qs, REQUEST_TIMEOUT_MS).then(function (d) {
      if (d && d.current) { window.__weatherSource = 'proxy'; return d; }
      return requestJson(OPEN_METEO_URL + qs, REQUEST_TIMEOUT_MS).then(function (d2) {
        window.__weatherSource = d2 && d2.current ? 'direct' : 'none';
        return d2;
      });
    });
  }

  function buildWeatherInfo(data) {
    if (!data || !data.current) return null;
    var c = data.current;
    var code = c.weather_code;
    var weather = normalizeWeather(code);
    var month = new Date().getMonth() + 1;
    return {
      temp: c.temperature_2m,
      humidity: c.relative_humidity_2m,
      windSpeed: c.wind_speed_10m,
      windDirection: c.wind_direction_10m,
      weather: weather,
      label: WEATHER_LABEL[weather] || '未知',
      season: inferSeason(month),
      weathercode: code
    };
  }

  function farmAdvice(info) {
    if (!info) return null;
    var t = info.temp, hum = info.humidity, wind = info.windSpeed, w = info.weather;
    if (w === 'rain') return { level: 'no', text: '今日有雨，不宜喷药施肥，药液会被冲走' };
    if (w === 'snow') return { level: 'no', text: '今日有雪，田间作业暂停，注意棚室保温' };
    if (wind != null && wind >= 20) {
      return { level: 'no', text: '今日风大（' + Math.round(wind) + 'km/h），不宜喷药，药液易飘移' };
    }
    if (t != null && t <= 5) return { level: 'no', text: '今日气温低，药效起得慢，喷药可等回暖' };
    if (t != null && t >= 33) return { level: 'care', text: '今日高温，避开正午喷药，防药害和中暑' };
    if (hum != null && hum >= 85) return { level: 'care', text: '今日湿度偏高，病害易发，注意查田排湿' };
    if (hum != null && hum <= 30) return { level: 'care', text: '今日空气干燥，旱地注意保墒，喷药宜傍晚' };
    return { level: 'ok', text: '今日适宜喷药、施肥和田间作业' };
  }

  function windDirectionLabel(deg) {
    if (deg == null || !isFinite(Number(deg))) return '';
    var labels = ['北风', '东北风', '东风', '东南风', '南风', '西南风', '西风', '西北风'];
    return labels[Math.round((((Number(deg) % 360) + 360) % 360) / 45) % 8];
  }

  function renderCard(info, locationName, advice) {
    var card = document.getElementById('weather-card');
    if (!card) return;
    var now = new Date();
    var dateEl = document.getElementById('weather-date');
    if (dateEl) dateEl.textContent = (now.getMonth() + 1) + '月' + now.getDate() + '日 ' + ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()];
    if (!info) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    card.setAttribute('data-weather', info.weather);
    card.setAttribute('data-season', info.season);
    var loc = document.getElementById('weather-loc');
    var temp = document.getElementById('weather-temp');
    var desc = document.getElementById('weather-desc');
    var extra = document.getElementById('weather-extra');
    if (loc) {
      loc.textContent = locationName ? '当前 ' + locationName : '--';
      loc.title = '按设备或网络定位显示，与下方填写的「所在地」无关';
    }
    if (temp) temp.textContent = (info.temp != null ? Math.round(info.temp) + '°' : '--°');
    if (desc) desc.textContent = (WEATHER_ICON[info.weather] || '') + ' ' + info.label;
    if (extra) {
      var wind = windDirectionLabel(info.windDirection);
      var bits = [];
      if (info.humidity != null) bits.push('湿度' + info.humidity + '%');
      if (info.windSpeed != null) bits.push((wind ? wind + ' ' : '') + Math.round(info.windSpeed) + 'km/h');
      extra.textContent = bits.join(' · ');
    }
    renderFarmAdvice(advice || farmAdvice(info));
  }

  function renderFarmAdvice(advice) {
    var el = document.getElementById('weather-farm');
    if (!el) return;
    if (!advice || !advice.text) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.className = 'weather-farm weather-farm--' + advice.level;
    el.textContent = advice.text;
  }

  function applyTheme(weather, season) {
    var main = document.querySelector('.page--home');
    if (!main) return;
    main.setAttribute('data-weather', weather || 'default');
    main.setAttribute('data-season', season || 'auto');
  }

  function judgeDayNight() {
    var now = new Date();
    var cur = now.getHours() * 60 + now.getMinutes();
    var sd = typeof window !== 'undefined' ? window.__sunData : null;
    var rise = sd && sd.sunrise != null ? sd.sunrise : 6 * 60;
    var set = sd && sd.sunset != null ? sd.sunset : 18 * 60;
    return (cur >= rise && cur < set) ? 'day' : 'night';
  }

  function applyBackground(weather) {
    var bg = document.getElementById('weather-bg-layer');
    if (!bg) return;
    var w = weather || 'default';
    var dn = judgeDayNight();
    var main = document.querySelector('.page--home');
    if (main) main.setAttribute('data-daynight', dn);
    var suffix = (dn === 'night' && w !== 'default') ? '-night' : '';
    bg.style.backgroundImage = "url('" + WEATHER_BG_PATH + w + suffix + ".svg')";
  }

  function notifyReady() {
    document.dispatchEvent(new CustomEvent('weather-ready'));
  }

  function fallback() {
    applyTheme('default', 'auto');
    applyBackground('default');
    var card = document.getElementById('weather-card');
    if (card) {
      card.hidden = false;
      card.setAttribute('data-weather', 'default');
      card.setAttribute('data-season', 'auto');
      var loc = document.getElementById('weather-loc');
      var dateEl = document.getElementById('weather-date');
      var now = new Date();
      if (dateEl) dateEl.textContent = (now.getMonth() + 1) + '月' + now.getDate() + '日 ' + ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()];
      var temp = document.getElementById('weather-temp');
      var desc = document.getElementById('weather-desc');
      var extra = document.getElementById('weather-extra');
      if (loc) loc.textContent = DEFAULT_LOC_NAME;
      if (temp) temp.textContent = '--°';
      if (desc) desc.textContent = '天气数据暂不可用';
      if (extra) extra.textContent = '';
      renderFarmAdvice(null);
    }
    notifyReady();
  }

  function notifyLocated(detail) {
    document.dispatchEvent(new CustomEvent('weather-located', { detail: detail }));
  }

  function init() {
    var card = document.getElementById('weather-card');
    if (!card) { notifyReady(); return; }
    var readyCalled = false;
    function ensureReady() { if (!readyCalled) { readyCalled = true; notifyReady(); } }
    setTimeout(ensureReady, 8000);
    getLocation().then(function (loc) {
      var lat = loc ? loc.lat : DEFAULT_LAT;
      var lon = loc ? loc.lon : DEFAULT_LON;
      Promise.all([
        fetchWeather(lat, lon),
        withTimeout(resolvePlaceName(loc, lat, lon), GEONAME_BUDGET_MS)
      ]).then(function (arr) {
        var data = arr[0];
        var zhName = arr[1];
        var info = buildWeatherInfo(data);
        if (!info) { fallback(); ensureReady(); return; }
        var rawName = (loc && loc.name) || null;
        renderCard(info, zhName || rawName || DEFAULT_LOC_NAME);
        applyTheme(info.weather, info.season);
        applyBackground(info.weather);
        if (data && data.daily && window.TimePeriod) {
          var sr = window.TimePeriod.parseSunTime(data.daily.sunrise && data.daily.sunrise[0]);
          var ss = window.TimePeriod.parseSunTime(data.daily.sunset && data.daily.sunset[0]);
          window.TimePeriod.applySunData(sr, ss);
        }
        if (loc) {
          var placeName = zhName || rawName || null;
          if (loc.source === 'gps') {
            window.__lastLocation = { lat: lat, lon: lon, name: placeName, source: 'gps', ts: Date.now() };
          }
          if (placeName) notifyLocated({ lat: lat, lon: lon, name: placeName, source: loc.source });
        }
        ensureReady();
      });
    });
  }

  if (typeof window !== 'undefined') {
    window.WeatherVisual = {
      init: init,
      normalizeWeather: normalizeWeather,
      inferSeason: inferSeason,
      farmAdvice: farmAdvice
    };
    if (document.readyState !== 'loading') { init(); }
    else { document.addEventListener('DOMContentLoaded', init); }
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      normalizeWeather: normalizeWeather,
      inferSeason: inferSeason,
      buildWeatherInfo: buildWeatherInfo,
      farmAdvice: farmAdvice,
      lookupChineseName: lookupChineseName
    };
  }
})();

/* ==== assets/js/time-period.js ==== */

(function () {
  var DEFAULT_SUNRISE = 6 * 60;
  var DEFAULT_SUNSET = 18 * 60;

  function parseSunTime(str) {
    if (!str || typeof str !== 'string') return null;
    var parts = str.split('T');
    if (parts.length < 2) return null;
    var time = parts[1].split('+')[0].split('-')[0];
    var h = parseInt(time.split(':')[0], 10);
    var m = parseInt(time.split(':')[1], 10);
    if (isNaN(h) || isNaN(m)) return null;
    return h * 60 + m;
  }

  function judgeTimePeriod(now, sunrise, sunset) {
    var cur = now.getHours() * 60 + now.getMinutes();
    var rise = (sunrise != null) ? sunrise : DEFAULT_SUNRISE;
    var set = (sunset != null) ? sunset : DEFAULT_SUNSET;
    if (set <= rise) set = rise + 12 * 60;
    var afternoonEnd = set - 120;
    if (afternoonEnd < 14 * 60) afternoonEnd = 14 * 60 + 60;
    if (cur >= rise && cur < 8 * 60) return 'morning';
    if (cur >= 8 * 60 && cur < 11 * 60) return 'forenoon';
    if (cur >= 11 * 60 && cur < 14 * 60) return 'noon';
    if (cur >= 14 * 60 && cur < afternoonEnd) return 'afternoon';
    if (cur >= afternoonEnd && cur < 22 * 60) return 'evening';
    return 'night';
  }

  function applyTimePeriod(period) {
    var main = document.querySelector('.page--home');
    if (main) main.setAttribute('data-timeperiod', period || 'default');
    var tl = document.querySelector('.page--timeline');
    if (tl) tl.setAttribute('data-timeperiod', period || 'default');
  }

  function applySunData(sunrise, sunset) {
    if (typeof window !== 'undefined') {
      window.__sunData = { sunrise: sunrise, sunset: sunset };
    }
    var now = new Date();
    var period = judgeTimePeriod(now, sunrise, sunset);
    applyTimePeriod(period);
    return period;
  }

  function fallbackPeriod() {
    var now = new Date();
    var period = judgeTimePeriod(now, null, null);
    applyTimePeriod(period);
    return period;
  }

  var updateTimer = null;
  function init() {
    fallbackPeriod();
    if (updateTimer) clearInterval(updateTimer);
    updateTimer = setInterval(function () {
      var sd = typeof window !== 'undefined' ? window.__sunData : null;
      var p = sd ? judgeTimePeriod(new Date(), sd.sunrise, sd.sunset) : fallbackPeriod();
      applyTimePeriod(p);
    }, 60000);
  }

  if (typeof window !== 'undefined') {
    window.TimePeriod = { init: init, judgeTimePeriod: judgeTimePeriod, parseSunTime: parseSunTime, applyTimePeriod: applyTimePeriod, applySunData: applySunData, fallbackPeriod: fallbackPeriod };
    if (document.readyState !== 'loading') { init(); }
    else { document.addEventListener('DOMContentLoaded', init); }
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { judgeTimePeriod: judgeTimePeriod, parseSunTime: parseSunTime };
  }
})();

/* ==== assets/js/my-crops-store.js ==== */

(function () {
  var KEY = 'agritime.my-crops.v1';
  var MAX = 200;

  function getStore() {
    try { return typeof localStorage !== 'undefined' ? localStorage : null; }
    catch (e) { return null; }
  }

  function list(store) {
    var s = store || getStore();
    if (!s) return [];
    try {
      var raw = s.getItem(KEY);
      if (!raw) return [];
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function save(arr, store) {
    var s = store || getStore();
    if (!s) return false;
    try {
      s.setItem(KEY, JSON.stringify(arr));
      return true;
    } catch (e) { return false; }
  }

  function genId() {
    return 'mc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function add(record, store) {
    var s = store || getStore();
    if (!s) return null;
    try {
      var arr = list(s);
      var now = new Date().toISOString();
      var rec = Object.assign({}, record, {
        recordId: genId(),
        createdAt: now,
        updatedAt: now,
        photoHistory: record.photoHistory || []
      });
      arr.unshift(rec);
      if (arr.length > MAX) arr = arr.slice(0, MAX);
      save(arr, s);
      return rec;
    } catch (e) { return null; }
  }

  function update(recordId, patch, store) {
    var s = store || getStore();
    if (!s) return false;
    try {
      var arr = list(s);
      var found = false;
      arr = arr.map(function (r) {
        if (r.recordId === recordId) {
          found = true;
          return Object.assign({}, r, patch, { updatedAt: new Date().toISOString() });
        }
        return r;
      });
      if (found) save(arr, s);
      return found;
    } catch (e) { return false; }
  }

  function remove(recordId, store) {
    var s = store || getStore();
    if (!s) return false;
    try {
      var arr = list(s);
      var filtered = arr.filter(function (r) { return r.recordId !== recordId; });
      if (filtered.length === arr.length) return false;
      save(filtered, s);
      return true;
    } catch (e) { return false; }
  }

  function clear(store) {
    var s = store || getStore();
    if (!s) return;
    try { s.removeItem(KEY); } catch (e) {}
  }

  function getById(recordId, store) {
    var arr = list(store);
    return arr.filter(function (r) { return r.recordId === recordId; })[0] || null;
  }

  var api = { KEY: KEY, MAX: MAX, list: list, add: add, update: update, remove: remove, clear: clear, getById: getById };

  if (typeof window !== 'undefined') { window.MyCropsStore = api; }
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
})();

/* ==== assets/js/spray-plan-store.js ==== */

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

/* ==== assets/js/ui-state.js ==== */

(function () {
  'use strict';


  var COPY = {
    loading: '正在加载',
    slow: '网络有点慢，还在加载…',
    empty: '这里还没有内容，去添加一块地',
    error: '网络开了小差，重试',
    stale: '上游暂时不可用，显示上次结果',
    retry: '重试'
  };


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
      slowTimer = setTimeout(function () {
        if (state !== 'loading' || destroyed) return;
        var hint = el('p', 'ui-skel-slow', o.slowText || COPY.slow);
        box.appendChild(hint);
      }, 1200);
    }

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

    function paintSuccess(payload) {
      clear();
      box.removeAttribute('data-stale');
      setState('success');
      data = payload;
      if (typeof o.render === 'function') o.render(payload, box);
    }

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
      if (!text) {
        var node = clearBox(box);
        if (!node) return null;
        var skel = buildSkeleton('text', 3);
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

    guard: function () {
      UiState.__seq = (UiState.__seq || 0) + 1;
      var id = UiState.__seq;
      return { current: function () { return UiState.__seq === id; } };
    },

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


  UiState.machine = machine;
  UiState.skeleton = buildSkeleton;
  UiState.copy = COPY;
  window.UiState = UiState;
  window.UIState = UiState;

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

/* ==== assets/js/theme.js ==== */

(function () {
  var KEY = 'agritime.theme';

  var VALID = ['light', 'dark', 'paddy', 'wheat', 'rapeseed', 'terra', 'barn', 'amoled', 'system'];
  var DARK = { dark: 1, amoled: 1 };
  var META_COLOR = {
    light: '#f5f7f5',
    dark: '#0f1310',
    paddy: '#eef5ef',
    wheat: '#faf4e3',
    rapeseed: '#f9f8e2',
    terra: '#f7ece5',
    barn: '#f4e8d6',
    amoled: '#000000'
  };

  var LEGACY = { ocean: 'paddy', forest: 'paddy', sunset: 'wheat', sepia: 'barn' };

  function systemDark() {
    try {
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch (e) { return false; }
  }

  function resolve(pref) {
    if (LEGACY[pref]) pref = LEGACY[pref];   // 老 id 也能解析，别落到默认浅色
    if (pref === 'system' || !pref) return systemDark() ? 'dark' : 'light';
    return VALID.indexOf(pref) >= 0 && pref !== 'system' ? pref : 'light';
  }

  function isDark(resolved) {
    return DARK[resolved] === 1;
  }

  function apply(pref) {
    var resolved = resolve(pref);
    var root = document.documentElement;
    root.setAttribute('data-theme', resolved);
    root.style.colorScheme = isDark(resolved) ? 'dark' : 'light';
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', META_COLOR[resolved] || '#f5f7f5');
  }

  function get() {
    try {
      var v = localStorage.getItem(KEY);
      if (LEGACY[v]) {
        try { localStorage.setItem(KEY, LEGACY[v]); } catch (e2) { /* 忽略 */ }
        return LEGACY[v];
      }
      return VALID.indexOf(v) >= 0 ? v : 'system';
    } catch (e) { return 'system'; }
  }

  function set(pref) {
    if (VALID.indexOf(pref) < 0) pref = 'system';
    try { localStorage.setItem(KEY, pref); } catch (e) { /* 隐私模式下忽略 */ }
    apply(pref);
  }

  function init() {
    apply(get());
    if (window.matchMedia) {
      var mql = window.matchMedia('(prefers-color-scheme: dark)');
      var onChange = function () { if (get() === 'system') apply('system'); };
      if (mql.addEventListener) mql.addEventListener('change', onChange);
      else if (mql.addListener) mql.addListener(onChange);
    }
  }

  window.Theme = {
    get: get,
    set: set,
    resolve: resolve,
    apply: apply,
    init: init,
    VALID: VALID,
    META_COLOR: META_COLOR,
    LEGACY: LEGACY
  };
  init();
})();

/* ==== assets/js/theme-decor.js ==== */

(function () {
  var WINDMILL = '<svg class="deco-svg deco-windmill" viewBox="0 0 220 240" aria-hidden="true">'
    + '<path class="deco-ground" d="M0 234 Q64 210 140 230 T220 234 L220 240 L0 240 Z"/>'
    + '<path class="deco-tower" d="M96 108 L124 108 L134 236 L86 236 Z"/>'
    + '<g class="deco-spin" style="transform-box:view-box;transform-origin:110px 100px;">'
    + '<path class="deco-blade" d="M110 94 L110 26 L128 92 Z"/>'
    + '<path class="deco-blade" d="M116 100 L184 100 L118 118 Z"/>'
    + '<path class="deco-blade" d="M110 106 L110 174 L92 108 Z"/>'
    + '<path class="deco-blade" d="M104 100 L36 100 L102 82 Z"/>'
    + '</g>'
    + '<circle class="deco-hub" cx="110" cy="100" r="9"/>'
    + '</svg>';

  var RICE = '<svg class="deco-svg deco-rice" viewBox="0 0 200 220" aria-hidden="true">'
    + '<g class="deco-sway" style="transform-box:view-box;transform-origin:100px 214px;">'
    + '<path class="deco-stem" d="M100 214 Q104 150 96 70"/>'
    + '<g class="deco-grain">'
    + '<ellipse cx="96" cy="70" rx="6" ry="13"/>'
    + '<ellipse cx="80" cy="84" rx="6" ry="13" transform="rotate(-24 80 84)"/>'
    + '<ellipse cx="112" cy="84" rx="6" ry="13" transform="rotate(24 112 84)"/>'
    + '<ellipse cx="74" cy="102" rx="6" ry="13" transform="rotate(-30 74 102)"/>'
    + '<ellipse cx="118" cy="102" rx="6" ry="13" transform="rotate(30 118 102)"/>'
    + '<ellipse cx="70" cy="122" rx="6" ry="13" transform="rotate(-34 70 122)"/>'
    + '<ellipse cx="122" cy="122" rx="6" ry="13" transform="rotate(34 122 122)"/>'
    + '</g>'
    + '<path class="deco-leaf" d="M100 182 Q68 170 58 140 Q84 154 100 174 Z"/>'
    + '<path class="deco-leaf" d="M100 172 Q132 158 144 128 Q116 144 100 164 Z"/>'
    + '</g>'
    + '</svg>';

  var SMOKE = '<svg class="deco-svg deco-smoke" viewBox="0 0 160 200" aria-hidden="true">'
    + '<path class="deco-smoke-line deco-smoke-a" d="M70 190 C58 150 88 128 70 92 C58 66 84 44 72 14"/>'
    + '<path class="deco-smoke-line deco-smoke-b" d="M92 190 C104 154 80 132 96 100 C110 72 90 48 98 20"/>'
    + '<path class="deco-house" d="M40 200 L40 162 L70 138 L100 162 L100 200 Z"/>'
    + '<path class="deco-house" d="M34 164 L70 132 L106 164" fill="none" stroke-width="2"/>'
    + '</svg>';

  var TOWN = '<svg class="deco-svg deco-town" viewBox="0 0 420 160" preserveAspectRatio="none" aria-hidden="true">'
    + '<path d="M0 160 L0 104 L26 104 L26 78 L52 78 L52 104 L78 104 L78 54 L98 34 L118 54 L118 104 L148 104 L148 82 L172 82 L172 104 L198 104 L198 44 L214 26 L230 44 L230 104 L256 104 L256 76 L280 76 L280 104 L312 104 L312 58 L338 58 L338 104 L372 104 L372 88 L420 88 L420 160 Z"/>'
    + '<g>'
    + '<rect class="deco-window deco-window--twinkle" x="88" y="70" width="6" height="8"/>'
    + '<rect class="deco-window" x="106" y="70" width="6" height="8"/>'
    + '<rect class="deco-window deco-window--twinkle" x="206" y="62" width="6" height="8"/>'
    + '<rect class="deco-window" x="220" y="62" width="6" height="8"/>'
    + '<rect class="deco-window deco-window--twinkle" x="320" y="74" width="6" height="8"/>'
    + '<rect class="deco-window" x="336" y="74" width="6" height="8"/>'
    + '</g>'
    + '</svg>';

  var WHEAT = '<svg class="deco-svg deco-wheat" viewBox="0 0 200 230" aria-hidden="true">'
    + '<g class="deco-sway" style="transform-box:view-box;transform-origin:100px 226px;">'
    + '<path class="deco-stem" d="M74 226 Q78 150 70 48"/>'
    + '<g class="deco-ear">'
    + '<ellipse cx="70" cy="22" rx="5" ry="11"/>'
    + '<ellipse cx="63" cy="32" rx="4.4" ry="9" transform="rotate(-24 63 32)"/>'
    + '<ellipse cx="77" cy="32" rx="4.4" ry="9" transform="rotate(24 77 32)"/>'
    + '<ellipse cx="64" cy="45" rx="4" ry="8" transform="rotate(-24 64 45)"/>'
    + '<ellipse cx="76" cy="45" rx="4" ry="8" transform="rotate(24 76 45)"/>'
    + '</g>'
    + '<path class="deco-awn" d="M70 10 L67 -6 M70 10 L73 -7"/>'
    + '<path class="deco-stem" d="M126 226 Q122 150 130 76"/>'
    + '<g class="deco-ear">'
    + '<ellipse cx="130" cy="52" rx="4.6" ry="10"/>'
    + '<ellipse cx="124" cy="61" rx="4" ry="8.4" transform="rotate(-24 124 61)"/>'
    + '<ellipse cx="136" cy="61" rx="4" ry="8.4" transform="rotate(24 136 61)"/>'
    + '<ellipse cx="125" cy="73" rx="3.7" ry="7.4" transform="rotate(-24 125 73)"/>'
    + '<ellipse cx="135" cy="73" rx="3.7" ry="7.4" transform="rotate(24 135 73)"/>'
    + '</g>'
    + '<path class="deco-awn" d="M130 41 L128 26 M130 41 L133 25"/>'
    + '</g>'
    + '</svg>';

  var BLOOM = '<svg class="deco-svg deco-bloom" viewBox="0 0 200 210" aria-hidden="true">'
    + '<g class="deco-sway" style="transform-box:view-box;transform-origin:100px 206px;">'
    + '<path class="deco-stem" d="M100 206 Q104 150 96 84"/>'
    + '<path class="deco-stem" d="M64 206 Q68 168 60 132"/>'
    + '<path class="deco-stem" d="M138 206 Q134 168 142 132"/>'
    + '<g class="deco-flower">'
    + '<circle cx="96" cy="70" r="12"/><circle cx="84" cy="82" r="12"/>'
    + '<circle cx="108" cy="82" r="12"/><circle cx="96" cy="94" r="12"/>'
    + '</g><circle class="deco-flower-core" cx="96" cy="82" r="5.5"/>'
    + '<g class="deco-flower">'
    + '<circle cx="60" cy="120" r="9"/><circle cx="51" cy="129" r="9"/>'
    + '<circle cx="69" cy="129" r="9"/><circle cx="60" cy="138" r="9"/>'
    + '</g><circle class="deco-flower-core" cx="60" cy="129" r="4"/>'
    + '<g class="deco-flower">'
    + '<circle cx="142" cy="120" r="9"/><circle cx="133" cy="129" r="9"/>'
    + '<circle cx="151" cy="129" r="9"/><circle cx="142" cy="138" r="9"/>'
    + '</g><circle class="deco-flower-core" cx="142" cy="129" r="4"/>'
    + '<path class="deco-leaf" d="M100 152 Q74 142 64 112 Q90 124 100 146 Z"/>'
    + '<path class="deco-leaf" d="M100 140 Q128 128 140 96 Q112 112 100 132 Z"/>'
    + '</g>'
    + '</svg>';

  var TERRACE = '<svg class="deco-svg deco-terrace" viewBox="0 0 600 180" preserveAspectRatio="none" aria-hidden="true">'
    + '<path class="deco-step deco-step-1" d="M0 96 Q150 76 300 94 T600 86 L600 120 L0 120 Z"/>'
    + '<path class="deco-step deco-step-2" d="M0 122 Q150 102 300 120 T600 112 L600 148 L0 148 Z"/>'
    + '<path class="deco-step deco-step-3" d="M0 150 Q150 130 300 148 T600 140 L600 180 L0 180 Z"/>'
    + '</svg>';

  var SCENES = {
    windmill: WINDMILL, rice: RICE, smoke: SMOKE, town: TOWN,
    wheat: WHEAT, bloom: BLOOM, terrace: TERRACE
  };
  var MAP = {
    light: 'rice', paddy: 'rice',
    wheat: 'wheat', rapeseed: 'bloom', terra: 'terrace', barn: 'smoke',
    dark: 'town', amoled: 'town',
    ocean: 'windmill', forest: 'windmill', sunset: 'rice', sepia: 'smoke'
  };

  var layer = document.createElement('div');
  layer.className = 'theme-decor';
  layer.setAttribute('aria-hidden', 'true');

  function themeKey() {
    return document.documentElement.getAttribute('data-theme') || 'light';
  }

  function render() {
    var t = themeKey();
    var scene = MAP[t] || 'rice';
    layer.setAttribute('data-scene', scene);
    layer.innerHTML = SCENES[scene] || '';
  }

  function attach() {
    if (!document.body) return;
    if (!document.body.contains(layer)) document.body.insertBefore(layer, document.body.firstChild);
    render();
  }

  if (document.body) attach();
  else document.addEventListener('DOMContentLoaded', attach);

  try {
    new MutationObserver(function () {
      if (document.body && document.body.contains(layer)) render();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  } catch (e) { /* 老浏览器忽略 */ }

  window.ThemeDecor = { render: render };
})();

/* ==== assets/js/icons.js ==== */

(function () {
  var PATHS = {
    calendar: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18"/>',
    sprout: '<path d="M12 20v-8"/><path d="M12 12c0-3-2.2-5-5-5 0 3 2.2 5 5 5z"/><path d="M12 9c0-2.4 1.6-4 4-4 0 2.4-1.6 4-4 4z"/><path d="M8 20h8"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M5 20c.6-4 3.4-6 7-6s6.4 2 7 6"/>',
    pin: '<path d="M12 21s7-6.5 7-11a7 7 0 0 0-14 0c0 4.5 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10z"/><path d="M2 21c0-3 1.9-5.4 5.1-6C9.5 14.5 12 13 13 12"/>',
    fish: '<path d="M3.6 12C6.1 8 9.8 6 13.2 6c3.9 0 6.6 2.4 7.4 6-.8 3.6-3.5 6-7.4 6-3.4 0-7.1-2-9.6-6z"/><path d="M3.6 12 1.1 9M3.6 12 1.1 15"/><circle cx="15.8" cy="10.6" r=".9"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    gear: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
    camera: '<path d="M14.5 4h-5L8 6H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-3l-1.5-2z"/><circle cx="12" cy="13" r="3.5"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.5-4.5L7 20"/>',
    locate: '<circle cx="12" cy="12" r="3.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/>',
    layers: '<path d="m12 2 9 5-9 5-9-5 9-5z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
    key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
    moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
    monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    palette: '<circle cx="13.5" cy="6.5" r="1"/><circle cx="17.5" cy="10.5" r="1"/><circle cx="8.5" cy="7.5" r="1"/><circle cx="6.5" cy="12.5" r="1"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.9 0 1.6-.7 1.6-1.7 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.7 1.7-1.7h2c3 0 5.5-2.5 5.5-5.5C22 6 17.5 2 12 2z"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    storm: '<path d="M17.5 19a4.5 4.5 0 0 0 0-9 6 6 0 0 0-11.6 1.6A4 4 0 0 0 6 19z"/><path d="m13 10-3 5h3l-2 4"/>',
    germ: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/>',
    partly: '<circle cx="12" cy="12" r="4"/><path d="M4 12H2M6.3 6.3 4.9 4.9M12 4V2M17.7 6.3l1.4-1.4M22 12h-2M12 22v-2"/>',
    thermo: '<path d="M14 4a2 2 0 0 0-4 0v10.6a4 4 0 1 0 4 0z"/><path d="M12 9v7"/>'
  };

  function svg(name, size, animate) {
    var inner = PATHS[name];
    if (!inner) return '';
    var s = size || 18;
    var cls = animate ? ' class="icon-breathe"' : '';
    return '<svg' + cls + ' viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg>';
  }

  window.Icons = { svg: svg, names: Object.keys(PATHS) };
  if (typeof module !== 'undefined' && module.exports) module.exports = window.Icons;
})();

/* ==== assets/js/solar-terms.js ==== */

(function () {
  'use strict';

  var TERMS = [
    { name: '小寒', month: 1, c: 5.4055, tip: '防寒防冻，检查大棚保温' },
    { name: '大寒', month: 1, c: 20.12, tip: '越冬作物防冻害，积肥备耕' },
    { name: '立春', month: 2, c: 3.87, tip: '春耕备耕，检修农机与种子' },
    { name: '雨水', month: 2, c: 18.73, tip: '返青水与追肥关键期，关注降雨' },
    { name: '惊蛰', month: 3, c: 5.63, tip: '病虫害始发，准备第一次防治' },
    { name: '春分', month: 3, c: 20.646, tip: '春播适宜期，注意倒春寒' },
    { name: '清明', month: 4, c: 4.81, tip: '播种移栽，清沟排水防涝' },
    { name: '谷雨', month: 4, c: 20.1, tip: '雨生百谷，肥水管理并防病害' },
    { name: '立夏', month: 5, c: 5.52, tip: '夏管开始，中耕除草' },
    { name: '小满', month: 5, c: 21.04, tip: '麦类是灌浆关键期，防干热风' },
    { name: '芒种', month: 6, c: 5.678, tip: '抢收抢种，农事最忙' },
    { name: '夏至', month: 6, c: 21.37, tip: '高温高湿，防治病虫害' },
    { name: '小暑', month: 7, c: 7.108, tip: '防涝抗旱并重，适时灌溉' },
    { name: '大暑', month: 7, c: 22.83, tip: '高温期避午间作业，防药害' },
    { name: '立秋', month: 8, c: 7.5, tip: '秋季田管，追肥促壮' },
    { name: '处暑', month: 8, c: 23.13, tip: '防早霜，抓好秋收准备' },
    { name: '白露', month: 9, c: 7.646, tip: '昼夜温差大，注意作物管护' },
    { name: '秋分', month: 9, c: 23.042, tip: '秋收秋种，抢时播种' },
    { name: '寒露', month: 10, c: 8.318, tip: '秋播作物保墒，防寒露风' },
    { name: '霜降', month: 10, c: 23.438, tip: '防初霜冻，及时采收' },
    { name: '立冬', month: 11, c: 7.438, tip: '冬前管理，浇灌越冬水' },
    { name: '小雪', month: 11, c: 22.36, tip: '大棚保温，畜禽防寒' },
    { name: '大雪', month: 12, c: 7.18, tip: '积雪保温，清雪护棚' },
    { name: '冬至', month: 12, c: 21.94, tip: '数九寒天，越冬作物防冻' }
  ];

  var DAY_MS = 86400000;

  function pad2(n) { return String(n).padStart(2, '0'); }

  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function fmtMD(d) {
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  function termDate(year, i) {
    var t = TERMS[i];
    var y = year % 100;
    var day = Math.floor(y * 0.2422 + t.c) - Math.floor(y / 4);
    return new Date(year, t.month - 1, day);
  }

  function yearTerms(year) {
    var out = [];
    for (var i = 0; i < TERMS.length; i += 1) {
      var d = termDate(year, i);
      var t = TERMS[i];
      out.push({
        index: i,
        name: t.name,
        tip: t.tip,
        year: d.getFullYear(),
        date: d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()),
        md: fmtMD(d),
        time: d.getTime()
      });
    }
    out.sort(function (a, b) { return a.time - b.time; });
    return out;
  }

  function current(now) {
    var today = startOfDay(now || new Date());
    var year = today.getFullYear();
    var span = yearTerms(year - 1).concat(yearTerms(year), yearTerms(year + 1));

    var at = 0;
    for (var i = 0; i < span.length; i += 1) {
      if (span[i].time <= today.getTime()) at = i;
    }
    var cur = span[at];
    var next = span[at + 1] || cur;

    var all = yearTerms(year);
    var index = -1;
    for (var j = 0; j < all.length; j += 1) {
      if (all[j].name === cur.name && all[j].year === cur.year) { index = j; break; }
    }

    return {
      index: index,
      name: cur.name,
      date: cur.date,
      md: cur.md,
      tip: cur.tip,
      since: Math.round((today.getTime() - cur.time) / DAY_MS),
      next: {
        name: next.name,
        date: next.date,
        md: next.md,
        days: Math.round((next.time - today.getTime()) / DAY_MS)
      },
      all: all
    };
  }

  var api = { TERMS: TERMS, termDate: termDate, yearTerms: yearTerms, current: current };

  if (typeof window !== 'undefined') window.SolarTerms = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();

/* ==== assets/js/prefs.js ==== */

(function () {
  var KEY = 'agritime.prefs.v1';
  var DEFAULTS = {
    avatar: '',        // 头像 emoji，空串表示用昵称首字母
    location: true,    // 是否允许使用定位（自动定位 / 当前位置）
    assistant: true    // 农事助手浮球是否启用
  };

  function read() {
    var out = {};
    try {
      var raw = localStorage.getItem(KEY);
      var d = raw ? JSON.parse(raw) : {};
      Object.keys(DEFAULTS).forEach(function (k) {
        out[k] = (k in d) ? d[k] : DEFAULTS[k];
      });
    } catch (e) {
      out = Object.assign({}, DEFAULTS);
    }
    return out;
  }

  function write(obj) {
    try { localStorage.setItem(KEY, JSON.stringify(obj)); } catch (e) { /* 忽略 */ }
  }

  function get(key) {
    return read()[key];
  }

  function set(key, value) {
    var obj = read();
    obj[key] = value;
    write(obj);
  }

  window.Prefs = { get: get, set: set, read: read };
  if (typeof module !== 'undefined' && module.exports) module.exports = window.Prefs;
})();

/* ==== assets/js/my-plots-store.js ==== */

(function () {
  var KEY = 'agritime.my-plots.v1';
  var MAX = 100;

  function getStore() {
    try { return typeof localStorage !== 'undefined' ? localStorage : null; }
    catch (e) { return null; }
  }

  function list(store) {
    var s = store || getStore();
    if (!s) return [];
    try {
      var raw = s.getItem(KEY);
      if (!raw) return [];
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function save(arr, store) {
    var s = store || getStore();
    if (!s) return false;
    try {
      s.setItem(KEY, JSON.stringify(arr));
      return true;
    } catch (e) { return false; }
  }

  function genId() {
    return 'plot_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function add(record, store) {
    var s = store || getStore();
    if (!s) return null;
    try {
      var arr = list(s);
      var now = new Date().toISOString();
      var rec = Object.assign({}, record, {
        plotId: genId(),
        createdAt: now,
        updatedAt: now
      });
      arr.unshift(rec);
      if (arr.length > MAX) arr = arr.slice(0, MAX);
      save(arr, s);
      return rec;
    } catch (e) { return null; }
  }

  function update(plotId, patch, store) {
    var s = store || getStore();
    if (!s) return false;
    try {
      var arr = list(s);
      var found = false;
      arr = arr.map(function (r) {
        if (r.plotId === plotId) {
          found = true;
          return Object.assign({}, r, patch, { updatedAt: new Date().toISOString() });
        }
        return r;
      });
      if (found) save(arr, s);
      return found;
    } catch (e) { return false; }
  }

  function remove(plotId, store) {
    var s = store || getStore();
    if (!s) return false;
    try {
      var arr = list(s);
      var filtered = arr.filter(function (r) { return r.plotId !== plotId; });
      if (filtered.length === arr.length) return false;
      save(filtered, s);
      return true;
    } catch (e) { return false; }
  }

  function clear(store) {
    var s = store || getStore();
    if (!s) return;
    try { s.removeItem(KEY); } catch (e) {}
  }

  function getById(plotId, store) {
    var arr = list(store);
    return arr.filter(function (r) { return r.plotId === plotId; })[0] || null;
  }

  var api = { KEY: KEY, MAX: MAX, list: list, add: add, update: update, remove: remove, clear: clear, getById: getById };

  if (typeof window !== 'undefined') { window.MyPlotsStore = api; }
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
})();

/* ==== assets/js/sensors-store.js ==== */

(function () {
  var KEY = 'agritime.sensors.v1';
  var READ_LIMIT = 60; // 每台设备只留最近 60 条，localStorage 不会无限膨胀

  var KINDS = {
    soil_moisture: { label: '土壤墒情', unit: 'm³/m³', field: 'moisture', min: 0, max: 1 },
    soil_temp: { label: '土壤温度', unit: '℃', field: 'temp', min: -20, max: 60 },
    water_temp: { label: '水温', unit: '℃', field: 'temp', min: 0, max: 45 },
    do: { label: '溶解氧', unit: 'mg/L', field: 'do', min: 0, max: 20 },
    ph: { label: 'pH', unit: '', field: 'ph', min: 0, max: 14 },
    ammonia: { label: '氨氮', unit: 'mg/L', field: 'ammonia', min: 0, max: 5 },
    weather: { label: '小型气象站', unit: '℃', field: 'temp', min: -40, max: 60 },
    camera: { label: '摄像头', unit: '', field: '', min: 0, max: 0 }
  };

  var SOURCES = {
    manual: '手动录入',
    api: '网络接口',
    mqtt: 'MQTT（预留）'
  };

  function read() {
    try {
      var raw = localStorage.getItem(KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function write(list) {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
    } catch (e) {
      list.forEach(function (d) {
        if (d.readings && d.readings.length > 10) d.readings = d.readings.slice(-10);
      });
      try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e2) { /* 放弃 */ }
    }
  }

  function uid() {
    return 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function list(plotId) {
    var all = read();
    return plotId ? all.filter(function (d) { return d.plotId === plotId; }) : all;
  }

  function add(plotId, device) {
    var all = read();
    var d = {
      sensorId: uid(),
      plotId: plotId,
      kind: device.kind || 'soil_moisture',
      name: device.name || '',
      source: device.source || 'manual',
      url: device.url || '',
      readings: [],
      createdAt: new Date().toISOString()
    };
    all.push(d);
    write(all);
    return d;
  }

  function remove(sensorId) {
    write(read().filter(function (d) { return d.sensorId !== sensorId; }));
  }

  function addReading(sensorId, value, at) {
    var all = read();
    var d = null;
    all.forEach(function (x) { if (x.sensorId === sensorId) d = x; });
    if (!d) return null;
    var v = parseFloat(value);
    if (!isFinite(v)) return null;
    d.readings = d.readings || [];
    d.readings.push({ at: at || new Date().toISOString(), value: v });
    if (d.readings.length > READ_LIMIT) d.readings = d.readings.slice(-READ_LIMIT);
    write(all);
    return d;
  }

  function latest(plotId, kind) {
    var best = null;
    list(plotId).forEach(function (d) {
      if (d.kind !== kind || !d.readings || !d.readings.length) return;
      var last = d.readings[d.readings.length - 1];
      if (!best || last.at > best.at) best = last;
    });
    return best;
  }

  function measuredParams(plotId) {
    var p = {};
    var m = latest(plotId, 'soil_moisture');
    if (m) p.soilMoisture = m.value;
    var st = latest(plotId, 'soil_temp');
    if (st) p.soilTemp = st.value;
    var wt = latest(plotId, 'water_temp');
    if (wt) p.waterTemp = wt.value;
    var d = latest(plotId, 'do');
    if (d) p.dissolvedOxygen = d.value;
    var ph = latest(plotId, 'ph');
    if (ph) p.ph = ph.value;
    var nh = latest(plotId, 'ammonia');
    if (nh) p.ammonia = nh.value;
    return p;
  }

  function isStale(reading, hours) {
    if (!reading || !reading.at) return true;
    var h = hours || 24;
    return (Date.now() - new Date(reading.at).getTime()) > h * 3600 * 1000;
  }

  window.SensorsStore = {
    KINDS: KINDS,
    SOURCES: SOURCES,
    list: list,
    add: add,
    remove: remove,
    addReading: addReading,
    latest: latest,
    measuredParams: measuredParams,
    isStale: isStale
  };
})();

/* ==== components/crop-photo/crop-photo.js ==== */

(function () {
  function analyze(onResult, prefer) {
    if (!window.PhotoCapture) {
      if (onResult) onResult({ error: '拍照组件未加载' });
      return;
    }
    window.PhotoCapture.open(function (cropName, confidence) {
      if (!cropName) {
        if (onResult) onResult({ error: '未识别到作物' });
        return;
      }
      if (onResult) onResult({ cropName: cropName, confidence: typeof confidence === 'number' ? confidence : null, confirmed: false });
    }, prefer);
  }

  function confirmAndFill(result, fields, onFill) {
    if (!result || result.error) return;
    if (fields && result.cropName) {
      if (fields.cropName) fields.cropName.value = result.cropName;
    }
    if (onFill) onFill(result);
  }

  var api = { analyze: analyze, confirmAndFill: confirmAndFill };

  if (typeof window !== 'undefined') { window.CropPhoto = api; }
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
})();

/* ==== assets/js/my-crops.js ==== */

(function () {
  var GERMINATION_OPTIONS = ['未发芽', '已发芽', '幼苗期', '生长期', '开花期', '结果期', '成熟期'];
  var VIGOR_OPTIONS = ['弱', '一般', '良好', '旺盛'];

  function init() {
    var pane = document.querySelector('[data-module="my-crops"]');
    if (!pane) return;
    renderList();
    var addBtn = document.getElementById('my-crops-add-btn');
    if (addBtn) addBtn.addEventListener('click', function () { showForm(null); });
    var form = document.getElementById('my-crops-form');
    if (form) form.addEventListener('submit', handleSubmit);
    var cancel = document.getElementById('my-crops-cancel');
    if (cancel) cancel.addEventListener('click', function () { if (form) form.style.display = 'none'; });
    fillSelects();
    window.addEventListener('agritime:data-synced', renderList);
    window.addEventListener('agritime:sowing-confirmed', function (e) {
      var d = e.detail || {};
      if (!d.cropName) return;
      if (!window.MyCropsStore) return;
      var sownDate = d.sownDate || null;
      var dup = window.MyCropsStore.list().filter(function (r) {
        return r.cropName === d.cropName && (r.sownDate || null) === sownDate;
      })[0];
      if (dup) {
        window.MyCropsStore.update(dup.recordId, {
          location: d.location || dup.location || null,
          plotId: d.plotId || dup.plotId || null
        });
      } else {
        window.MyCropsStore.add({
          cropName: d.cropName,
          cropId: d.cropId || null,
          sownDate: sownDate,
          location: d.location || null,
          plotId: d.plotId || null,
          source: 'calendar'
        });
      }
      renderList();
    });
  }

  function renderList() {
    var container = document.getElementById('my-crops-list');
    if (!container || !window.MyCropsStore) return;
    var items = window.MyCropsStore.list();
    container.innerHTML = '';
    if (!items.length) {
      if (window.UiState) {
        window.UiState.empty(container, {
          icon: '🌾',
          text: '还没有作物记录。在农事日历生成一季安排、确认播种后，会自动建档到这里。',
          actionText: '去农事日历',
          onAction: function () {
            var btn = document.querySelector('.sidebar-item[data-module="calendar"]');
            if (btn) btn.click();
          }
        });
      } else {
        container.innerHTML = '<div class="my-crops-empty">还没有作物记录，点击「添加」开始记录</div>';
      }
      return;
    }
    var groups = {};
    items.forEach(function (r) {
      var key = r.cropName || '未命名';
      if (!groups[key]) groups[key] = [];
      groups[key].push(r);
    });
    Object.keys(groups).forEach(function (key) {
      var group = document.createElement('div');
      group.className = 'my-crops-group';
      var title = document.createElement('div');
      title.className = 'my-crops-group-title';
      title.textContent = key + '（' + groups[key].length + '）';
      group.appendChild(title);
      var cards = document.createElement('div');
      cards.className = 'my-crops-cards';
      groups[key].forEach(function (r) { cards.appendChild(renderCard(r)); });
      group.appendChild(cards);
      container.appendChild(group);
    });
  }

  var STATUS_CACHE = {};

  function loadCropStatus(r, box) {
    var plot = null;
    if (r.plotId && window.MyPlotsStore && window.MyPlotsStore.getById) {
      plot = window.MyPlotsStore.getById(r.plotId);
    }
    var lat = plot && plot.lat != null ? plot.lat : null;
    var lon = plot && plot.lon != null ? plot.lon : null;
    var key = r.cropName + '|' + r.sownDate + '|' + lat + ',' + lon;
    if (STATUS_CACHE[key] !== undefined) {
      renderCropStatus(box, STATUS_CACHE[key]);
      return;
    }
    var url = '/api/crop-status?crop=' + encodeURIComponent(r.cropName || '') +
      '&sowDate=' + encodeURIComponent(r.sownDate) +
      (lat != null ? '&lat=' + lat + '&lon=' + lon : '');
    fetch(url).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (d) {
      STATUS_CACHE[key] = d && !d.error ? d : null;
      renderCropStatus(box, STATUS_CACHE[key]);
    }).catch(function () {
      STATUS_CACHE[key] = null;
      renderCropStatus(box, null);
    });
  }

  function renderCropStatus(box, d) {
    box.innerHTML = '';
    if (!d) {
      box.className = 'my-crops-status my-crops-status--empty';
      box.textContent = '生长状态暂未取到，稍后重试';
      return;
    }
    box.className = 'my-crops-status';

    var head = document.createElement('div');
    head.className = 'my-crops-status-head';
    var phase = document.createElement('strong');
    phase.className = 'my-crops-status-phase';
    phase.textContent = d.phase || '—';
    head.appendChild(phase);
    var pct = document.createElement('span');
    pct.className = 'my-crops-status-pct';
    pct.textContent = (d.adjustedProgressPct != null ? d.adjustedProgressPct : d.progressPct) + '%';
    head.appendChild(pct);
    if (d.dayDelta != null && Math.abs(d.dayDelta) >= 3) {
      var delta = document.createElement('span');
      delta.className = 'my-crops-status-delta ' + (d.dayDelta > 0 ? 'is-ahead' : 'is-behind');
      delta.textContent = (d.dayDelta > 0 ? '提前 ' : '推迟 ') + Math.abs(d.dayDelta) + ' 天';
      head.appendChild(delta);
    }
    box.appendChild(head);

    var bar = document.createElement('div');
    bar.className = 'my-crops-status-bar';
    var fill = document.createElement('i');
    fill.style.width = Math.max(0, Math.min(100, d.adjustedProgressPct || 0)) + '%';
    bar.appendChild(fill);
    box.appendChild(bar);

    var meta = document.createElement('div');
    meta.className = 'my-crops-status-meta';
    var bits = [];
    if (d.water) bits.push('水分：' + d.water.status);
    if (d.gdd && d.gdd.available) bits.push('积温：' + d.gdd.actual + '℃（常年 ' + d.gdd.normal + '℃）');
    if (d.nextNode) bits.push('下一步：' + d.nextNode.title + '（' + d.nextNode.date + '）');
    else if (d.daysToHarvest != null) bits.push('距收获约 ' + Math.max(0, d.daysToHarvest) + ' 天');
    meta.textContent = bits.join(' · ');
    box.appendChild(meta);

    if (d.weekActions && d.weekActions.length) {
      var ul = document.createElement('ul');
      ul.className = 'my-crops-status-actions';
      d.weekActions.slice(0, 3).forEach(function (a) {
        var li = document.createElement('li');
        li.textContent = a;
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
  }

  function renderCard(r) {
    var card = document.createElement('div');
    card.className = 'my-crops-card';
    var name = document.createElement('div');
    name.className = 'my-crops-card-name';
    name.textContent = r.cropName || '未命名';
    if (r.source === 'calendar') {
      var badge = document.createElement('span');
      badge.className = 'my-crops-source';
      badge.textContent = '来自日历';
      name.appendChild(badge);
    }
    card.appendChild(name);
    var fields = document.createElement('div');
    fields.className = 'my-crops-card-fields';
    var lines = [];
    if (r.sownDate) lines.push('种下时间：' + r.sownDate);
    if (r.harvestDate) lines.push('收获：' + r.harvestDate);
    if (r.yieldKg != null) lines.push('产量：' + r.yieldKg + ' kg');
    if (r.germinationStatus) lines.push('发芽状况：' + r.germinationStatus);
    if (r.height != null) lines.push('高度：' + r.height + 'cm');
    if (r.growthVigor) lines.push('长势：' + r.growthVigor);
    if (r.plotId) {
      var plot = window.MyPlotsStore && window.MyPlotsStore.getById ? window.MyPlotsStore.getById(r.plotId) : null;
      lines.push('地块：' + (plot && plot.name ? plot.name : '已关联（地块已删除）'));
    }
    if (r.remark) lines.push('备注：' + r.remark);
    fields.textContent = lines.join(' | ');
    card.appendChild(fields);

    var statusBox = document.createElement('div');
    statusBox.className = 'my-crops-status';
    if (r.sownDate) {
      statusBox.textContent = '正在获取生长状态…';
      card.appendChild(statusBox);
      loadCropStatus(r, statusBox);
    } else {
      statusBox.className = 'my-crops-status my-crops-status--empty';
      statusBox.textContent = '补齐播种日期后可查看生长阶段与本周做法';
      card.appendChild(statusBox);
    }
    var actions = document.createElement('div');
    actions.className = 'my-crops-card-actions';
    var editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-ghost';
    editBtn.textContent = '编辑';
    editBtn.addEventListener('click', function () { showForm(r); });
    actions.appendChild(editBtn);
    var delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-ghost';
    delBtn.textContent = '删除';
    delBtn.addEventListener('click', function () {
      if (confirm('确认删除这条记录？')) {
        window.MyCropsStore.remove(r.recordId);
        renderList();
      }
    });
    actions.appendChild(delBtn);
    var photoBtn = document.createElement('button');
    photoBtn.type = 'button';
    photoBtn.className = 'btn btn-ghost';
    photoBtn.textContent = '拍照';
    photoBtn.addEventListener('click', function () { handlePhoto(r); });
    actions.appendChild(photoBtn);
    card.appendChild(actions);
    return card;
  }

  function fillSelects() {
    var form = document.getElementById('my-crops-form');
    if (!form) return;
    var g = form.elements['mc-germination'];
    if (g && !g.options.length) {
      var blankG = document.createElement('option');
      blankG.value = '';
      blankG.textContent = '未填写';
      g.appendChild(blankG);
      GERMINATION_OPTIONS.forEach(function (v) {
        var o = document.createElement('option');
        o.value = v;
        o.textContent = v;
        g.appendChild(o);
      });
    }
    var v = form.elements['mc-vigor'];
    if (v && !v.options.length) {
      var blankV = document.createElement('option');
      blankV.value = '';
      blankV.textContent = '未填写';
      v.appendChild(blankV);
      VIGOR_OPTIONS.forEach(function (x) {
        var o = document.createElement('option');
        o.value = x;
        o.textContent = x;
        v.appendChild(o);
      });
    }
  }

  function fillPlotOptions(selected) {
    var form = document.getElementById('my-crops-form');
    if (!form) return;
    var sel = form.elements['mc-plot-id'];
    if (!sel) return;
    sel.innerHTML = '';
    var blank = document.createElement('option');
    blank.value = '';
    blank.textContent = '不关联地块';
    sel.appendChild(blank);
    var plots = window.MyPlotsStore ? window.MyPlotsStore.list() : [];
    plots.forEach(function (p) {
      var o = document.createElement('option');
      o.value = p.plotId;
      o.textContent = p.name || '未命名地块';
      sel.appendChild(o);
    });
    sel.value = selected || '';
  }

  function showForm(record) {
    var form = document.getElementById('my-crops-form');
    if (!form) return;
    form.style.display = 'block';
    fillSelects();
    var f = form.elements;
    f['mc-record-id'].value = record ? record.recordId : '';
    f['mc-crop-name'].value = record ? (record.cropName || '') : '';
    f['mc-sown-date'].value = record ? (record.sownDate || '') : '';
    f['mc-germination'].value = record ? (record.germinationStatus || '') : '';
    f['mc-height'].value = record ? (record.height != null ? record.height : '') : '';
    f['mc-vigor'].value = record ? (record.growthVigor || '') : '';
    fillPlotOptions(record ? record.plotId : null);
    f['mc-harvest-date'].value = record ? (record.harvestDate || '') : '';
    f['mc-yield'].value = record && record.yieldKg != null ? record.yieldKg : '';
    f['mc-remark'].value = record ? (record.remark || '') : '';
    f['mc-crop-name'].focus();
  }

  function handleSubmit(e) {
    e.preventDefault();
    var form = e.target;
    var f = form.elements;
    var cropName = f['mc-crop-name'].value.trim();
    if (!cropName) return;
    var data = {
      cropName: cropName,
      sownDate: f['mc-sown-date'].value || null,
      harvestDate: f['mc-harvest-date'].value || null,
      yieldKg: f['mc-yield'].value ? Number(f['mc-yield'].value) : null,
      germinationStatus: f['mc-germination'].value || null,
      height: f['mc-height'].value ? Number(f['mc-height'].value) : null,
      growthVigor: f['mc-vigor'].value || null,
      plotId: f['mc-plot-id'].value || null,
      remark: f['mc-remark'].value.trim() || null
    };
    var id = f['mc-record-id'].value;
    if (id) {
      window.MyCropsStore.update(id, data);
    } else {
      window.MyCropsStore.add(data);
    }
    form.style.display = 'none';
    renderList();
    if (window.showToast) window.showToast('作物已保存', 'info');
  }

  function handlePhoto(record) {
    if (!window.CropPhoto) return;
    window.CropPhoto.analyze(function (result) {
      if (result.error) { alert(result.error); return; }
      if (!result.cropName || !record) return;
      var history = (record.photoHistory || []).slice();
      history.push({
        at: new Date().toISOString(),
        crop: result.cropName,
        confidence: result.confidence == null ? null : result.confidence
      });
      var patch = { photoHistory: history, source: record.source || 'photo' };
      if (!record.cropName) patch.cropName = result.cropName;
      window.MyCropsStore.update(record.recordId, patch);
      renderList();
      var msg = '已识别为「' + result.cropName + '」，记录已更新';
      if (history.length >= 2) msg += '；已累计 ' + history.length + ' 次拍照，可回看长势变化';
      alert(msg);
    });
  }

  if (typeof window !== 'undefined') {
    window.MyCrops = { init: init, renderList: renderList, GERMINATION_OPTIONS: GERMINATION_OPTIONS, VIGOR_OPTIONS: VIGOR_OPTIONS };
    if (document.readyState !== 'loading') { init(); }
    else { document.addEventListener('DOMContentLoaded', init); }
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GERMINATION_OPTIONS: GERMINATION_OPTIONS, VIGOR_OPTIONS: VIGOR_OPTIONS };
  }
})();

/* ==== assets/js/my-plots.js ==== */

(function () {
  var PLOT_TYPES = {
    farmland: '耕田', economic: '经济作物田', greenhouse: '大棚',
    fishpond: '鱼塘', orchard: '果园', paddy: '水稻田'
  };
  var SHAPE_TYPES = { rectangle: '方形', strip: '条状', irregular: '不规则' };
  var analyzeSeq = 0;

  function init() {
    var pane = document.querySelector('[data-module="plots"]');
    if (!pane) return;
    renderList();
    var addBtn = document.getElementById('my-plots-add-btn');
    if (addBtn) addBtn.addEventListener('click', function () { showForm(null); });
    var form = document.getElementById('my-plots-form');
    if (form) form.addEventListener('submit', handleSubmit);
    var cancelBtn = document.getElementById('my-plots-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', function () { hideForm(); });
    bindLocationButtons();
    window.addEventListener('agritime:data-synced', renderList);
  }

  function bindLocationButtons() {
    var autoBtn = document.getElementById('plot-loc-auto');
    var mapBtn = document.getElementById('plot-loc-map');
    var btn3d = document.getElementById('plot-loc-3d');
    if (autoBtn) autoBtn.addEventListener('click', autoLocate);
    if (mapBtn) mapBtn.addEventListener('click', mapPick);
    if (btn3d) btn3d.addEventListener('click', mapPick3D);
  }

  function autoLocate() {
    if (!window.LocationPicker || !window.LocationPicker.getCurrentLocation) {
      alert('定位组件未加载，请刷新页面重试');
      return;
    }
    var btn = document.getElementById('plot-loc-auto');
    if (btn) btn.textContent = '定位中…';
    var p = window.LocationPicker.getCurrentLocation();
    if (!p || !p.then) { if (btn) btn.textContent = '📍 自动定位'; return; }
    p.then(function (loc) {
      if (btn) btn.textContent = '📍 自动定位';
      if (!loc || !loc.lat) { alert('无法获取定位，请检查权限或使用地图框地'); return; }
      setPlotLocation({ lat: loc.lat, lon: loc.lon, name: loc.lat.toFixed(4) + ', ' + loc.lon.toFixed(4) });
    }).catch(function () {
      if (btn) btn.textContent = '📍 自动定位';
      alert('定位失败，请使用地图框地');
    });
  }

  function mapPick() {
    if (!window.LocationPicker || !window.LocationPicker.open) { alert('地图组件未加载'); return; }
    window.LocationPicker.open(function (res) {
      if (!res) return;
      setPlotLocation(res);
      if (res.mode === 'polygon' && res.polygon) analyzePolygon(res.polygon, res);
    }, { draw: true, mode: 'draw' });
  }

  function mapPick3D() {
    if (!window.Plot3D || !window.Plot3D.open) { alert('3D 地图组件未加载，请刷新页面重试'); return; }
    var lat = parseFloat(document.getElementById('plot-lat').value);
    var lon = parseFloat(document.getElementById('plot-lon').value);
    var existing = null;
    try {
      var raw = document.getElementById('plot-polygon').value;
      var parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed) && parsed.length >= 3) existing = parsed;
    } catch (e) { existing = null; }

    window.Plot3D.open({
      center: isFinite(lat) && isFinite(lon) ? { lat: lat, lon: lon } : { lat: (window.AgriDefaults||{}).lat || 35.07, lon: (window.AgriDefaults||{}).lon || 116.31 },
      polygon: existing,
      onConfirm: function (res) {
        setPlotLocation(res);
        analyzePolygon(res.polygon, res);
      }
    });
  }

  var cropProfileCache = null;

  function loadCropProfiles(cb) {
    if (cropProfileCache) { cb(cropProfileCache); return; }
    fetch('/api/suitability?list=1', { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (b) {
        var list = (b && b.data && b.data.profiles) || [];
        cropProfileCache = list;
        cb(list);
      })
      .catch(function () { cb([]); });
  }

  function renderCropFit(box, d) {
    var wrap = document.createElement('div');
    wrap.className = 'plot-cropfit';

    var title = document.createElement('div');
    title.className = 'plot-cropfit-title';
    title.textContent = '这块地能种什么作物？';
    wrap.appendChild(title);

    var hint = document.createElement('p');
    hint.className = 'plot-analysis-label';
    hint.textContent = '地块综合分是「地好不好」，作物适配是「这块地能不能种它」；后者按作物档案判硬约束。';
    wrap.appendChild(hint);

    var row = document.createElement('div');
    row.className = 'plot-cropfit-row';

    var sel = document.createElement('select');
    sel.setAttribute('aria-label', '选择要判定的作物');
    sel.innerHTML = '<option value="">选一个作物</option>';
    row.appendChild(sel);

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-primary';
    btn.textContent = '判定';
    row.appendChild(btn);
    wrap.appendChild(row);

    var out = document.createElement('div');
    out.className = 'plot-cropfit-out';
    wrap.appendChild(out);
    box.appendChild(wrap);

    loadCropProfiles(function (list) {
      list.forEach(function (p) {
        var o = document.createElement('option');
        o.value = p.crop;
        o.textContent = p.crop + '（pH ' + p.phMin + '~' + p.phMax + '）';
        sel.appendChild(o);
      });
    });

    btn.addEventListener('click', function () {
      var crop = sel.value;
      if (!crop) { out.textContent = '先选一个作物'; return; }
      var t = d.terrain || {};
      var soil = d.soil || {};
      var qs = ['crop=' + encodeURIComponent(crop)];
      if (t.slopeDeg != null) qs.push('slopeDeg=' + t.slopeDeg);
      if (soil.moisture != null) qs.push('moisture=' + soil.moisture);
      if (d.type) qs.push('type=' + encodeURIComponent(d.type));
      out.textContent = '正在判定…';
      fetch('/api/suitability?' + qs.join('&'), { credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (b) {
          if (!b || !b.data) { out.textContent = '判定接口不可用'; return; }
          renderCropVerdict(out, b.data);
        })
        .catch(function () { out.textContent = '判定失败，请稍后再试'; });
    });
  }

  function renderCropVerdict(out, v) {
    out.innerHTML = '';
    if (v.profileFound === false) {
      var none = document.createElement('p');
      none.className = 'plot-cropfit-advice';
      none.textContent = v.advice;
      out.appendChild(none);
      return;
    }
    var head = document.createElement('div');
    head.className = 'plot-cropfit-head ' + (v.applicable ? 'is-ok' : 'is-bad');
    var badge = document.createElement('span');
    badge.className = 'plot-cropfit-badge'; badge.textContent = v.verdict || '';
    head.appendChild(badge);
    var strong = document.createElement('strong');
    strong.textContent = v.crop || ''; head.appendChild(strong);
    if (v.applicable) {
      var score = document.createElement('span');
      score.className = 'plot-cropfit-score'; score.textContent = v.score + ' 分';
      head.appendChild(score);
    }
    out.appendChild(head);

    (v.failures || []).forEach(function (f) {
      var why = document.createElement('p');
      why.className = 'plot-cropfit-fail';
      why.textContent = f.message;
      out.appendChild(why);
      if (f.fix) {
        var fix = document.createElement('p');
        fix.className = 'plot-cropfit-advice';
        fix.textContent = '怎么办：' + f.fix;
        out.appendChild(fix);
      }
    });

    if (v.applicable && v.advice) {
      var adv = document.createElement('p');
      adv.className = 'plot-cropfit-advice';
      adv.textContent = v.advice;
      out.appendChild(adv);
    }

    if (v.evidence && v.evidence.length) {
      var det = document.createElement('details');
      det.className = 'plot-cropfit-evidence';
      var sum = document.createElement('summary');
      sum.textContent = '判定依据（' + v.evidence.length + ' 条）';
      det.appendChild(sum);
      var ul = document.createElement('ul');
      v.evidence.forEach(function (e) {
        var li = document.createElement('li');
        li.textContent = e.key + '：' + e.value + ' — ' + e.source
          + '（' + e.method + '，' + e.resolution + '，置信度 ' + e.confidence + '）';
        ul.appendChild(li);
      });
      det.appendChild(ul);
      out.appendChild(det);
    }
  }

  function analyzePolygon(polygon, res) {
    var seq = ++analyzeSeq;
    var box = document.getElementById('plot-analysis-preview');
    if (box) {
      box.hidden = false;
      box.innerHTML = '<div class="plot-analysis-loading">正在分析地形与土壤…</div>';
    }
    var typeEl = document.querySelector('#my-plots-form [name="plot-type"]');
    fetch('/api/plots/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(withMeasured({
        polygon: polygon,
        type: (typeEl && typeEl.value) || 'farmland'
      }))
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (out) {
      if (seq !== analyzeSeq) return; // 只接受最新一次描边的分析结果
      var d = out && out.error ? null : out;
      if (!d || d.score == null) throw new Error((out && out.error) || '返回为空');
      var hidden = document.getElementById('plot-analysis');
      if (hidden) hidden.value = JSON.stringify(d);
      if (res) applyAnalysisToForm(d, res);
      renderAnalysisPreview(box, d);
    }).catch(function (err) {
      if (seq !== analyzeSeq || !box) return;
      if (window.UiState) {
        window.UiState.error(box, {
          text: '分析失败：' + (err.message || '网络异常'),
          hint: '面积已保存，评分稍后重试。',
          onRetry: function () { analyzePolygon(polygon, res); }
        });
      } else {
        box.innerHTML = '<div class="plot-analysis-error">分析失败：' +
          (err.message || '网络异常') + '，面积已保存，评分稍后重试</div>';
      }
    });
  }

  function applyAnalysisToForm(d, res) {
    var shapeSelect = document.querySelector('#my-plots-form [name="plot-shape"]');
    var slopeInput = document.querySelector('#my-plots-form [name="plot-slope"]');
    var aspectOut = document.getElementById('plot-aspect');
    var areaInput = document.querySelector('#my-plots-form [name="plot-area"]');
    var suitInput = document.getElementById('plot-suitability');

    var g = d.geometry || {};
    if (areaInput) {
      if (g.areaMu != null) areaInput.value = fmtMu(g.areaMu);
      else if (res && res.areaMu) areaInput.value = fmtMu(res.areaMu);
    }
    if (shapeSelect && g.compactness != null) {
      shapeSelect.value = g.compactness >= 0.7 ? 'rectangle'
        : g.compactness >= 0.45 ? 'strip' : 'irregular';
    }
    if (slopeInput && d.terrain && d.terrain.slopeDeg != null) {
      slopeInput.value = Math.round(d.terrain.slopeDeg * 10) / 10;
    }
    if (aspectOut) {
      var t = d.terrain || {};
      aspectOut.textContent = t.aspectLabel || (t.available ? '平地' : '未取到高程');
    }
    if (suitInput) {
      suitInput.value = JSON.stringify({
        status: d.level || 'unknown',
        score: d.score,
        areaMu: g.areaMu,
        areaSqm: g.areaM2,
        slopeDeg: d.terrain && d.terrain.slopeDeg,
        aspect: d.terrain && d.terrain.aspectLabel,
        limits: (d.limits || []).map(function (l) { return l.label; })
      });
    }
  }

  function fmtMu(v) {
    var n = Number(v);
    if (!isFinite(n)) return '';
    return n >= 1 ? (Math.round(n * 10) / 10).toFixed(1) : (Math.round(n * 100) / 100).toFixed(2);
  }

  function reanalyzePlot(plot, box) {
    if (!plot.polygon || plot.polygon.length < 3) {
      alert('这块地还没有框选范围，请先点击「3D 框选地形」描出边界');
      return;
    }
    var holder = document.createElement('div');
    holder.className = 'plot-analysis-loading';
    holder.textContent = '正在分析地形与土壤…';
    box.appendChild(holder);
    fetch('/api/plots/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(withMeasured({ polygon: plot.polygon, type: plot.type || 'farmland', extended: true }, plot.plotId))
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) {
      if (!d || d.score == null) throw new Error((d && d.error) || '分析返回为空');
      if (window.MyPlotsStore) {
        window.MyPlotsStore.update(plot.plotId, {
          analysis: d,
          analysisAt: new Date().toISOString(),
          area: (d.geometry && d.geometry.areaMu) || plot.area
        });
        plot.analysis = d;
        plot.area = (d.geometry && d.geometry.areaMu) || plot.area;
      }
      holder.remove();
      var rb = document.createElement('div');
      rb.className = 'my-plots-analysis';
      renderAnalysisPreview(rb, d);
      box.insertBefore(rb, box.querySelector('.my-plots-card-meta') || null);
      renderList();
    }).catch(function (err) {
      holder.className = 'plot-analysis-error';
      holder.textContent = '分析失败：' + (err.message || '网络异常');
    });
  }

  function renderPlotCrops(plot, detail) {
    var all = window.MyCropsStore ? window.MyCropsStore.list() : [];
    var mine = all.filter(function (r) { return r.plotId && r.plotId === plot.plotId; });

    var box = document.createElement('div');
    box.className = 'my-plots-env-section';
    var title = document.createElement('div');
    title.className = 'my-plots-env-section-title';
    title.textContent = '种植档案';
    box.appendChild(title);

    if (!mine.length) {
      var empty = document.createElement('div');
      empty.className = 'my-plots-card-meta';
      empty.textContent = '这块地还没有作物记录。在农事日历点「确认已播种」后会自动关联到这里；收获后到「我的作物」补录产量，才能看地力趋势。';
      box.appendChild(empty);
    } else {
      var body = document.createElement('div');
      body.className = 'my-plots-history';
      body.textContent = '正在整理历年记录…';
      box.appendChild(body);
      loadPlotHistory(plot, mine, body);
    }

    var rec = (plot.analysis && plot.analysis.crops) || [];
    if (rec.length) {
      var recTitle = document.createElement('div');
      recTitle.className = 'my-plots-env-section-title';
      recTitle.textContent = '这块地适合种';
      box.appendChild(recTitle);
      var tags = document.createElement('div');
      tags.className = 'my-plots-crop-tags';
      rec.slice(0, 5).forEach(function (c) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'my-plots-crop-tag';
        btn.textContent = c.name + (c.fit ? ' · ' + c.fit : '');
        btn.addEventListener('click', function () {
          var input = document.getElementById('crop');
          if (input) {
            input.value = c.name;
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
          if (window.Sidebar && window.Sidebar.switchModule) window.Sidebar.switchModule('calendar');
        });
        tags.appendChild(btn);
      });
      box.appendChild(tags);
    }
    detail.appendChild(box);
  }


  function loadPlotHistory(plot, mine, host) {
    var payload = mine.map(function (r) {
      return {
        recordId: r.recordId,
        cropId: r.cropId || '',
        cropName: r.cropName || '',
        sowDate: r.sownDate || '',
        harvestDate: r.harvestDate || '',
        yield: r.yieldKg != null ? r.yieldKg : null,
        unit: 'kg',
        year: r.sownDate ? Number(String(r.sownDate).slice(0, 4)) : null,
        note: r.remark || ''
      };
    });
    fetch('/api/plots/history/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: payload })
    })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (d) { renderPlotHistory(host, d.data || {}, plot, mine); })
      .catch(function () { localCropRows(host, mine, true); });
  }

  function renderPlotHistory(host, data, plot, mine) {
    host.innerHTML = '';
    var records = Array.isArray(data.records) ? data.records : [];
    if (!records.length) { localCropRows(host, mine, false); return; }

    (data.continuousWarnings || []).forEach(function (w) {
      var warn = document.createElement('div');
      warn.className = 'my-plots-history-warn';
      warn.textContent = '连作提示：' + w.years + ' 连续种「' + w.crop + '」。' + w.risk;
      host.appendChild(warn);
    });

    var groups = {};
    records.forEach(function (r) {
      var y = r.year || (r.sowDate ? Number(String(r.sowDate).slice(0, 4)) : 0);
      if (!groups[y]) groups[y] = [];
      groups[y].push(r);
    });
    Object.keys(groups).sort(function (a, b) { return Number(b) - Number(a); }).forEach(function (y) {
      var gh = document.createElement('div');
      gh.className = 'my-plots-history-year';
      gh.textContent = Number(y) > 0 ? y + ' 年' : '年份未填';
      host.appendChild(gh);
      groups[y].forEach(function (r) {
        var row = document.createElement('div');
        row.className = 'my-plots-crop-row';
        var name = document.createElement('span');
        name.className = 'my-plots-crop-name';
        name.textContent = r.cropName || '未命名作物';
        var meta = document.createElement('span');
        meta.className = 'my-plots-crop-meta';
        var bits = [];
        if (r.sowDate) bits.push('播期 ' + r.sowDate);
        if (r.harvestDate) bits.push('收获 ' + r.harvestDate);
        if (r['yield'] != null) bits.push('产量 ' + r['yield'] + ' kg');
        meta.textContent = bits.join(' · ') || '未填产量与收获期';
        row.appendChild(name);
        row.appendChild(meta);
        host.appendChild(row);
      });
    });

    var trend = data.yieldTrend || {};
    var t = document.createElement('div');
    t.className = 'my-plots-history-trend';
    if (trend.available && trend.points && trend.points.length >= 2) {
      var first = trend.points[0];
      var last = trend.points[trend.points.length - 1];
      var dir = trend.direction === 'up' ? '上升' : trend.direction === 'down' ? '下降' : '基本持平';
      var pct = trend.changePct != null ? '（' + trend.changePct + '%）' : '';
      t.textContent = '产量趋势：' + first.year + ' 年 ' + first['yield'] + ' kg → '
        + last.year + ' 年 ' + last['yield'] + ' kg，' + dir + pct;
    } else {
      t.textContent = '产量趋势：' + (trend.hint || '补录产量后可看趋势');
    }
    host.appendChild(t);

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-ghost my-plots-history-export';
    btn.textContent = '导出 CSV';
    btn.addEventListener('click', function () { exportPlotHistory(plot, records); });
    host.appendChild(btn);

    var full = document.createElement('a');
    full.className = 'btn btn-ghost my-plots-history-full';
    var fullPlotId = plot && (plot.plotId || plot.recordId || plot.id);
    full.href = 'history.html' + (fullPlotId ? '?plotId=' + encodeURIComponent(fullPlotId) : '');
    full.textContent = '完整历史列表';
    host.appendChild(full);
  }

  function localCropRows(host, mine, degraded) {
    host.innerHTML = '';
    if (degraded) {
      var note = document.createElement('div');
      note.className = 'my-plots-history-warn';
      note.textContent = '档案分析暂不可用，以下是本机记录。';
      host.appendChild(note);
    }
    mine.forEach(function (r) {
      var row = document.createElement('div');
      row.className = 'my-plots-crop-row';
      var name = document.createElement('span');
      name.className = 'my-plots-crop-name';
      name.textContent = r.cropName || '未命名作物';
      var meta = document.createElement('span');
      meta.className = 'my-plots-crop-meta';
      var bits = [];
      if (r.sownDate) bits.push('播期 ' + r.sownDate);
      if (r.sownDate) {
        var days = Math.floor((Date.now() - new Date(r.sownDate + 'T00:00:00').getTime()) / 86400000);
        if (days >= 0) bits.push('已种 ' + days + ' 天');
      }
      if (r.yieldKg != null) bits.push('产量 ' + r.yieldKg + ' kg');
      if (r.growthVigor) bits.push('长势 ' + r.growthVigor);
      meta.textContent = bits.join(' · ');
      row.appendChild(name);
      row.appendChild(meta);
      host.appendChild(row);
    });
  }

  function csvCell(v) {
    var s = v == null ? '' : String(v);
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function exportPlotHistory(plot, records) {
    if (!records.length) return;
    var rows = [['年份', '作物', '播种期', '收获期', '产量', '单位', '备注']];
    records.forEach(function (r) {
      rows.push([r.year, r.cropName, r.sowDate, r.harvestDate, r['yield'], 'kg', r.note]);
    });
    var text = '\ufeff' + rows.map(function (row) {
      return row.map(csvCell).join(',');
    }).join('\r\n');
    var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = (plot.name || '地块') + '-种植档案.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function renderAnalysisPreview(box, d) {
    if (!box) return;
    box.innerHTML = '';

    var head = document.createElement('div');
    head.className = 'plot-analysis-head';
    var score = document.createElement('span');
    score.className = 'plot-analysis-score';
    score.textContent = d.score == null ? '—' : d.score;
    var meta = document.createElement('div');
    var level = document.createElement('strong');
    level.textContent = d.level || '待评估';
    var label = document.createElement('span');
    label.className = 'plot-analysis-label';
    label.textContent = (d.type === 'pond' ? '塘址' : '地块') + '综合适宜度';
    meta.appendChild(level);
    meta.appendChild(document.createElement('br'));
    meta.appendChild(label);
    head.appendChild(score);
    head.appendChild(meta);
    box.appendChild(head);

    var facts = [];
    var g = d.geometry || {};
    var t = d.terrain || {};
    if (g.areaMu != null) facts.push('面积 ' + fmtMu(g.areaMu) + ' 亩');
    if (g.perimeterM != null) facts.push('周长 ' + g.perimeterM + ' m');
    if (t.available) {
      if (t.slopeDeg != null) facts.push('坡度 ' + t.slopeDeg + '°');
      if (t.relief != null) facts.push('高差 ' + t.relief + ' m');
      if (t.elevMin != null && t.elevMax != null) facts.push('高程 ' + t.elevMin + '~' + t.elevMax + ' m');
      if (t.aspectLabel) facts.push('坡向 ' + t.aspectLabel);
      if (t.sampleCount) facts.push('DEM 采样 ' + t.sampleCount + ' 点');
    } else {
      facts.push('地形数据未取到，地形项不计分');
    }
    if (d.soil && d.soil.soilType) facts.push('土壤 ' + d.soil.soilType);
    if (d.region) facts.push('区划 ' + d.region);
    if (facts.length) {
      var f = document.createElement('div');
      f.className = 'plot-analysis-facts';
      f.textContent = facts.join(' · ');
      box.appendChild(f);
    }

    if (d.factors && d.factors.length) {
      var wrap = document.createElement('div');
      wrap.className = 'my-plots-analysis-factors';
      d.factors.forEach(function (fa) {
        var row = document.createElement('div');
        row.className = 'my-plots-analysis-factor';
        var k = document.createElement('span');
        k.textContent = fa.label;
        var bar = document.createElement('i');
        var lv = fa.score >= 80 ? '' : fa.score >= 60 ? ' plot-factor-bar--mid' : ' plot-factor-bar--low';
        bar.className = 'plot-factor-bar' + lv;
        bar.style.setProperty('--w', Math.max(0, Math.min(100, fa.score)) + '%');
        var v = document.createElement('b');
        v.textContent = Math.round(fa.score);
        row.appendChild(k);
        row.appendChild(bar);
        row.appendChild(v);
        row.title = [fa.note, fa.source, fa.method].filter(Boolean).join('\n');
        wrap.appendChild(row);
      });
      box.appendChild(wrap);
      var note = document.createElement('div');
      note.className = 'plot-analysis-label';
      note.textContent = '权重：' + d.factors.map(function (fa) {
        return fa.label + ' ' + Math.round(fa.weight * 100) + '%';
      }).join(' · ');
      box.appendChild(note);

      var detail = document.createElement('details');
      detail.className = 'plot-factor-detail';
      var summary = document.createElement('summary');
      summary.textContent = '因子说明（数据来源与算法）';
      detail.appendChild(summary);
      var ul = document.createElement('ul');
      d.factors.forEach(function (fa) {
        var li = document.createElement('li');
        li.textContent = fa.label + '（权重 ' + Math.round(fa.weight * 100) + '%）：'
          + (fa.source || '来源未标注') + '；' + (fa.method || '算法未标注');
        ul.appendChild(li);
      });
      detail.appendChild(ul);
      box.appendChild(detail);

      renderCropFit(box, d);

      if (d.factorNotes && d.factorNotes.length) {
        var miss = document.createElement('p');
        miss.className = 'plot-factor-missing';
        miss.textContent = d.factorNotes.join('；');
        box.appendChild(miss);
      }
    }

    if (d.limits && d.limits.length) {
      var lim = document.createElement('div');
      lim.className = 'plot-analysis-limit';
      lim.innerHTML = '<strong>限制因子：</strong>';
      d.limits.forEach(function (l, i) {
        var line = document.createElement('div');
        line.textContent = (i + 1) + '. ' + l.label + '（' +
          (l.severity === 'high' ? '高' : l.severity === 'mid' ? '中' : '低') + '）— ' + l.detail;
        lim.appendChild(line);
      });
      box.appendChild(lim);
    }

    if (d.suitableCrops && d.suitableCrops.length) {
      var crops = document.createElement('div');
      crops.className = 'plot-analysis-crops';
      var ct = document.createElement('span');
      ct.className = 'plot-analysis-crops-title';
      ct.textContent = '推荐种：';
      crops.appendChild(ct);
      d.suitableCrops.slice(0, 5).forEach(function (c) {
        var tag = document.createElement('button');
        tag.type = 'button';
        tag.className = 'plot-analysis-crop';
        tag.textContent = c.name + ' ' + Math.round(c.score) + '分';
        tag.title = c.reason + '（全生育期约 ' + c.days + ' 天）';
        tag.addEventListener('click', function () {
          var input = document.getElementById('crop');
          if (input) {
            input.value = c.name;
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
          if (window.Sidebar && window.Sidebar.switchModule) window.Sidebar.switchModule('calendar');
        });
        crops.appendChild(tag);
      });
      box.appendChild(crops);
    }

    if (d.summary) {
      var s = document.createElement('div');
      s.className = 'plot-analysis-label';
      s.style.marginTop = '8px';
      s.textContent = d.summary;
      box.appendChild(s);
    }
  }

  function setPlotLocation(res) {
    if (!res) return;
    var lat = res.lat != null ? res.lat : (res.center && res.center.lat);
    var lon = res.lon != null ? res.lon : (res.center && res.center.lon);
    var latInput = document.getElementById('plot-lat');
    var lonInput = document.getElementById('plot-lon');
    var locInput = document.getElementById('plot-location');
    if (latInput) latInput.value = lat != null ? lat : '';
    if (lonInput) lonInput.value = lon != null ? lon : '';
    if (locInput && res.name) locInput.value = res.name;

    var polyInput = document.getElementById('plot-polygon');
    var suitInput = document.getElementById('plot-suitability');
    var areaInput = document.querySelector('#my-plots-form [name="plot-area"]');
    var shapeSelect = document.querySelector('#my-plots-form [name="plot-shape"]');

    if (res.mode && res.mode.indexOf('polygon') === 0 && Array.isArray(res.polygon) && res.polygon.length >= 3) {
      if (polyInput) polyInput.value = JSON.stringify(res.polygon);
      if (suitInput) {
        suitInput.value = JSON.stringify({
          status: res.suitability ? res.suitability.status : 'unknown',
          reason: res.suitability ? res.suitability.reason : '',
          areaSqm: res.areaSqm,
          areaMu: res.areaMu
        });
      }
      if (areaInput && res.areaMu != null) areaInput.value = res.areaMu;
      if (shapeSelect) shapeSelect.value = 'irregular';
    } else {
      if (polyInput) polyInput.value = '';
      if (suitInput) suitInput.value = '';
    }
  }

  function renderList() {
    var container = document.getElementById('my-plots-list');
    if (!container || !window.MyPlotsStore) return;
    try { document.dispatchEvent(new CustomEvent('agritime:plots-changed')); } catch (e) { /* 老浏览器忽略 */ }
    var items = window.MyPlotsStore.list();
    container.innerHTML = '';
    if (!items.length) {
      if (window.UiState) {
        window.UiState.empty(container, {
          icon: '📍',
          text: '还没有地块。框一块地，就能看到坡度、墒情和适合种什么。',
          actionText: '框一块地',
          onAction: function () { showForm(null); }
        });
      } else {
        container.innerHTML = '<div class="my-plots-empty">还没有地块记录，点击「添加地块」开始管理</div>';
      }
      return;
    }
    var cards = document.createElement('div');
    cards.className = 'my-plots-cards';
    items.forEach(function (p) { cards.appendChild(renderCard(p)); });
    container.appendChild(cards);
  }

  function renderCard(p) {
    var a = p.analysis || null;
    var card = document.createElement('div');
    card.className = 'my-plots-card';

    var head = document.createElement('div');
    head.className = 'my-plots-card-head';
    var name = document.createElement('div');
    name.className = 'my-plots-card-name';
    name.textContent = p.name || '未命名地块';
    head.appendChild(name);
    if (p.area) {
      var area = document.createElement('span');
      area.className = 'my-plots-card-area';
      area.textContent = fmtMu(p.area) + ' 亩';
      var est = document.createElement('em');
      est.className = 'my-plots-card-est';
      est.textContent = '估算';
      est.title = '按框选边界计算，不是实测面积';
      area.appendChild(est);
      head.appendChild(area);
    }
    var typeBadge = document.createElement('div');
    typeBadge.className = 'my-plots-card-type';
    typeBadge.textContent = PLOT_TYPES[p.type] || p.type || '未分类';
    head.appendChild(typeBadge);
    card.appendChild(head);

    var cover = document.createElement('div');
    cover.className = 'my-plots-card-cover';
    var coverLabel = (a && a.landCover && a.landCover.label) || PLOT_TYPES[p.type] || '耕地';
    var waterKm = a && a.waterDistanceKm != null ? a.waterDistanceKm : null;
    cover.textContent = '土地覆盖：' + coverLabel
      + ' · 常年水距 ' + (waterKm != null ? waterKm + 'km' : '未测');
    if (waterKm == null) cover.title = '打开地块详情会补充水源与道路数据';
    card.appendChild(cover);

    var scoreVal = (a && a.score != null) ? a.score
      : (p.suitability && p.suitability.score != null ? p.suitability.score : null);
    var scoreRow = document.createElement('div');
    scoreRow.className = 'my-plots-card-score';
    if (scoreVal != null) {
      var scoreText = document.createElement('span');
      scoreText.className = 'my-plots-card-score-num';
      scoreText.textContent = '评分：' + scoreVal;
      scoreRow.appendChild(scoreText);
      if (a && a.scoreConfidence) {
        var conf = document.createElement('span');
        conf.className = 'my-plots-card-conf conf-' + a.scoreConfidence;
        conf.textContent = a.scoreConfidence + ' confidence';
        if (a.scoreConfidenceNote) conf.title = a.scoreConfidenceNote;
        scoreRow.appendChild(conf);
      }
    } else {
      scoreRow.textContent = '评分：待分析';
    }
    card.appendChild(scoreRow);

    var fix = document.createElement('div');
    fix.className = 'my-plots-card-fix';
    var imp = a && a.topImprovement;
    if (imp && imp.label) {
      fix.textContent = '最该补：' + imp.label + (imp.advice ? '（' + imp.advice + '）' : '');
    } else if (a && a.limits && a.limits.length) {
      fix.textContent = '最该补：' + a.limits[0].label + '（' + (a.limits[0].detail || '注意规避') + '）';
    } else if (!a) {
      fix.textContent = '最该补：框一次边界做分析，才能给出改进建议';
    } else {
      fix.textContent = '最该补：暂无明显短板，保持当前管理';
    }
    card.appendChild(fix);

    var meta = document.createElement('div');
    meta.className = 'my-plots-card-meta';
    var locSpan = document.createElement('span');
    locSpan.textContent = '📍 ' + (p.location || (p.lat && p.lon ? Number(p.lat).toFixed(3) + ',' + Number(p.lon).toFixed(3) : '未定位'));
    meta.appendChild(locSpan);
    if (p.polygon && p.polygon.length >= 3) {
      var g = document.createElement('span'); g.className = 'my-plots-card-range'; g.textContent = '已绘范围'; meta.appendChild(g);
    }
    if (p.suitability && p.suitability.status === 'caution') {
      var w = document.createElement('span'); w.className = 'my-plots-card-warn'; w.textContent = '城市绿地'; meta.appendChild(w);
    }
    var shownSlope = p.slope || (p.angle && Math.abs(p.angle) <= 90 ? p.angle : 0);
    if (shownSlope) { var sl = document.createElement('span'); sl.textContent = '坡度：' + shownSlope + '°'; meta.appendChild(sl); }
    if (p.terrace) { var tt = document.createElement('span'); tt.textContent = '梯田'; meta.appendChild(tt); }
    card.appendChild(meta);

    var actions = document.createElement('div');
    actions.className = 'my-plots-card-actions';
    var evBtn = document.createElement('button');
    evBtn.type = 'button'; evBtn.className = 'btn btn-ghost'; evBtn.textContent = '查看证据';
    evBtn.addEventListener('click', function () { openPlotEvidence(p); });
    actions.appendChild(evBtn);

    var tlBtn = document.createElement('button');
    tlBtn.type = 'button'; tlBtn.className = 'btn btn-ghost'; tlBtn.textContent = '查看时间线';
    tlBtn.addEventListener('click', function () { gotoTimeline(p); });
    actions.appendChild(tlBtn);

    var detailBtn = document.createElement('button');
    detailBtn.type = 'button'; detailBtn.className = 'btn btn-primary'; detailBtn.textContent = '查看详情';
    detailBtn.addEventListener('click', function () { showDetail(p); });
    actions.appendChild(detailBtn);
    var editBtn = document.createElement('button');
    editBtn.type = 'button'; editBtn.className = 'btn btn-ghost'; editBtn.textContent = '编辑';
    editBtn.addEventListener('click', function () { showForm(p); });
    actions.appendChild(editBtn);
    var delBtn = document.createElement('button');
    delBtn.type = 'button'; delBtn.className = 'btn btn-ghost'; delBtn.textContent = '删除';
    delBtn.addEventListener('click', function () {
      if (confirm('确认删除地块「' + (p.name || '未命名') + '」？')) {
        window.MyPlotsStore.remove(p.plotId);
        renderList();
      }
    });
    actions.appendChild(delBtn);
    card.appendChild(actions);
    return card;
  }

  function factorResolution(key) {
    return {
      terrain: 'DEM 90m（批量采样）', soil: 'Open-Meteo 土壤网格', climate: 'Open-Meteo 预报网格',
      shape: '用户描点（估算）', drainage: 'DEM 90m + 预报', light: 'DEM 90m + 纬度',
      wind: 'Open-Meteo 预报网格', texture: 'SoilGrids 250m', water: 'OSM 1.5km 缓冲',
      road: 'OSM 1.5km 缓冲'
    }[key] || '地块级估算';
  }

  function plotEvidenceItems(p) {
    var a = p.analysis || null;
    var when = (a && a.analyzedAt) || (p.updatedAt || '').slice(0, 10) || '未记录';
    var conf = (a && a.scoreConfidence) || 'medium';
    var items = [];
    if (a && a.score != null) {
      items.push({
        label: '综合评分', value: a.score, unit: '分',
        source: '地块分析模型（地形/土壤/气候/形状/水源加权）',
        observedAt: when, method: '各因子加权求和',
        confidence: conf, resolution: '地块级',
        extra: a.level ? ('评级：' + a.level) : ''
      });
    }
    ((a && a.factors) || []).forEach(function (f) {
      items.push({
        label: f.label, value: f.score, unit: '分',
        source: f.source || '站内计算', observedAt: when,
        method: (f.method || '模型推算') + '；权重 ' + Math.round((f.weight || 0) * 100) + '%',
        confidence: conf, resolution: factorResolution(f.key),
        extra: f.note || ''
      });
    });
    if (a && a.waterDistanceKm != null) {
      items.push({
        label: '常年水距', value: a.waterDistanceKm, unit: 'km',
        source: 'OpenStreetMap / Overpass（水体、河渠）', observedAt: when,
        method: '取 1.5 公里内最近水体或河渠的直线距离',
        confidence: 'medium', resolution: 'OSM 矢量（1.5km 缓冲）'
      });
    }
    if (p.area) {
      items.push({
        label: '面积', value: fmtMu(p.area), unit: '亩',
        source: '地块边界（用户框选）', observedAt: when,
        method: '球面多边形面积', confidence: 'medium',
        resolution: 'GPS 描点（估算，非实测）'
      });
    }
    if (!items.length) {
      items.push({
        label: '地块证据', value: '未知', unit: '',
        source: '尚未分析', observedAt: when, method: '无',
        confidence: 'none', resolution: '无'
      });
    }
    return items;
  }

  function openPlotEvidence(p) {
    var items = plotEvidenceItems(p);
    if (window.EvidenceDrawer && window.EvidenceDrawer.openItems) {
      window.EvidenceDrawer.openItems('地块「' + (p.name || '未命名') + '」的证据', items);
      return;
    }
    if (window.openEvidence) { window.openEvidence('', { lat: p.lat, lon: p.lon }); return; }
    if (window.showToast) window.showToast('证据抽屉未加载，稍后再试', 'info');
  }

  function latestCropOfPlot(p) {
    var all = window.MyCropsStore ? window.MyCropsStore.list() : [];
    var rec = null;
    all.forEach(function (r) {
      if (r.plotId !== p.plotId) return;
      if (!rec || (r.createdAt || '') >= (rec.createdAt || '')) rec = r;
    });
    return rec;
  }

  function gotoTimeline(p) {
    var rec = latestCropOfPlot(p);
    if (!rec) {
      if (window.showToast) window.showToast('这块地还没有作物记录，先在农事日历选一个作物', 'info');
      if (window.Sidebar && window.Sidebar.switchModule) window.Sidebar.switchModule('calendar');
      return;
    }
    var params = new URLSearchParams();
    params.set('crop', rec.cropId || rec.cropName || '');
    if (rec.cropName) params.set('cropName', rec.cropName);
    if (rec.sownDate) params.set('sowDate', rec.sownDate);
    if (p.lat != null) params.set('lat', p.lat);
    if (p.lon != null) params.set('lon', p.lon);
    params.set('plotId', p.plotId);
    window.location.href = 'timeline.html?' + params.toString();
  }

  function showForm(record) {
    var form = document.getElementById('my-plots-form');
    if (!form) return;
    form.classList.add('show');
    var f = form.elements;
    f['plot-id'].value = record ? record.plotId : '';
    f['plot-name'].value = record ? (record.name || '') : '';
    f['plot-type'].value = record ? (record.type || 'farmland') : 'farmland';
    f['plot-location'].value = record ? (record.location || '') : '';
    f['plot-lat'].value = record ? (record.lat || '') : '';
    f['plot-lon'].value = record ? (record.lon || '') : '';
    f['plot-shape'].value = record ? (record.shape || 'rectangle') : 'rectangle';
    f['plot-slope'].value = record ? (record.slope || 0) : 0;
    var aspectOut = document.getElementById('plot-aspect');
    if (aspectOut) {
      aspectOut.textContent = (record && record.aspectLabel) || '框选后自动识别';
    }
    f['plot-terrace'].checked = record ? !!record.terrace : false;
    f['plot-area'].value = record ? (record.area || '') : '';
    f['plot-remark'].value = record ? (record.remark || '') : '';
    if (f['plot-polygon']) f['plot-polygon'].value = record && record.polygon ? JSON.stringify(record.polygon) : '';
    if (f['plot-suitability']) f['plot-suitability'].value = record && record.suitability ? JSON.stringify(record.suitability) : '';
    form.scrollIntoView({ behavior: 'smooth' });
  }

  function hideForm() {
    var form = document.getElementById('my-plots-form');
    if (form) form.classList.remove('show');
  }

  function handleSubmit(e) {
    e.preventDefault();
    var f = e.target.elements;
    var name = f['plot-name'].value.trim();
    if (!name) { alert('请输入地块名称'); return; }
    var lat = parseFloat(f['plot-lat'].value);
    var lon = parseFloat(f['plot-lon'].value);
    if (!isFinite(lat) || !isFinite(lon)) { alert('请通过自动定位或地图选点设置地块位置'); return; }
    var polygon = null;
    try {
      var polyRaw = f['plot-polygon'] ? f['plot-polygon'].value : '';
      var polyParsed = polyRaw ? JSON.parse(polyRaw) : null;
      if (Array.isArray(polyParsed) && polyParsed.length >= 3) polygon = polyParsed;
    } catch (e) { polygon = null; }

    var suitability = null;
    try {
      var suitRaw = f['plot-suitability'] ? f['plot-suitability'].value : '';
      suitability = suitRaw ? JSON.parse(suitRaw) : null;
    } catch (e) { suitability = null; }

    var analysis = null;
    try {
      var anRaw = f['plot-analysis'] ? f['plot-analysis'].value : '';
      analysis = anRaw ? JSON.parse(anRaw) : null;
    } catch (e) { analysis = null; }

    var data = {
      name: name,
      type: f['plot-type'].value || 'farmland',
      location: f['plot-location'].value.trim() || null,
      lat: lat, lon: lon,
      polygon: polygon,
      suitability: suitability,
      analysis: analysis,
      shape: f['plot-shape'].value || 'rectangle',
      angle: parseFloat(f['plot-slope'].value) || 0,
      slope: parseFloat(f['plot-slope'].value) || 0,
      terrace: f['plot-terrace'].checked,
      area: f['plot-area'].value ? parseFloat(f['plot-area'].value) : null,
      remark: f['plot-remark'].value.trim() || null
    };
    var id = f['plot-id'].value;
    if (id) { window.MyPlotsStore.update(id, data); } else { window.MyPlotsStore.add(data); }
    hideForm();
    renderList();
    if (window.showToast) window.showToast('地块已保存', 'info');
  }

  function showDetail(plot) {
    var detail = document.getElementById('my-plots-detail');
    if (!detail) return;
    document.getElementById('my-plots-list').style.display = 'none';
    document.getElementById('my-plots-form').classList.remove('show');
    var addBtn = document.getElementById('my-plots-add-btn');
    if (addBtn) addBtn.style.display = 'none';
    detail.classList.add('show');

    detail.innerHTML = '';
    var back = document.createElement('button');
    back.type = 'button'; back.className = 'my-plots-back'; back.textContent = '← 返回列表';
    back.addEventListener('click', function () {
      detail.classList.remove('show');
      document.getElementById('my-plots-list').style.display = '';
      if (addBtn) addBtn.style.display = '';
    });
    detail.appendChild(back);

    var h3 = document.createElement('h3');
    h3.textContent = plot.name || '未命名地块';
    detail.appendChild(h3);
    var sub = document.createElement('div');
    sub.className = 'my-plots-detail-sub';
    var subParts = [PLOT_TYPES[plot.type] || plot.type || '未分类'];
    if (plot.location) subParts.push(plot.location);
    if (plot.area) subParts.push(fmtMu(plot.area) + ' 亩');
    if (plot.terrace) subParts.push('梯田');
    sub.textContent = subParts.join(' · ');
    detail.appendChild(sub);

    if (plot.lat && plot.lon && window.LocationPicker && window.LocationPicker.initDisplay) {
      var mapDiv = document.createElement('div');
      mapDiv.id = 'plot-detail-map';
      var hasPolygon = plot.polygon && plot.polygon.length >= 3;
      mapDiv.style.cssText = 'height:' + (hasPolygon ? 240 : 180) + 'px;border-radius:12px;overflow:hidden;margin-bottom:8px;border:1px solid var(--line);';
      detail.appendChild(mapDiv);
      if (hasPolygon && window.Plot3D) {
        var view3d = document.createElement('button');
        view3d.type = 'button';
        view3d.className = 'my-plots-3d-view';
        view3d.textContent = '🛰 3D 查看地形起伏';
        view3d.addEventListener('click', function () {
          window.Plot3D.open({
            center: { lat: plot.lat, lon: plot.lon },
            polygon: plot.polygon,
            onConfirm: function (res) {
              var hidden = document.getElementById('plot-polygon');
              if (hidden && res && res.polygon) hidden.value = JSON.stringify(res.polygon);
            }
          });
        });
        var viewWrap = document.createElement('div');
        viewWrap.className = 'my-plots-3d-row';
        viewWrap.appendChild(view3d);
        detail.appendChild(viewWrap);
      }
      setTimeout(function () {
        window.LocationPicker.initDisplay('plot-detail-map', plot.lat, plot.lon, plot.polygon);
      }, 50);
    }

    if (plot.polygon && plot.polygon.length >= 3) {
      var rangeSection = document.createElement('div');
      rangeSection.className = 'my-plots-env-section';
      var rangeTitle = document.createElement('div');
      rangeTitle.className = 'my-plots-env-section-title';
      rangeTitle.textContent = '地块范围';
      rangeSection.appendChild(rangeTitle);
      var rangeMeta = document.createElement('div');
      rangeMeta.className = 'my-plots-card-meta';
      var rangeParts = [];
      rangeParts.push('面积：' + (plot.area ? fmtMu(plot.area) + ' 亩' : '未记录'));
      rangeParts.push('边界点：' + plot.polygon.length + ' 个');
      if (plot.suitability && plot.suitability.status) {
        var statusText = {
          suitable: '土地类型适宜种植',
          caution: '城市绿地，需确认使用权限',
          unsuitable: '城市建成区，不建议种植',
          unknown: '土地类型未知'
        };
        if (statusText[plot.suitability.status]) rangeParts.push(statusText[plot.suitability.status]);
      }
      rangeMeta.textContent = rangeParts.join(' · ');
      rangeSection.appendChild(rangeMeta);
      if (plot.suitability && plot.suitability.reason) {
        var reason = document.createElement('div');
        reason.className = 'my-plots-range-reason';
        reason.textContent = plot.suitability.reason;
        rangeSection.appendChild(reason);
      }
      detail.appendChild(rangeSection);
    }

    var shapeSection = document.createElement('div');
    shapeSection.className = 'my-plots-env-section';
    var shapeTitle = document.createElement('div');
    shapeTitle.className = 'my-plots-env-section-title';
    var a = plot.analysis;
    shapeTitle.textContent = a ? '地块空间分析' : '地块建模';
    shapeSection.appendChild(shapeTitle);

    if (a) {
      var aBox = document.createElement('div');
      aBox.className = 'my-plots-analysis';
      renderAnalysisPreview(aBox, a);
      shapeSection.appendChild(aBox);
      var reBtn = document.createElement('button');
      reBtn.type = 'button';
      reBtn.className = 'my-plots-crop-tag';
      reBtn.style.marginTop = '8px';
      reBtn.textContent = '🔄 重新分析（刷新地形与墒情）';
      reBtn.addEventListener('click', function () { reanalyzePlot(plot, shapeSection); });
      shapeSection.appendChild(reBtn);
    } else {
      var shapeMeta = document.createElement('div');
      shapeMeta.className = 'my-plots-card-meta';
      var shapeParts = [];
      shapeParts.push('形状：' + (SHAPE_TYPES[plot.shape] || plot.shape || '未指定'));
      var shownSlope2 = plot.slope || (plot.angle && Math.abs(plot.angle) <= 90 ? plot.angle : 0);
      if (shownSlope2) shapeParts.push('坡度：' + shownSlope2 + '°');
      if (plot.terrace) shapeParts.push('梯田');
      shapeMeta.textContent = shapeParts.join(' · ');
      shapeSection.appendChild(shapeMeta);
      if (plot.polygon && plot.polygon.length >= 3) {
        var anBtn = document.createElement('button');
        anBtn.type = 'button';
        anBtn.className = 'my-plots-crop-tag';
        anBtn.style.marginTop = '8px';
        anBtn.textContent = '🛰 分析这块地的地形与土壤';
        anBtn.addEventListener('click', function () { reanalyzePlot(plot, shapeSection); });
        shapeSection.appendChild(anBtn);
      }
    }
    detail.appendChild(shapeSection);

    renderPlotCrops(plot, detail);

    var envSection = document.createElement('div');
    envSection.className = 'my-plots-env-section';
    var envTitle = document.createElement('div');
    envTitle.className = 'my-plots-env-section-title';
    envTitle.textContent = '实时环境监控';
    envSection.appendChild(envTitle);
    var loading = document.createElement('div');
    loading.className = 'my-plots-env-loading';
    loading.textContent = '正在获取环境数据…';
    envSection.appendChild(loading);
    detail.appendChild(envSection);

    fetchEnvironment(plot, envSection, loading);

    if (plot.type === 'pond' || plot.type === 'fishpond' || plot.type === 'aquaculture') {
      renderPondPanel(plot, detail);
    }

    renderSensors(plot, detail);
  }

  function renderSensors(plot, detail) {
    var box = document.createElement('div');
    box.className = 'my-plots-env-section';
    var title = document.createElement('div');
    title.className = 'my-plots-env-section-title';
    title.textContent = '监测设备（可选）';
    box.appendChild(title);

    var hint = document.createElement('div');
    hint.className = 'my-plots-card-meta';
    hint.textContent = W_STORE_READY()
      ? '接入后，实测值会覆盖模型估算，并在结论里标注「实测」。'
      : '当前浏览器不支持本地存储，设备信息无法保存。';
    box.appendChild(hint);

    var listBox = document.createElement('div');
    listBox.className = 'sensor-list';
    box.appendChild(listBox);

    function renderDevices() {
      listBox.innerHTML = '';
      var devices = window.SensorsStore ? window.SensorsStore.list(plot.plotId) : [];
      if (!devices.length) {
        var empty = document.createElement('div');
        empty.className = 'sensor-empty';
        empty.textContent = '还没有接设备。不接也能用，只是数据来自模型推算。';
        listBox.appendChild(empty);
      }
      devices.forEach(function (d) {
        var meta = window.SensorsStore.KINDS[d.kind] || { label: d.kind, unit: '' };
        var row = document.createElement('div');
        row.className = 'sensor-row';

        var head = document.createElement('div');
        head.className = 'sensor-row-head';
        var nm = document.createElement('strong');
        nm.textContent = d.name || meta.label;
        var tag = document.createElement('span');
        tag.className = 'sensor-tag';
        tag.textContent = window.SensorsStore.SOURCES[d.source] || d.source;
        head.appendChild(nm);
        head.appendChild(tag);
        row.appendChild(head);

        var last = d.readings && d.readings.length ? d.readings[d.readings.length - 1] : null;
        var val = document.createElement('div');
        val.className = 'sensor-value';
        if (d.kind === 'camera') {
          val.textContent = d.url ? '监控地址已记录' : '未填监控地址';
        } else if (last) {
          var stale = window.SensorsStore.isStale(last);
          val.textContent = '最新：' + last.value + ' ' + meta.unit + ' · ' + last.at.slice(0, 16).replace('T', ' ')
            + (stale ? '（可能已过期）' : '（实测）');
          val.className = 'sensor-value' + (stale ? ' is-stale' : ' is-fresh');
        } else {
          val.textContent = '还没有读数';
        }
        row.appendChild(val);

        if (d.kind === 'camera' && d.url) {
          var img = document.createElement('img');
          img.className = 'sensor-camera';
          img.alt = '监控画面';
          img.loading = 'lazy';
          img.src = d.url;
          img.onerror = function () {
            img.replaceWith(Object.assign(document.createElement('div'), {
              className: 'sensor-note',
              textContent: '画面加载失败（可能是内网地址或需要鉴权）'
            }));
          };
          row.appendChild(img);
        }

        if (d.kind !== 'camera') {
          var inputRow = document.createElement('div');
          inputRow.className = 'sensor-input-row';
          var inp = document.createElement('input');
          inp.type = 'number';
          inp.step = 'any';
          inp.placeholder = '输入本次读数';
          inp.min = meta.min;
          inp.max = meta.max;
          var ok = document.createElement('button');
          ok.type = 'button';
          ok.className = 'my-plots-crop-tag';
          ok.textContent = '记一笔';
          ok.addEventListener('click', function () {
            if (!inp.value) return;
            window.SensorsStore.addReading(d.sensorId, inp.value);
            renderDevices();
          });
          inputRow.appendChild(inp);
          inputRow.appendChild(ok);
          row.appendChild(inputRow);
        }

        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'sensor-del';
        del.textContent = '移除';
        del.addEventListener('click', function () {
          if (confirm('移除这台设备？已记录的读数也会一并删除。')) {
            window.SensorsStore.remove(d.sensorId);
            renderDevices();
          }
        });
        row.appendChild(del);

        listBox.appendChild(row);
      });
    }

    renderDevices();

    var addRow = document.createElement('div');
    addRow.className = 'sensor-add';
    var kindSel = document.createElement('select');
    Object.keys(window.SensorsStore ? window.SensorsStore.KINDS : {}).forEach(function (k) {
      var o = document.createElement('option');
      o.value = k;
      o.textContent = window.SensorsStore.KINDS[k].label;
      kindSel.appendChild(o);
    });
    var srcSel = document.createElement('select');
    Object.keys(window.SensorsStore ? window.SensorsStore.SOURCES : {}).forEach(function (k) {
      var o = document.createElement('option');
      o.value = k;
      o.textContent = window.SensorsStore.SOURCES[k];
      srcSel.appendChild(o);
    });
    var urlInput = document.createElement('input');
    urlInput.type = 'text';
    urlInput.placeholder = '接口/快照地址（可选）';
    var addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'my-plots-3d-view';
    addBtn.textContent = '添加设备';
    addBtn.addEventListener('click', function () {
      if (!window.SensorsStore) return;
      window.SensorsStore.add(plot.plotId, {
        kind: kindSel.value,
        source: srcSel.value,
        url: urlInput.value.trim()
      });
      urlInput.value = '';
      renderDevices();
      showSensorHint(box);
    });
    addRow.appendChild(kindSel);
    addRow.appendChild(srcSel);
    addRow.appendChild(urlInput);
    addRow.appendChild(addBtn);
    box.appendChild(addRow);

    detail.appendChild(box);
  }

  function showSensorHint(box) {
    var tip = box.querySelector('.sensor-saved');
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'sensor-saved';
      box.appendChild(tip);
    }
    tip.textContent = '设备已添加。填入一次读数后，分析就会优先使用实测值。';
  }

  function W_STORE_READY() {
    try {
      localStorage.setItem('agritime.__t', '1');
      localStorage.removeItem('agritime.__t');
      return true;
    } catch (e) {
      return false;
    }
  }

  var POND_SPECIES = ['草鱼', '鲢鱼', '鳙鱼', '鲤鱼', '鲫鱼', '青鱼', '罗非鱼', '南美白对虾', '河蟹'];
  var SPECIES_CACHE = null;

  function loadSpecies(cb) {
    if (SPECIES_CACHE) { cb(SPECIES_CACHE); return; }
    fetch('/api/industry/species').then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) {
      var list = (d && d.data && d.data.species) || [];
      var names = list.map(function (x) { return x.name; }).filter(Boolean);
      SPECIES_CACHE = names.length ? names : POND_SPECIES.slice();
      cb(SPECIES_CACHE);
    }).catch(function () {
      SPECIES_CACHE = POND_SPECIES.slice();
      cb(SPECIES_CACHE);
    });
  }

  function renderPondPanel(plot, detail) {
    var box = document.createElement('div');
    box.className = 'my-plots-env-section';
    var title = document.createElement('div');
    title.className = 'my-plots-env-section-title';
    title.textContent = '鱼塘水质与投喂';
    box.appendChild(title);

    var grid = document.createElement('div');
    grid.className = 'pond-form';
    function field(labelText, id, defVal, unit) {
      var wrap = document.createElement('label');
      wrap.className = 'pond-field';
      var t = document.createElement('span');
      t.textContent = labelText + (unit ? '（' + unit + '）' : '');
      var i = document.createElement('input');
      i.id = id;
      i.type = 'number';
      i.step = 'any';
      i.value = defVal == null ? '' : defVal;
      wrap.appendChild(t);
      wrap.appendChild(i);
      grid.appendChild(wrap);
      return i;
    }
    var selWrap = document.createElement('label');
    selWrap.className = 'pond-field';
    var selT = document.createElement('span');
    selT.textContent = '养殖品种';
    var sel = document.createElement('select');
    sel.id = 'pond-species';
    POND_SPECIES.forEach(function (n) {
      var o = document.createElement('option');
      o.value = n;
      o.textContent = n;
      sel.appendChild(o);
    });
    loadSpecies(function (names) {
      var keep = sel.value;
      sel.innerHTML = '';
      names.forEach(function (n) {
        var o = document.createElement('option');
        o.value = n;
        o.textContent = n;
        sel.appendChild(o);
      });
      if (keep) sel.value = keep;
    });
    selWrap.appendChild(selT);
    selWrap.appendChild(sel);
    grid.appendChild(selWrap);

    var areaMu = plot.area || (plot.analysis && plot.analysis.geometry && plot.analysis.geometry.areaMu) || 5;
    field('水面面积', 'pond-area', areaMu, '亩');
    field('放养密度', 'pond-density', 1000, '尾/亩');
    field('当前规格', 'pond-weight', 250, 'g/尾');
    var mp = window.SensorsStore ? window.SensorsStore.measuredParams(plot.plotId) : {};
    var phInput = field('实测 pH', 'pond-ph', mp.ph != null ? mp.ph : '', '选填');
    var nhInput = field('实测氨氮', 'pond-ammonia', mp.ammonia != null ? mp.ammonia : '', 'mg/L，选填');
    var doInput = field('实测溶氧', 'pond-do', mp.dissolvedOxygen != null ? mp.dissolvedOxygen : '', 'mg/L，选填');
    if (mp.ph != null || mp.ammonia != null || mp.dissolvedOxygen != null) {
      var srcNote = document.createElement('div');
      srcNote.className = 'pond-note';
      srcNote.textContent = '已带入传感器最新读数；如需覆盖请直接改上面的数值。';
      box.appendChild(srcNote);
    }
    box.appendChild(grid);

    var btnRow = document.createElement('div');
    btnRow.className = 'pond-actions';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'my-plots-3d-view';
    btn.textContent = '计算水质与投喂量';
    btnRow.appendChild(btn);
    box.appendChild(btnRow);

    var out = document.createElement('div');
    out.className = 'pond-result';
    out.textContent = '填入存塘情况后计算；实测值优先于模型估算。';
    box.appendChild(out);

    btn.addEventListener('click', function () {
      out.textContent = '正在获取水温与天气…';
      var qs = 'lat=' + encodeURIComponent(plot.lat || (window.AgriDefaults||{}).lat || 35.07) + '&lon=' + encodeURIComponent(plot.lon || (window.AgriDefaults||{}).lon || 116.31)
        + '&species=' + encodeURIComponent(sel.value)
        + '&areaMu=' + encodeURIComponent(num('pond-area', 5))
        + '&densityPerMu=' + encodeURIComponent(num('pond-density', 1000))
        + '&avgWeightG=' + encodeURIComponent(num('pond-weight', 250));
      var ph = val('pond-ph'), nh = val('pond-ammonia'), dd = val('pond-do');
      if (ph !== '') qs += '&ph=' + encodeURIComponent(ph);
      if (nh !== '') qs += '&ammonia=' + encodeURIComponent(nh);
      if (dd !== '') qs += '&dissolvedOxygen=' + encodeURIComponent(dd);
      var wtm = window.SensorsStore ? window.SensorsStore.latest(plot.plotId, 'water_temp') : null;
      if (wtm && !window.SensorsStore.isStale(wtm, 6)) qs += '&waterTemp=' + encodeURIComponent(wtm.value);
      fetch('/api/pond-status?' + qs).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (d) {
        if (!d || d.error) throw new Error((d && d.error) || '返回为空');
        renderPondResult(out, d);
      }).catch(function (e) {
        out.className = 'pond-result pond-result--error';
        out.textContent = '计算失败：' + e.message;
      });
    });

    var calendarBox = document.createElement('div');
    calendarBox.className = 'pond-calendar';
    var cTitle = document.createElement('div');
    cTitle.className = 'pond-calendar-head';
    cTitle.textContent = '养殖日历';
    calendarBox.appendChild(cTitle);

    var cRow = document.createElement('div');
    cRow.className = 'pond-actions';
    var dateInput = document.createElement('input');
    dateInput.type = 'date';
    dateInput.id = 'pond-stock-date';
    dateInput.className = 'pond-date';
    var nowD = new Date();
    dateInput.value = nowD.getFullYear() + '-' + String(nowD.getMonth() + 1).padStart(2, '0')
      + '-' + String(nowD.getDate()).padStart(2, '0');
    var cBtn = document.createElement('button');
    cBtn.type = 'button';
    cBtn.className = 'my-plots-3d-view';
    cBtn.textContent = '按放养日生成';
    cRow.appendChild(dateInput);
    cRow.appendChild(cBtn);
    calendarBox.appendChild(cRow);

    var cOut = document.createElement('div');
    cOut.className = 'pond-calendar-list';
    cOut.textContent = '选放养日期后生成：放苗 / 开食 / 投喂 / 换水 / 起捕。';
    calendarBox.appendChild(cOut);

    cBtn.addEventListener('click', function () {
      cOut.textContent = '正在生成…';
      var sd = dateInput.value;
      if (!sd) { cOut.textContent = '请先选放养日期'; return; }
      var url = '/api/industry/timeline?species=' + encodeURIComponent(sel.value)
        + '&stockDate=' + encodeURIComponent(sd)
        + '&lat=' + encodeURIComponent(plot.lat || (window.AgriDefaults||{}).lat || 35.07)
        + '&lon=' + encodeURIComponent(plot.lon || (window.AgriDefaults||{}).lon || 116.31);
      fetch(url).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (d) {
        var stages = (d && d.data && d.data.nodes) || [];
        if (!stages.length) { cOut.textContent = '该品种暂无养殖规程'; return; }
        cOut.innerHTML = '';
        stages.forEach(function (st) {
          var row = document.createElement('div');
          row.className = 'pond-stage';
          var day = document.createElement('span');
          day.className = 'pond-stage-day';
          day.textContent = '第 ' + st.dayOffset + ' 天';
          var name = document.createElement('strong');
          name.textContent = st.title || '';
          var date = document.createElement('span');
          date.className = 'pond-stage-date';
          date.textContent = st.date || '';
          row.appendChild(day);
          row.appendChild(name);
          row.appendChild(date);
          if (st.detail) {
            var p = document.createElement('p');
            p.textContent = st.detail;
            row.appendChild(p);
          }
          if (st.costHint) {
            var hint = document.createElement('p');
            hint.className = 'pond-cost-hint';
            hint.textContent = st.costHint;
            row.appendChild(hint);
          }
          cOut.appendChild(row);
        });
      }).catch(function (e) {
        cOut.textContent = '生成失败：' + e.message;
      });
    });

    box.appendChild(calendarBox);

    var costBox = document.createElement('div');
    costBox.className = 'pond-cost';

    var costHead = document.createElement('div');
    costHead.className = 'pond-cost-head';
    var costTitle = document.createElement('div');
    costTitle.className = 'pond-cost-title';
    costTitle.textContent = '成本与盈亏';
    var costTag = document.createElement('span');
    costTag.className = 'pond-cost-tag';
    costHead.appendChild(costTitle);
    costHead.appendChild(costTag);
    costBox.appendChild(costHead);

    var costForm = document.createElement('div');
    costForm.className = 'pond-cost-form';
    function costField(label, id, placeholder) {
      var wrap = document.createElement('label');
      wrap.className = 'pond-cost-field';
      wrap.textContent = label;
      var input = document.createElement('input');
      input.type = 'number';
      input.id = id;
      input.min = '0';
      input.placeholder = placeholder || '';
      wrap.appendChild(input);
      costForm.appendChild(wrap);
      return input;
    }
    var priceIn = costField('售价（元/kg）', 'pond-cost-price', '默认用参考价');
    var harvestIn = costField('实际出塘（kg）', 'pond-cost-harvest', '选填');
    var feedIn = costField('实际投喂（kg）', 'pond-cost-feed', '选填');
    var recalcBtn = document.createElement('button');
    recalcBtn.type = 'button';
    recalcBtn.className = 'my-plots-3d-view';
    recalcBtn.textContent = '核算';
    costForm.appendChild(recalcBtn);
    costBox.appendChild(costForm);

    var costOut = document.createElement('div');
    costOut.className = 'pond-cost-result';
    costBox.appendChild(costOut);
    box.appendChild(costBox);

    function runCost() {
      var q = 'species=' + encodeURIComponent(sel.value)
        + '&areaMu=' + encodeURIComponent(areaMu)
        + '&marketPricePerKg=' + encodeURIComponent(priceIn.value || '')
        + '&actualHarvestKg=' + encodeURIComponent(harvestIn.value || '')
        + '&actualFeedKg=' + encodeURIComponent(feedIn.value || '');
      costOut.innerHTML = '<div class="pond-cost-loading">正在核算…</div>';
      fetch('/api/industry/cost?' + q).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (body) {
        if (!body || body.code !== '0' || !body.data) throw new Error((body && body.message) || '返回为空');
        renderPondCost(costOut, costTag, body.data);
      }).catch(function (e) {
        costOut.innerHTML = '';
        var err = document.createElement('div');
        err.className = 'pond-cost-loading';
        err.textContent = '核算失败：' + e.message;
        costOut.appendChild(err);
      });
    }
    recalcBtn.addEventListener('click', runCost);
    runCost();

    var devBox = document.createElement('div');
    devBox.className = 'pond-devices';
    var devHead = document.createElement('div');
    devHead.className = 'pond-devices-head';
    var devTitle = document.createElement('div');
    devTitle.className = 'pond-devices-title';
    devTitle.textContent = '设备与实时读数';
    var devTag = document.createElement('span');
    devTag.className = 'pond-devices-tag';
    devTag.textContent = '未接入';
    devHead.appendChild(devTitle);
    devHead.appendChild(devTag);
    devBox.appendChild(devHead);

    var devList = document.createElement('div');
    devList.className = 'pond-devices-list';
    devList.textContent = '还没有接入设备。';
    devBox.appendChild(devList);

    var devForm = document.createElement('div');
    devForm.className = 'pond-devices-form';
    function devField(label, id, placeholder) {
      var wrap = document.createElement('label');
      wrap.className = 'pond-cost-field';
      wrap.textContent = label;
      var input = document.createElement('input');
      input.type = 'text';
      input.id = id;
      input.placeholder = placeholder || '';
      wrap.appendChild(input);
      devForm.appendChild(wrap);
      return input;
    }
    var nameIn = devField('设备名', 'pond-dev-name', '如：1 号塘溶氧仪');
    var urlIn = devField('数据地址', 'pond-dev-url', 'https://…/reading.json');
    var doIn = devField('溶氧下限', 'pond-dev-do', '4.0');
    var intervalIn = devField('拉取间隔（分）', 'pond-dev-interval', '15');
    var saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'my-plots-3d-view';
    saveBtn.textContent = '保存设备';
    var pullBtn = document.createElement('button');
    pullBtn.type = 'button';
    pullBtn.className = 'my-plots-3d-view';
    pullBtn.textContent = '立即拉取';
    devForm.appendChild(saveBtn);
    devForm.appendChild(pullBtn);
    devBox.appendChild(devForm);

    var devOut = document.createElement('div');
    devOut.className = 'pond-devices-out';
    devBox.appendChild(devOut);
    box.appendChild(devBox);

    function devHeaders() { return { 'Content-Type': 'application/json' }; }

    function renderDevices(list) {
      devList.innerHTML = '';
      if (!list.length) {
        devList.textContent = '还没有接入设备。';
        devTag.textContent = '未接入';
        devTag.className = 'pond-devices-tag';
        return;
      }
      devTag.textContent = list.length + ' 台设备';
      devTag.className = 'pond-devices-tag is-on';
      list.forEach(function (d) {
        var row = document.createElement('div');
        row.className = 'pond-device-row';
        var name = document.createElement('strong');
        name.textContent = d.name || '未命名设备';
        var status = document.createElement('span');
        var map = { online: '在线', offline: '离线', unknown: '待拉取', unconfigured: '未配置地址' };
        status.className = 'pond-device-status is-' + (d.status || 'unknown');
        status.textContent = map[d.status] || d.status || '待拉取';
        var when = document.createElement('span');
        when.className = 'pond-device-when';
        var whenBits = [];
        if (d.intervalMin) whenBits.push('每 ' + Math.round(d.intervalMin) + ' 分钟自动拉取');
        if (d.lastPollAt) whenBits.push('最近拉取 ' + d.lastPollAt.replace('T', ' ').slice(0, 16));
        if (d.lastOnline) whenBits.push('最近在线 ' + d.lastOnline.replace('T', ' ').slice(0, 16));
        when.textContent = whenBits.join(' · ');
        row.appendChild(name);
        row.appendChild(status);
        row.appendChild(when);
        devList.appendChild(row);
      });
    }

    function loadDevices() {
      fetch('/api/sensor/devices?plotId=' + encodeURIComponent(plot.plotId))
        .then(function (r) {
          if (r.status === 401) throw new Error('AUTH');
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        })
        .then(function (body) {
          var list = (body && body.data && body.data.devices) || [];
          renderDevices(list);
        })
        .catch(function (e) {
          if (e.message === 'AUTH') {
            devTag.textContent = '需登录';
            devList.textContent = '登录后可接入设备，由服务端定时拉取并告警；未登录时上面的手动读数仍可用。';
            return;
          }
          devList.textContent = '设备读取失败：' + e.message;
        });
    }

    saveBtn.addEventListener('click', function () {
      var name = (nameIn.value || '').trim();
      var url = (urlIn.value || '').trim();
      if (!name || !url) { devOut.textContent = '设备名和数据地址都要填'; return; }
      var payload = { plotId: plot.plotId, name: name, url: url, thresholds: {} };
      var doMin = parseFloat(doIn.value);
      if (isFinite(doMin)) payload.thresholds.dissolvedOxygen = { min: doMin };
      var interval = parseInt(intervalIn.value, 10);
      if (isFinite(interval) && interval >= 1) payload.interval = interval;
      devOut.textContent = '正在保存…';
      fetch('/api/sensor/devices', {
        method: 'POST', headers: devHeaders(), body: JSON.stringify(payload)
      }).then(function (r) {
        if (r.status === 401) throw new Error('AUTH');
        return r.json().then(function (b) { if (!r.ok || (b && b.code && b.code !== 0)) throw new Error((b && b.message) || '保存失败'); return b; });
      }).then(function () {
        devOut.textContent = '已保存。点「立即拉取」试一次。';
        loadDevices();
      }).catch(function (e) {
        devOut.textContent = e.message === 'AUTH' ? '请先登录再接入设备' : ('保存失败：' + e.message);
      });
    });

    pullBtn.addEventListener('click', function () {
      devOut.textContent = '正在拉取…';
      fetch('/api/sensor/poll', {
        method: 'POST', headers: devHeaders(), body: JSON.stringify({ plotId: plot.plotId })
      }).then(function (r) {
        if (r.status === 401) throw new Error('AUTH');
        return r.json().then(function (b) { if (!r.ok || (b && b.code && b.code !== 0)) throw new Error((b && b.message) || '拉取失败'); return b; });
      }).then(function (b) {
        var d = b.data || {};
        var results = d.results || [];
        devOut.innerHTML = '';
        if (!results.length) {
          devOut.textContent = '没有拉取到数据：设备离线或地址不可用（已拦截内网地址）。';
        } else {
          results.forEach(function (r) {
            var line = document.createElement('div');
            line.className = 'pond-device-reading';
            var kv = Object.keys(r.values || {}).map(function (k) { return k + ' ' + r.values[k]; }).join(' · ');
            line.textContent = (r.deviceId || '') + '：' + kv;
            devOut.appendChild(line);
          });
        }
        var tip = document.createElement('p');
        tip.className = 'pond-cost-note';
        tip.textContent = '本次成功 ' + (d.polled || 0) + ' 台，产生告警 ' + (d.alerts || 0) + ' 条（告警已进提醒中心）';
        devOut.appendChild(tip);
        loadDevices();
      }).catch(function (e) {
        devOut.textContent = e.message === 'AUTH' ? '请先登录再拉取设备' : ('拉取失败：' + e.message);
      });
    });

    loadDevices();

    detail.appendChild(box);
  }

  function renderPondCost(out, tag, d) {
    out.innerHTML = '';
    tag.textContent = d.estimated ? '估算值' : '按实际数据';
    tag.className = 'pond-cost-tag' + (d.estimated ? '' : ' is-actual');

    var rows = [
      ['苗种', d.cost.seed], ['饲料', d.cost.feed], ['电费', d.cost.electricity],
      ['药费', d.cost.medicine], ['人工', d.cost.labor], ['塘租', d.cost.rent]
    ];
    var table = document.createElement('div');
    table.className = 'pond-cost-rows';
    rows.forEach(function (r) {
      var row = document.createElement('div');
      row.className = 'pond-cost-row';
      row.innerHTML = '<span>' + r[0] + '</span><b>' + yuan(r[1]) + ' 元</b>';
      table.appendChild(row);
    });
    var total = document.createElement('div');
    total.className = 'pond-cost-row is-total';
    total.innerHTML = '<span>合计成本</span><b>' + yuan(d.cost.total) + ' 元</b>';
    table.appendChild(total);
    out.appendChild(table);

    var profit = Number(d.output.profit);
    var sum = document.createElement('div');
    sum.className = 'pond-cost-sum';
    sum.innerHTML =
      '<div><span>预计产量</span><b>' + kw(d.output.harvestKg) + ' kg</b></div>' +
      '<div><span>预计收入</span><b>' + yuan(d.output.revenue) + ' 元</b></div>' +
      '<div><span>保本价</span><b>' + d.output.breakEvenPricePerKg + ' 元/kg</b></div>' +
      '<div class="' + (profit >= 0 ? 'is-profit' : 'is-loss') + '"><span>'
      + (profit >= 0 ? '预计盈利' : '预计亏损') + '</span><b>' + yuan(Math.abs(profit)) + ' 元</b></div>';
    out.appendChild(sum);

    if (d.assumptions && d.assumptions.length) {
      var ul = document.createElement('ul');
      ul.className = 'pond-cost-notes';
      d.assumptions.forEach(function (a) {
        var li = document.createElement('li');
        li.textContent = a;
        ul.appendChild(li);
      });
      out.appendChild(ul);
    }
    if (d.note) {
      var p = document.createElement('p');
      p.className = 'pond-cost-note';
      p.textContent = d.note;
      out.appendChild(p);
    }
  }

  function yuan(v) {
    var n = Number(v);
    return isFinite(n) ? n.toLocaleString('zh-CN', { maximumFractionDigits: 0 }) : '—';
  }

  function kw(v) {
    var n = Number(v);
    return isFinite(n) ? n.toLocaleString('zh-CN', { maximumFractionDigits: 1 }) : '—';
  }

  function withMeasured(payload, plotId) {
    if (!window.SensorsStore) return payload;
    var pidEl = document.getElementById('plot-id') || document.querySelector('[name="plot-id"]');
    var pid = plotId || (pidEl && pidEl.value) || null;
    if (!pid) return payload;
    var m = window.SensorsStore.measuredParams(pid);
    Object.keys(m).forEach(function (k) {
      if (m[k] != null) payload[k] = m[k];
    });
    return payload;
  }

  function val(id) {
    var el = document.getElementById(id);
    return el ? String(el.value).trim() : '';
  }

  function num(id, def) {
    var v = parseFloat(val(id));
    return isFinite(v) ? v : def;
  }

  function renderPondResult(out, d) {
    out.className = 'pond-result';
    out.innerHTML = '';
    var w = d.water || {}, f = d.feeding || {};

    var head = document.createElement('div');
    head.className = 'pond-head';
    var feed = document.createElement('strong');
    feed.className = 'pond-feed';
    feed.textContent = (f.kgPerDay != null ? f.kgPerDay : '—') + ' kg';
    var feedLabel = document.createElement('span');
    feedLabel.textContent = '今日投喂（存塘约 ' + (d.biomassKg != null ? d.biomassKg : '—') + ' kg，日投喂率 '
      + (f.ratePercent != null ? f.ratePercent : '—') + '%，分 ' + (f.timesPerDay || 2) + ' 次）';
    head.appendChild(feed);
    head.appendChild(feedLabel);
    out.appendChild(head);

    var grid = document.createElement('div');
    grid.className = 'pond-grid';
    function metric(label, value, unit, src) {
      var c = document.createElement('div');
      c.className = 'pond-metric';
      var l = document.createElement('span');
      l.className = 'pond-metric-label';
      l.textContent = label;
      var v = document.createElement('b');
      v.textContent = value == null ? '—' : value + (unit || '');
      c.appendChild(l);
      c.appendChild(v);
      if (src) {
        var s = document.createElement('i');
        s.textContent = src;
        c.appendChild(s);
      }
      grid.appendChild(c);
    }
    metric('水温', w.tempC, '℃', w.tempSource);
    metric('溶氧日均', w.dissolvedOxygen, ' mg/L', w.dissolvedOxygenSource);
    metric('凌晨最低溶氧', w.dissolvedOxygenDawn, ' mg/L', '泛塘高发时段');
    metric('pH', w.ph, '', w.ph != null ? '实测' : '未填');
    metric('氨氮', w.ammonia, ' mg/L', w.ammonia != null ? '实测' : '未填');
    out.appendChild(grid);

    if (w.saturationReason) {
      var sr = document.createElement('div');
      sr.className = 'pond-note';
      sr.textContent = '溶氧推算依据：' + w.saturationReason;
      out.appendChild(sr);
    }
    if (f.basis) {
      var fb = document.createElement('div');
      fb.className = 'pond-note';
      fb.textContent = '投喂依据：' + f.basis;
      out.appendChild(fb);
    }

    (d.risks || []).forEach(function (r) {
      var row = document.createElement('div');
      row.className = 'pond-risk pond-risk--' + (r.severity || 'low');
      row.textContent = (r.severity === 'high' ? '⚠ ' : '') + r.label + '：' + r.detail;
      out.appendChild(row);
    });
    if (d.actions && d.actions.length) {
      var ul = document.createElement('ul');
      ul.className = 'pond-action-list';
      d.actions.forEach(function (a) {
        var li = document.createElement('li');
        li.textContent = a;
        ul.appendChild(li);
      });
      out.appendChild(ul);
    }
    if (d.dataSources && d.dataSources.notice) {
      var n = document.createElement('div');
      n.className = 'pond-note pond-note--muted';
      n.textContent = d.dataSources.notice;
      out.appendChild(n);
    }
  }

  function fetchEnvironment(plot, container, loading) {
    var url = '/api/plots/environment?lat=' + plot.lat + '&lon=' + plot.lon +
      '&type=' + (plot.type || 'farmland') +
      '&angle=' + (Math.abs(plot.angle || 0) <= 90 ? (plot.angle || 0) : 0) +
      '&slope=' + (plot.slope || 0) +
      '&terrace=' + (plot.terrace ? 1 : 0);
    fetch(url, { method: 'GET' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (data) {
      loading.remove();
      renderEnvironment(container, plot, data);
      if (data && data.farmingSuitability && window.MyPlotsStore) {
        window.MyPlotsStore.update(plot.plotId || plot.recordId || plot.id, {
          suitability: {
            status: data.farmingSuitability.level,
            score: data.farmingSuitability.score,
            reason: data.farmingSuitability.summary
          }
        });
      }
    }).catch(function (err) {
      loading.textContent = '环境数据获取失败：' + (err.message || '网络异常') + '，请稍后重试';
    });
  }

  function renderSuitability(s) {
    var box = document.createElement('div');
    box.className = 'plot-suit plot-suit--' + levelClass(s.level);

    var head = document.createElement('div');
    head.className = 'plot-suit-head';
    var score = document.createElement('span');
    score.className = 'plot-suit-score';
    score.textContent = s.score;
    var meta = document.createElement('div');
    meta.className = 'plot-suit-meta';
    var level = document.createElement('span');
    level.className = 'plot-suit-level';
    level.textContent = s.level;
    var label = document.createElement('span');
    label.className = 'plot-suit-label';
    label.textContent = '农事适宜度';
    meta.appendChild(level);
    meta.appendChild(label);
    head.appendChild(score);
    head.appendChild(meta);
    box.appendChild(head);

    if (s.summary) {
      var sum = document.createElement('p');
      sum.className = 'plot-suit-summary';
      sum.textContent = s.summary;
      box.appendChild(sum);
    }

    var list = document.createElement('div');
    list.className = 'plot-suit-factors';
    (s.factors || []).forEach(function (f) {
      var row = document.createElement('div');
      row.className = 'plot-suit-factor';

      var k = document.createElement('span');
      k.className = 'k';
      k.textContent = f.label;
      var v = document.createElement('span');
      v.className = 'v';
      v.textContent = f.score;

      var bar = document.createElement('div');
      bar.className = 'plot-suit-bar';
      var fill = document.createElement('i');
      fill.style.width = Math.max(0, Math.min(100, f.score)) + '%';
      bar.appendChild(fill);

      var note = document.createElement('span');
      note.className = 'note';
      note.textContent = f.note + (f.weight ? '（权重 ' + Math.round(f.weight * 100) + '%）' : '');

      row.appendChild(k);
      row.appendChild(v);
      row.appendChild(bar);
      row.appendChild(note);
      list.appendChild(row);
    });
    box.appendChild(list);
    return box;
  }

  function levelClass(level) {
    if (level === '适宜') return 'good';
    if (level === '较适宜') return 'ok';
    if (level === '一般') return 'warn';
    return 'bad';
  }

  function renderHydrology(h) {
    var box = document.createElement('div');
    box.className = 'plot-hyd';

    var title = document.createElement('div');
    title.className = 'my-plots-env-section-title';
    title.textContent = '河川径流量';
    box.appendChild(title);

    var head = document.createElement('div');
    head.className = 'plot-hyd-head';
    var val = document.createElement('span');
    val.className = 'plot-hyd-value';
    val.textContent = Math.round(h.discharge).toLocaleString();
    var unit = document.createElement('span');
    unit.className = 'plot-hyd-unit';
    unit.textContent = 'm³/s';
    var level = document.createElement('span');
    level.className = 'plot-hyd-level';
    level.textContent = h.level;
    var trend = document.createElement('span');
    var tiny = h.trend === '流量过小';
    trend.className = 'plot-hyd-trend ' + (tiny ? 'flat' : h.changePct > 0 ? 'up' : h.changePct < 0 ? 'down' : 'flat');
    trend.textContent = tiny
      ? '流量过小，趋势不具参考性'
      : h.trend + ' ' + (h.changePct > 0 ? '+' : '') + h.changePct + '%';
    head.appendChild(val);
    head.appendChild(unit);
    head.appendChild(level);
    head.appendChild(trend);
    box.appendChild(head);

    var rows = h.forecast || [];
    if (rows.length) {
      var lo = Infinity, hi = -Infinity;
      rows.forEach(function (r) {
        if (r.discharge < lo) lo = r.discharge;
        if (r.discharge > hi) hi = r.discharge;
      });
      var base = Math.max(0, lo * 0.9);
      var span = Math.max(hi - base, 0.1);
      var bars = document.createElement('div');
      bars.className = 'plot-hyd-bars';
      rows.forEach(function (r, i) {
        var col = document.createElement('div');
        col.className = 'plot-hyd-col' + (i === 0 ? ' today' : '');
        var bar = document.createElement('i');
        bar.style.height = Math.round(8 + (r.discharge - base) / span * 88) + '%';
        bar.title = r.date + '：' + Math.round(r.discharge) + ' m³/s';
        var lab = document.createElement('span');
        lab.textContent = r.date ? r.date.slice(5) : '';
        col.appendChild(bar);
        col.appendChild(lab);
        bars.appendChild(col);
      });
      box.appendChild(bars);
      var range = document.createElement('div');
      range.className = 'plot-hyd-range';
      range.textContent = '7 日区间 ' + Math.round(lo).toLocaleString() + ' – ' + Math.round(hi).toLocaleString() + ' m³/s';
      box.appendChild(range);
    }

    var meta = document.createElement('div');
    meta.className = 'plot-hyd-meta';
    meta.textContent = '峰值 ' + Math.round(h.peak).toLocaleString() + ' m³/s'
      + (h.peakDate ? '（' + h.peakDate.slice(5) + '）' : '')
      + '　·　采样点距地块 ' + h.sampleDistanceKm + ' km'
      + '　·　GloFAS 水文模型日值，非水文站断面实测';
    box.appendChild(meta);
    return box;
  }

  function renderEnvironment(container, plot, data) {
    if (data.farmingSuitability) {
      container.appendChild(renderSuitability(data.farmingSuitability));
    }

    var grid = document.createElement('div');
    grid.className = 'my-plots-env-grid';
    function envItem(label, value, unit) {
      var item = document.createElement('div');
      item.className = 'my-plots-env-item';
      var l = document.createElement('div'); l.className = 'my-plots-env-label'; l.textContent = label; item.appendChild(l);
      var v = document.createElement('div'); v.className = 'my-plots-env-value';
      v.textContent = (value != null ? value : '--');  // K16：去掉被 innerHTML 覆盖的死代码，避免 XSS
      if (unit) {
        var u = document.createElement('span');
        u.className = 'my-plots-env-unit';
        u.textContent = unit;
        v.appendChild(u);
      }
      item.appendChild(v);
      return item;
    }
    grid.appendChild(envItem('气温', data.temperature, '°C'));
    grid.appendChild(envItem('湿度', data.humidity, '%'));
    grid.appendChild(envItem('风速', data.windSpeed, 'm/s'));
    container.appendChild(grid);

    if (data.soil && (data.soil.temperature0cm != null || data.soil.moisturePct != null)) {
      var soilEnvTitle = document.createElement('div');
      soilEnvTitle.className = 'my-plots-env-section-title';
      soilEnvTitle.textContent = '土壤墒情（实测）';
      container.appendChild(soilEnvTitle);

      var soilGrid = document.createElement('div');
      soilGrid.className = 'my-plots-env-grid';
      soilGrid.appendChild(envItem('地表温度', data.soil.temperature0cm, '°C'));
      soilGrid.appendChild(envItem('6cm 地温', data.soil.temperature6cm, '°C'));
      soilGrid.appendChild(envItem('表层含水率', data.soil.moisturePct, '%'));
      soilGrid.appendChild(envItem('墒情', data.soil.status, ''));
      container.appendChild(soilGrid);

      var soilSrc = document.createElement('div');
      soilSrc.className = 'my-plots-card-meta';
      soilSrc.textContent = '数据来源：Open-Meteo 土壤模型，逐小时更新';
      container.appendChild(soilSrc);
    }

    if (plot.type === 'fishpond' && data.waterQuality) {
      var wqTitle = document.createElement('div');
      wqTitle.className = 'my-plots-env-section-title'; wqTitle.textContent = '水质数据';
      container.appendChild(wqTitle);
      var wqGrid = document.createElement('div');
      wqGrid.className = 'my-plots-env-grid';
      wqGrid.appendChild(envItem('水质等级', data.waterQuality.grade || '暂无监测', ''));
      wqGrid.appendChild(envItem('pH值', data.waterQuality.ph, ''));
      wqGrid.appendChild(envItem('溶解氧', data.waterQuality.dissolvedOxygen, 'mg/L'));
      wqGrid.appendChild(envItem('浊度', data.waterQuality.turbidity, 'NTU'));
      container.appendChild(wqGrid);
      if (data.waterQuality.estimated) {
        var wqNote = document.createElement('div');
        wqNote.className = 'my-plots-card-meta';
        wqNote.textContent = '水质等级为邻近水体公开等级参考值（非断面实时监测）；'
          + 'pH／溶解氧／浊度为模型估算值，非实测数据';
        container.appendChild(wqNote);
      }
    }

    var soilTitle = document.createElement('div');
    soilTitle.className = 'my-plots-env-section-title'; soilTitle.textContent = '土壤信息';
    container.appendChild(soilTitle);
    var soilMeta = document.createElement('div');
    soilMeta.className = 'my-plots-card-meta';
    soilMeta.textContent = '土壤类型：' + (data.soilType || '未知') +
      (data.soilDescription ? '（' + data.soilDescription + '）' : '') +
      '　·　按经纬度区域规则推断，非实地采样';
    container.appendChild(soilMeta);

    if (data.nearbyRivers && data.nearbyRivers.length) {
      var riverTitle = document.createElement('div');
      riverTitle.className = 'my-plots-env-section-title'; riverTitle.textContent = '周边河流';
      container.appendChild(riverTitle);
      var riverDiv = document.createElement('div');
      riverDiv.className = 'my-plots-env-river';
      data.nearbyRivers.forEach(function (r, i) {
        if (i > 0) riverDiv.appendChild(document.createElement('br'));
        riverDiv.appendChild(document.createTextNode(
          r.name + '：约 ' + r.distance + ' km' + (r.waterGrade ? '（水质' + r.waterGrade + '）' : '')));
      });
      container.appendChild(riverDiv);
    }

    if (data.hydrology) {
      container.appendChild(renderHydrology(data.hydrology));
    }

    if (data.factors && data.factors.length) {
      var factorTitle = document.createElement('div');
      factorTitle.className = 'my-plots-env-section-title'; factorTitle.textContent = '农事适宜度因子';
      container.appendChild(factorTitle);
      var factorDiv = document.createElement('div');
      factorDiv.className = 'my-plots-env-factors';
      data.factors.forEach(function (f) {
        var span = document.createElement('span');
        span.className = 'my-plots-env-factor'; span.textContent = f;
        factorDiv.appendChild(span);
      });
      container.appendChild(factorDiv);
    }
  }

  if (typeof window !== 'undefined') {
    window.MyPlots = { init: init, renderList: renderList, PLOT_TYPES: PLOT_TYPES, SHAPE_TYPES: SHAPE_TYPES };
    if (document.readyState !== 'loading') { init(); }
    else { document.addEventListener('DOMContentLoaded', init); }
  }
})();

/* ==== assets/js/disease.js ==== */

(function () {
  'use strict';

  var API = '/api/disease/detect';
  var PLAN_API = '/api/disease/plan';
  var TYPE_LABEL = { disease: '病害', pest: '虫害' };
  var CONF_LABEL = { high: '高置信度', medium: '中等置信度', low: '低置信度' };
  var DISCLAIMER = '不提供具体药名、剂量与复配方案；按标签并咨询当地植保站。';

  var form, cropSel, textInput, photoInput, photoBtn, photoName, resultBox;

  function init() {
    form = document.getElementById('disease-form');
    cropSel = document.getElementById('disease-crop');
    textInput = document.getElementById('disease-text');
    photoInput = document.getElementById('disease-photo');
    photoBtn = document.getElementById('disease-photo-btn');
    photoName = document.getElementById('disease-photo-name');
    resultBox = document.getElementById('disease-result');
    if (!form || !resultBox) return;

    form.addEventListener('submit', onSubmit);
    if (photoBtn) photoBtn.addEventListener('click', function () { photoInput.click(); });
    if (photoInput) {
      photoInput.addEventListener('change', function () {
        var f = photoInput.files && photoInput.files[0];
        photoName.textContent = f ? ('已选择：' + f.name) : '';
      });
    }
    var resetBtn = document.getElementById('disease-reset');
    if (resetBtn) resetBtn.addEventListener('click', reset);

    showMessage('在上面写下症状，点「开始判断」，这里会给出识别结果与处置类别');
  }

  function reset() {
    form.reset();
    if (photoName) photoName.textContent = '';
    showMessage('在上面写下症状，点「开始判断」，这里会给出识别结果与处置类别');
  }

  function extractColorFeatures(file, cb) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      try {
        var size = 64;
        var canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, size, size);
        var data = ctx.getImageData(0, 0, size, size).data;
        var brown = 0, yellow = 0, white = 0, green = 0, total = 0;
        for (var i = 0; i < data.length; i += 4) {
          var r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
          if (a < 32) continue;
          total++;
          var max = Math.max(r, g, b), min = Math.min(r, g, b);
          var sat = max === 0 ? 0 : (max - min) / max;
          if (r > 195 && g > 195 && b > 185 && sat < 0.12) white++;
          else if (r > 110 && r < 205 && g > 80 && g < 165 && b < 100 && sat > 0.22) brown++;
          else if (r > 150 && g > 140 && b < 115 && sat > 0.22) yellow++;
          else if (g > 80 && g >= r * 1.03 && g >= b * 1.03) green++;
        }
        if (!total) { cb(null); return; }
        cb({
          brown: Math.round(brown / total * 1000) / 1000,
          yellow: Math.round(yellow / total * 1000) / 1000,
          white: Math.round(white / total * 1000) / 1000,
          green: Math.round(green / total * 1000) / 1000
        });
      } catch (e) {
        cb(null);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = function () { URL.revokeObjectURL(url); cb(null); };
    img.src = url;
  }

  var requestSeq = 0;

  function onSubmit(e) {
    e.preventDefault();
    var seq = ++requestSeq;
    var q = (textInput.value || '').trim();
    var hasImage = !!(photoInput.files && photoInput.files.length);
    if (!q && !hasImage) {
      showMessage('请先描述症状，或者拍照上传');
      return;
    }
    var file = hasImage ? (photoInput.files && photoInput.files[0]) : null;

    if (file) {
      photoName.textContent = '正在分析图片颜色…';
      extractColorFeatures(file, function (f) { run(f); });
    } else {
      run(null);
    }

    function run(f) {
      if (seq !== requestSeq) return;
      var url = API + '?crop=' + encodeURIComponent(cropSel.value || '') +
        '&q=' + encodeURIComponent(q) +
        '&hasImage=' + (hasImage ? '1' : '0');
      if (f) {
        url += '&brown=' + f.brown + '&yellow=' + f.yellow + '&white=' + f.white;
        photoName.textContent = '已选图片：' + file.name + '（褐斑 ' + Math.round(f.brown * 100)
          + '% · 黄化 ' + Math.round(f.yellow * 100) + '% · 白粉 ' + Math.round(f.white * 100) + '%）';
      }

      showLoading();
      var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = setTimeout(function () { if (controller) controller.abort(); }, 20000);

      fetch(url, { method: 'GET', signal: controller ? controller.signal : undefined })
        .then(function (res) {
          clearTimeout(timer);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then(function (data) { if (seq === requestSeq) render(data); })
        .catch(function (err) {
          clearTimeout(timer);
          if (seq !== requestSeq) return;
          var msg = err && err.name === 'AbortError' ? '查询超时' : '查询失败：' + (err.message || '网络异常');
          if (window.UiState) {
            window.UiState.error(resultBox, {
              text: msg,
              hint: '可能是网络不稳或服务繁忙，重试一次通常就好了。',
              onRetry: function () {
                var f2 = document.getElementById('disease-form');
                if (f2 && f2.requestSubmit) f2.requestSubmit();
              }
            });
          } else {
            showMessage(msg);
          }
        });
    }
  }

  function showLoading() {
    if (window.UiState) {
      window.UiState.loading(resultBox, '正在比对病害库…');
    } else {
      resultBox.innerHTML = '<div class="disease-empty">正在比对病害库…</div>';
    }
  }

  function showMessage(text) {
    if (window.UiState) {
      window.UiState.empty(resultBox, {
        icon: '🔍',
        text: text,
        hint: '补充部位（叶背/茎基）、颜色变化、有没有霉层或虫体，命中率会高很多。'
      });
      return;
    }
    resultBox.innerHTML = '';
    var d = el('div', 'disease-empty', text);
    resultBox.appendChild(d);
  }

  function render(data) {
    resultBox.innerHTML = '';
    if (data.note) {
      resultBox.appendChild(el('div', 'disease-note', data.note));
    }
    var matches = data.matches || [];
    if (data.needHuman) {
      renderNeedHuman(data.humanHint || data.note, data.query);
      return;
    }
    if (!matches.length) {
      showMessage('没有匹配到已知病害，建议补充症状细节（部位、颜色、有没有霉层或虫体）');
      return;
    }
    matches.forEach(function (m, i) { resultBox.appendChild(renderCard(m, i)); });
  }


  function renderCard(m, index) {
    var covered = isCovered(m);
    var card = el('article', 'dz-card' + (covered ? '' : ' dz-card--uncovered'));
    card.setAttribute('data-disease-id', m.id || '');

    var head = el('div', 'dz-head');
    var titleWrap = el('div', 'dz-title-wrap');
    titleWrap.appendChild(el('span', 'dz-eyebrow', '识别结果'));
    var h3 = el('h3', 'dz-name', m.displayName || m.name || '');
    titleWrap.appendChild(h3);
    head.appendChild(titleWrap);

    var level = m.confidenceLevel || guessLevel(m.confidence);
    var conf = el('span', 'dz-conf dz-conf--' + level, m.confidenceLabel || CONF_LABEL[level] || '置信度');
    conf.title = '按症状命中度与病名命中综合分档，不是确诊';
    head.appendChild(conf);
    card.appendChild(head);

    var meta = el('div', 'dz-meta');
    if (m.matchRate != null) meta.appendChild(el('span', 'dz-rate', '匹配度 ' + m.matchRate + '%'));
    meta.appendChild(el('span', 'dz-type', TYPE_LABEL[m.type] || '病害'));
    if (index > 0) meta.appendChild(el('span', 'dz-rank', '候选 ' + (index + 1)));
    card.appendChild(meta);

    if (m.evidence && m.evidence.length) {
      var ev = el('div', 'disease-evidence dz-evidence');
      ev.appendChild(el('span', 'disease-evidence-title', '判断依据'));
      m.evidence.forEach(function (t) {
        ev.appendChild(el('span', 'disease-evidence-chip', t));
      });
      card.appendChild(ev);
    }

    card.appendChild(renderFacts(m, covered));

    var actions = el('div', 'dz-actions');
    if (covered) {
      var planBtn = el('button', 'btn btn-primary dz-plan-btn', '排进日历');
      planBtn.type = 'button';
      actions.appendChild(planBtn);

      var regBtn = el('button', 'btn btn-ghost dz-reg-btn', '查看登记信息');
      regBtn.type = 'button';
      actions.appendChild(regBtn);
    } else {
      var humanBtn = el('button', 'btn btn-primary dz-human-btn2', '转人工');
      humanBtn.type = 'button';
      actions.appendChild(humanBtn);
      humanBtn.addEventListener('click', function () { goHuman(m.name); });
    }
    card.appendChild(actions);

    var planOut = el('div', 'dz-plan-out');
    planOut.hidden = true;
    card.appendChild(planOut);

    if (covered) {
      var plan = actions.querySelector('.dz-plan-btn');
      var reg = actions.querySelector('.dz-reg-btn');
      plan.addEventListener('click', function () { addToCalendar(m, plan, planOut); });
      reg.addEventListener('click', function () { openRegistration(m); });
    }

    card.appendChild(el('p', 'dz-disclaimer', DISCLAIMER));

    var det = el('details', 'dz-more');
    det.appendChild(el('summary', null, '更多：典型症状 · 怎么处理 · 下次预防'));
    ['典型症状', '怎么处理', '下次预防'].forEach(function (label, i) {
      var key = ['symptoms', 'treatment', 'prevention'][i];
      det.appendChild(section(label, m[key]));
    });
    if (m.conditions) det.appendChild(el('p', 'dz-cond', '发生条件：' + m.conditions));
    if (m.scope || m.source) {
      det.appendChild(el('p', 'disease-source',
        [m.scope ? '适用范围：' + m.scope : '', m.source ? '来源：' + m.source : ''].filter(Boolean).join(' · ')));
    }
    card.appendChild(det);
    return card;
  }

  function isCovered(m) {
    return m.covered !== false && m.covered !== 'false' && !!m.categoryLabel;
  }

  function guessLevel(score) {
    if (score >= 0.7) return 'high';
    if (score >= 0.45) return 'medium';
    return 'low';
  }

  function renderFacts(m, covered) {
    var dl = el('dl', 'dz-facts');

    if (!covered) {
      var reg = m.registration || {};
      addFact(dl, '处置类别', '未识别，建议转人工', 'warning');
      var why = reg.reason
        || '这个病害还没有核对过登记药剂类别，不猜；请让农技人员确认要不要用药、用哪一类';
      addFact(dl, '原因', why, 'muted');
      return dl;
    }

    addFact(dl, '处置类别', m.categoryLabel, 'normal');

    var interval = m.safetyInterval != null ? m.safetyInterval : (m.registration && m.registration.intervalDays);
    addFact(dl, '安全间隔期',
      interval > 0 ? interval + ' 天' : '无（非农药处置）',
      interval > 0 ? 'normal' : 'muted',
      interval > 0 ? ((m.registration && m.registration.intervalNote) || '') : '生理性病害，喷钙后即可采收');

    if (m.earliestHarvest) {
      addFact(dl, '最早可采收', m.earliestHarvest, 'strong', '按今天施药、安全间隔 ' + interval + ' 天推算');
    }
    return dl;
  }

  function addFact(dl, key, value, tone, note) {
    var row = el('div', 'dz-fact' + (tone ? ' dz-fact--' + tone : ''));
    row.appendChild(el('dt', 'dz-fact-k', key));
    var dd = el('dd', 'dz-fact-v', value);
    if (note) dd.appendChild(el('span', 'dz-fact-note', note));
    row.appendChild(dd);
    dl.appendChild(row);
  }


  function todayStr() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function findCropRecord(name) {
    if (!window.MyCropsStore || !name) return null;
    var list = window.MyCropsStore.list() || [];
    var hit = null;
    list.forEach(function (r) {
      var rn = r.cropName || '';
      var same = rn === name || (rn && (rn.indexOf(name) >= 0 || name.indexOf(rn) >= 0));
      if (!same) return;
      if (!hit || String(r.sownDate || '') > String(hit.sownDate || '')) hit = r;
    });
    return hit;
  }

  function addToCalendar(m, btn, out) {
    var cropName = (cropSel && cropSel.value) || (m.registration && m.registration.crop) || '';
    if (!cropName) {
      out.hidden = false;
      out.innerHTML = '';
      out.appendChild(el('p', 'dz-plan-warn', '先在左侧选作物，才能排进对应作物的日历'));
      return;
    }
    if (!window.SprayPlanStore) {
      out.hidden = false;
      out.innerHTML = '';
      out.appendChild(el('p', 'dz-plan-warn', '排期组件未加载，刷新一次再试'));
      return;
    }

    var rec = findCropRecord(cropName);
    var payload = { diseaseId: m.id, sprayDate: todayStr() };
    if (rec && rec.harvestDate) payload.harvestDate = rec.harvestDate;

    btn.disabled = true;
    var old = btn.textContent;
    btn.textContent = '正在排期…';
    out.hidden = false;
    out.innerHTML = '';
    out.appendChild(el('p', 'dz-plan-warn', '正在按登记类别计算安全间隔…'));

    fetch(PLAN_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload)
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (body) {
        var p = body && body.data ? body.data : body;
        if (!p || !p.sprayDate || !p.earliestHarvest) throw new Error('排期接口不可用');
        var plan = window.SprayPlanStore.add({
          cropId: (rec && rec.cropId) || '',
          cropName: cropName,
          disease: m.displayName || m.name,
          diseaseId: m.id,
          categoryLabel: m.categoryLabel,
          intervalDays: p.safetyIntervalDays,
          sprayDate: p.sprayDate,
          earliestHarvest: p.earliestHarvest,
          originalHarvest: p.harvestDate,
          shiftDays: p.harvestShiftDays
        });
        btn.textContent = '已排进日历';
        btn.classList.add('on');
        renderPlanConfirm(out, p, plan, cropName, rec);
      })
      .catch(function (err) {
        btn.disabled = false;
        btn.textContent = old;
        out.innerHTML = '';
        out.appendChild(el('p', 'dz-plan-warn', '排期失败：' + (err.message || '网络异常') + '，再点一次试试'));
      });
  }

  function renderPlanConfirm(out, p, plan, cropName, rec) {
    out.innerHTML = '';
    var box = el('div', 'dz-plan-confirm');

    var title = el('p', 'dz-plan-title');
    title.appendChild(el('strong', null, '✓ 已排进「' + cropName + '」的日历'));
    box.appendChild(title);

    var line = el('p', 'dz-plan-line');
    line.textContent = '打药 ' + p.sprayDate + ' · 最早可采收 ' + p.earliestHarvest
      + '（安全间隔 ' + p.safetyIntervalDays + ' 天）';
    box.appendChild(line);

    if (p.harvestShifted) {
      var shift = el('p', 'dz-plan-shift');
      shift.textContent = '采收日后移 ' + p.harvestShiftDays + ' 天：'
        + p.harvestDate + ' → ' + p.earliestHarvest;
      box.appendChild(shift);
    }

    var go = el('button', 'btn btn-ghost dz-plan-go', '查看时间线');
    go.type = 'button';
    go.addEventListener('click', function () { location.href = timelineHref(cropName, rec); });
    box.appendChild(go);

    out.appendChild(box);
    if (window.showToast) window.showToast('已生成打药节点：' + plan.sprayDate, 'success');
  }

  function timelineHref(cropName, rec) {
    var params = new URLSearchParams();
    var crop = (rec && (rec.cropId || rec.cropName)) || cropName;
    params.set('crop', crop);
    if (cropName) params.set('cropName', cropName);
    if (rec && rec.sownDate) params.set('sowDate', rec.sownDate);
    if (rec && rec.lat != null) params.set('lat', rec.lat);
    if (rec && rec.lon != null) params.set('lon', rec.lon);
    return 'timeline.html?' + params.toString();
  }


  function openRegistration(m) {
    var reg = m.registration || {};
    var items = [];
    var name = m.displayName || m.name;

    if (reg.crop) {
      items.push({ label: '登记作物', value: reg.crop, confidence: 'high',
        source: reg.source || '农药登记查询', method: '按登记作物 + 防治对象检索', resolution: '作物级' });
    }
    if (reg.target) {
      items.push({ label: '防治对象', value: reg.target, confidence: 'high',
        source: reg.source || '农药登记查询', method: '与病害库名称对齐', resolution: '病害级' });
    }
    if (m.categoryLabel) {
      items.push({ label: '药剂类别', value: m.categoryLabel, confidence: 'high',
        source: reg.source || '农药登记查询', method: '按有效成分归入化学/作用方式类别',
        resolution: '类别级（不含商品名、剂量、复配）', extra: reg.intervalNote || '' });
    }
    if (m.safetyInterval != null) {
      items.push({ label: '安全间隔期', value: String(m.safetyInterval), unit: '天', confidence: 'medium',
        source: '登记标签', method: '同类药剂标签中的常见值', resolution: '按天',
        extra: reg.intervalNote || '实际以所购药剂标签为准' });
    }
    if (m.earliestHarvest) {
      items.push({ label: '最早可采收', value: m.earliestHarvest, confidence: 'medium',
        source: '按今天施药推算', method: '施药日 + 安全间隔期', resolution: '按天' });
    }
    if (reg.reason) {
      items.push({ label: '为什么没给类别', value: reg.reason, confidence: 'none', source: '登记查询结论' });
    }

    var footer = '登记信息只到药剂类别：不给商品名、剂量与复配方案。买药时按标签登记作物与防治对象核对，'
      + '拿不准就问当地植保站。';

    if (window.EvidenceDrawer && window.EvidenceDrawer.openItems) {
      window.EvidenceDrawer.openItems('登记信息：' + name, items, footer);
      return;
    }
    var text = items.map(function (it) { return it.label + '：' + it.value + (it.unit ? ' ' + it.unit : ''); }).join('；');
    if (window.showToast) window.showToast(text, 'info');
  }

  function renderNeedHuman(hint, desc) {
    var text = hint || '未识别，建议转人工：没有匹配到已知病害，让农技人员看一眼';
    if (window.UiState) {
      window.UiState.empty(resultBox, {
        icon: '🌾',
        text: text,
        actionText: '转人工',
        onAction: function () { goHuman(desc); }
      });
    } else {
      resultBox.innerHTML = '';
      resultBox.appendChild(el('div', 'disease-empty', text));
    }
    var btn = el('button', 'btn btn-ghost disease-human-btn', '把这段描述转给反馈');
    btn.type = 'button';
    btn.addEventListener('click', function () { goHuman(desc); });
    resultBox.appendChild(btn);
  }

  function goHuman(desc) {
    try {
      if (window.Sidebar && window.Sidebar.switchModule) window.Sidebar.switchModule('service');
      var newBtn = document.getElementById('service-new-btn');
      if (newBtn) newBtn.click();
      var subject = document.getElementById('service-subject');
      var content = document.getElementById('service-content');
      var category = document.getElementById('service-category');
      if (subject) subject.value = '病害问诊未识别，请帮忙判断';
      if (content) {
        content.value = '作物：' + ((cropSel && cropSel.value) || '未填')
          + '\n症状描述：' + (desc || (textInput && textInput.value) || '');
      }
      if (category) category.value = '病虫害';
      if (content) content.focus();
    } catch (e) {
      showMessage('打开反馈面板失败，请在左侧「反馈」里新建咨询并粘贴描述');
    }
  }


  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function section(title, items) {
    var box = el('div', 'disease-section');
    box.appendChild(el('div', 'disease-section-title', title));
    var list = el('div', 'disease-list');
    (items || []).forEach(function (t) { list.appendChild(el('div', null, t)); });
    box.appendChild(list);
    return box;
  }

  if (typeof window !== 'undefined') {
    window.Disease = { init: init, renderCard: renderCard, addToCalendar: addToCalendar, DISCLAIMER: DISCLAIMER };
    if (document.readyState !== 'loading') { init(); }
    else { document.addEventListener('DOMContentLoaded', init); }
  }
})();

/* ==== assets/js/industry.js ==== */

(function () {
  'use strict';

  var API = '/api/industry';
  var API_AQUA = '/api/aqua';
  var form = document.getElementById('industry-form');
  if (!form) return;

  var speciesSel = document.getElementById('industry-species');
  var dateInput = document.getElementById('industry-date');
  var locInput = document.getElementById('industry-location');
  var locateBtn = document.getElementById('industry-locate');
  var mapBtn = document.getElementById('industry-map-btn');
  var plotSel = document.getElementById('industry-plot');
  var locHint = document.getElementById('industry-loc-hint');
  var result = document.getElementById('industry-result');
  var waterSel = document.getElementById('industry-watertype');
  var salinityInput = document.getElementById('industry-salinity');

  var fixedLL = null;

  var PLOT_LABEL = {
    farmland: '耕田', economic: '经济作物田', greenhouse: '大棚',
    fishpond: '鱼塘', orchard: '果园', paddy: '水稻田'
  };

  var currentSpecies = [];

  bindLocationControls();
  populatePlots();

  var CITY_COORDS = {
    '湖北省荆州市': [30.33, 112.24],
    '江苏省苏州市': [31.30, 120.60],
    '广东省广州市': [23.13, 113.26],
    '山东省济宁市': [35.07, 116.31]
  };

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function coordsOf(location) {
    if (fixedLL) return Promise.resolve(fixedLL);
    if (CITY_COORDS[location]) return Promise.resolve(CITY_COORDS[location]);
    if (!location) return Promise.reject(new Error('请填写塘口所在地，或选择关联地块'));
    return geocode(location).then(function (ll) {
      if (ll) return ll;
      throw new Error('没能解析「' + location + '」，请改用市/县全称、地图标点或关联地块');
    });
  }

  function showLocHint(text) {
    if (!locHint) return;
    if (!text) { locHint.hidden = true; locHint.textContent = ''; return; }
    locHint.hidden = false;
    locHint.textContent = text;
  }

  function geocode(text) {
    var url = '/api/geo/search?q=' + encodeURIComponent(text);
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 6000);
    return fetch(url, { signal: controller.signal })
      .then(function (r) { clearTimeout(timer); return r.ok ? r.json() : null; })
      .then(function (body) {
        var items = (body && body.data && body.data.items) || [];
        if (!items.length) return null;
        var lat = parseFloat(items[0].lat), lon = parseFloat(items[0].lon);
        if (!(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180)) return null;
        return [lat, lon];
      })
      .catch(function () { clearTimeout(timer); return null; });
  }

  function populatePlots() {
    if (!plotSel) return;
    var plots = (window.MyPlotsStore && window.MyPlotsStore.list) ? window.MyPlotsStore.list() : [];
    var order = { fishpond: 0, paddy: 1 };
    var sorted = plots.slice().sort(function (a, b) {
      var oa = order[a.type] == null ? 9 : order[a.type];
      var ob = order[b.type] == null ? 9 : order[b.type];
      return oa - ob;
    });
    var keep = plotSel.value;
    plotSel.innerHTML = '<option value="">不选，按上面的地区估算</option>';
    sorted.forEach(function (p) {
      if (p.lat == null || p.lon == null) return;
      var opt = document.createElement('option');
      opt.value = p.plotId;
      var label = (p.name || '未命名') + '（' + (PLOT_LABEL[p.type] || '地块') + '）';
      if (p.areaMu) label += ' · ' + p.areaMu + ' 亩';
      opt.textContent = label;
      plotSel.appendChild(opt);
    });
    if (keep) plotSel.value = keep;
    if (!plots.length) showLocHint('还没有地块，可在「我的」→「我的地块」里画一个鱼塘');
  }

  function bindLocationControls() {
    if (plotSel) {
      plotSel.addEventListener('change', function () {
        var id = plotSel.value;
        if (!id) {
          fixedLL = null;
          locInput.readOnly = false;
          showLocHint('');
          return;
        }
        var p = window.MyPlotsStore && window.MyPlotsStore.getById ? window.MyPlotsStore.getById(id) : null;
        if (!p || p.lat == null) { fixedLL = null; showLocHint('这个地块没有坐标，请回「我的地块」重新框选'); return; }
        fixedLL = [p.lat, p.lon];
        locInput.value = p.location || p.name || (p.lat.toFixed(3) + ', ' + p.lon.toFixed(3));
        locInput.readOnly = true;
        if (waterSel && p.waterType) waterSel.value = p.waterType;
        if (salinityInput && p.salinity != null) salinityInput.value = p.salinity;
        showLocHint('已带入塘口位置' + (p.areaMu || p.area ? '与面积' : ''));
      });
    }
    if (mapBtn) {
      mapBtn.addEventListener('click', function () {
        if (!window.LocationPicker || !window.LocationPicker.open) {
          showLocHint('地图组件未加载，请刷新页面重试');
          return;
        }
        window.LocationPicker.open(function (res) {
          if (!res || res.lat == null) return;
          fixedLL = [res.lat, res.lon];
          if (plotSel) plotSel.value = '';
          locInput.readOnly = false;
          locInput.value = res.name || (res.lat.toFixed(4) + ', ' + res.lon.toFixed(4));
          showLocHint('已在地图上标点（' + res.lat.toFixed(4) + ', ' + res.lon.toFixed(4) + '）');
        }, { target: 'industry-location' });
      });
    }
    if (locateBtn) {
      locateBtn.addEventListener('click', function () {
        if (!window.LocationPicker || !window.LocationPicker.getCurrentLocation) {
          showLocHint('定位组件未加载，请刷新页面重试');
          return;
        }
        var old = locateBtn.textContent;
        locateBtn.textContent = '定位中…';
        Promise.resolve(window.LocationPicker.getCurrentLocation()).then(function (loc) {
          locateBtn.textContent = old;
          if (!loc || loc.lat == null) { showLocHint('定位失败，请检查权限，或直接选地块'); return; }
          fixedLL = [loc.lat, loc.lon];
          if (plotSel) plotSel.value = '';
          locInput.readOnly = false;
          locInput.value = loc.lat.toFixed(4) + ', ' + loc.lon.toFixed(4);
          showLocHint('已定位到当前坐标');
          fetch('/api/geo/reverse?lat=' + loc.lat + '&lon=' + loc.lon)
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (b) {
              var d = (b && b.data) || {};
              var name = d.title || d.name || '';
              if (name) { locInput.value = name; showLocHint('已定位：' + name); }
            })
            .catch(function (e) { console.warn('[industry] 定位失败：', e && e.message); });
        }).catch(function () {
          locateBtn.textContent = old;
          showLocHint('定位失败，请检查权限，或直接选地块');
        });
      });
    }
    if (locInput) {
      locInput.addEventListener('input', function () {
        if (fixedLL) { fixedLL = null; showLocHint(''); }
      });
    }
    window.addEventListener('agritime:data-synced', populatePlots);
  }

  var SPECIES_50 = window.AQUA_SPECIES_CATALOG || [
    ['grass_carp','草鱼','淡水鱼'],['common_carp','鲤鱼','淡水鱼'],['crucian_carp','鲫鱼','淡水鱼'],
    ['silver_carp','鲢鱼','淡水鱼'],['bighead_carp','鳙鱼','淡水鱼'],['tilapia','罗非鱼','淡水鱼'],
    ['blunt_snout_bream','团头鲂','淡水鱼'],['black_carp','青鱼','淡水鱼'],['catfish','鲶鱼','淡水鱼'],
    ['yellow_catfish','黄颡鱼','淡水鱼'],['snakehead','乌鳢','淡水鱼'],['mandarin_fish','鳜鱼','淡水鱼'],
    ['loach','泥鳅','淡水鱼'],['swamp_eel','黄鳝','淡水鱼'],['freshwater_bass','淡水鲈','淡水鱼'],
    ['dace','鲮鱼','淡水鱼'],['topmouth_culter','翘嘴鲌','淡水鱼'],['channel_catfish','斑点叉尾鮰','淡水鱼'],
    ['tench','丁桂','淡水鱼'],['wuchang_bream','长春鳊','淡水鱼'],['large_yellow_croaker','大黄鱼','海水鱼'],
    ['flounder','牙鲆','海水鱼'],['turbot','大菱鲆','海水鱼'],['tongue_sole','半滑舌鳎','海水鱼'],
    ['sea_bass','海鲈','海水鱼'],['red_seabream','真鲷','海水鱼'],['black_seabream','黑鲷','海水鱼'],
    ['pufferfish','河豚','海水鱼'],['grouper','石斑鱼','海水鱼'],['cobia','军曹鱼','海水鱼'],
    ['mitten_crab','大闸蟹','蟹类'],['swimming_crab','梭子蟹','蟹类'],['mud_crab','青蟹','蟹类'],
    ['white_shrimp','南美白对虾','虾类'],['giant_freshwater_prawn','罗氏沼虾','虾类'],['freshwater_shrimp','青虾','虾类'],
    ['black_tiger_shrimp','斑节对虾','虾类'],['chinese_shrimp','中国对虾','虾类'],['crayfish','小龙虾','虾类'],
    ['scallop','扇贝','贝类'],['oyster','牡蛎','贝类'],['clam','蛤蜊','贝类'],
    ['mussel','贻贝','贝类'],['blood_clam','泥蚶','贝类'],['ark_clam','毛蚶','贝类'],
    ['sea_cucumber','海参','海参'],['soft_shell_turtle','中华鳖','爬行类'],['bullfrog','牛蛙','两栖类'],
    ['snail','田螺','软体类'],['kelp','海带','藻类']
  ];

  function ensure50(list) {
    var ids = {}; list.forEach(function (s) { ids[s.id] = true; });
    SPECIES_50.forEach(function (a) {
      if (!ids[a[0]]) list.push({ id: a[0], name: a[1], category: a[2], stockUnit: '苗种', stockSeason: '春放', tips: '', stages: [] });
    });
  }

  function loadSpecies() {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', API + '/species', true);
    xhr.timeout = 10000;
    xhr.onload = function () {
      try {
        var body = JSON.parse(xhr.responseText);
        var list = (body.data && body.data.species) || [];
        ensure50(list);
        renderSpecies(list);
      } catch (e) {
        renderSpeciesFallback();
      }
    };
    xhr.onerror = xhr.ontimeout = function () {
      renderSpeciesFallback();
    };
    xhr.send();
  }

  function renderSpecies(list) {
    speciesSel.innerHTML = '';
    list.forEach(function (s) {
      var opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.name + '（' + s.category + '）';
      speciesSel.appendChild(opt);
    });
    currentSpecies = list;
    if (list.length) showIntro(list[0]);
  }

  function renderSpeciesFallback() {
    speciesSel.innerHTML = '';
    var list = [];
    SPECIES_50.forEach(function (a) {
      var opt = document.createElement('option');
      opt.value = a[0];
      opt.textContent = a[1] + '（' + a[2] + '）';
      speciesSel.appendChild(opt);
      list.push({ id: a[0], name: a[1], category: a[2], waterTempMin: 15, waterTempMax: 30, stockSeason: '春放' });
    });
    currentSpecies = list;
    showIntro(list[0]);
  }

  function showIntro(s) {
    result.innerHTML = '';
    var box = document.createElement('div');
    box.className = 'industry-empty';
    box.textContent = '选好品类和放养日期后，会按阶段生成生产日历。当前品类：'
      + (s.name || '') + '，适宜水温 ' + (s.waterTempMin || '—') + '~' + (s.waterTempMax || '—') + '℃，'
      + (s.stockSeason || '') + '。';
    result.appendChild(box);
  }

  function statusLabel(status) {
    if (status === 'ok') return '适宜';
    if (status === 'caution') return '需注意';
    return '无数据';
  }

  var SS = window.AQUA_SPECIES_STAGES || {
    grass_carp:[180,15,30,[['放苗',0,'选择健康草鱼苗，3%食盐水浸泡5分钟消毒','水温差不超过2℃'],['驯食青饲料',0.02,'逐步驯化摄食黑麦草、苏丹草等青饲料','少量多次观察摄食'],['青饲料投喂',0.08,'日投喂青饲料量为体重的20-30%','早晚各投喂一次'],['水质调控',0.17,'检测溶氧pH氨氮，草鱼耗氧较高保持溶氧>5mg/L','注意浮头现象'],['转食配合饲料',0.33,'逐步转为配合饲料，日投喂量3-5%','过渡期3-5天'],['强化育肥',0.67,'增加蛋白含量促进快速增重','水温适宜时加大投喂'],['起捕上市',1,'达到1.5斤以上商品规格，停料1天后起捕','选择晴朗天气操作']]],
    common_carp:[150,10,28,[['放苗',0,'选择健康鲤鱼苗，食盐水消毒','鲤鱼适应性强'],['驯食投喂',0.03,'驯化摄食配合饲料，日投喂量2-4%','杂食性易驯化'],['日常投喂',0.10,'正常投喂，根据水温调整投喂量','水温低时减少投喂'],['越冬管理',0.30,'北方需越冬，保持冰下水深1.5米以上','定期打冰眼补氧'],['恢复投喂',0.50,'开春水温回升后恢复投喂','逐步增加投喂量'],['强化育肥',0.75,'加大投喂促进育肥','蛋白含量28-32%'],['起捕上市',1,'达到1斤以上商品规格起捕','选择适宜天气']]],
    crucian_carp:[120,8,28,[['放苗',0,'选择健康鲫鱼苗，消毒后放养','鲫鱼耐低温适应性强'],['投喂',0.04,'日投喂量2-3%，少量多餐','鲫鱼摄食温和'],['日常管理',0.15,'定期检测水质，保持溶氧充足','鲫鱼耐低氧'],['分塘稀养',0.33,'检查生长差异分塘调整密度','操作轻柔'],['育肥',0.60,'强化投喂促进快速生长','水温适宜时增加投喂'],['起捕上市',1,'达到0.5斤以上规格起捕','选择晴朗天气']]],
    silver_carp:[150,15,30,[['放苗',0,'选择健康鲢鱼苗，食盐水消毒','鲢鱼喜上层水体'],['肥水培藻',0.05,'施有机肥培育浮游植物天然饵料','水色保持嫩绿色'],['水质管理',0.15,'监测藻相变化防止倒藻','透明度25-30cm'],['追肥调控',0.30,'定期追肥维持藻类密度','少量多次施肥'],['中期管理',0.50,'检查生长和鳃部健康','注意寄生虫防治'],['育肥',0.75,'保持肥水促进快速生长','水温适宜时生长快'],['起捕上市',1,'达到1斤以上规格起捕','统货起捕']]],
    bighead_carp:[160,15,30,[['放苗',0,'选择健康鳙鱼苗，消毒后放养','鳙鱼喜中上层水体'],['培饵',0.05,'施有机肥培育浮游动物天然饵料','轮虫水蚤为主'],['水质管理',0.15,'监测浮游动物密度','水色茶褐色为宜'],['追肥',0.30,'定期追肥维持浮游动物密度','动物性饵料为主'],['中期管理',0.50,'检查生长和鳃部','注意锚头鳋防治'],['育肥',0.75,'保持充足天然饵料','水温适宜生长快'],['起捕上市',1,'达到1.5斤以上规格起捕','统货起捕']]],
    tilapia:[120,20,35,[['放苗',0,'选择健康罗非鱼苗，水温20℃以上放养','热带鱼不耐低温'],['驯食投喂',0.03,'驯化摄食配合饲料，日投喂量3-5%','罗非鱼贪食'],['日常投喂',0.10,'正常投喂，注意控量防过食','日投2-3次'],['水温监控',0.25,'监测水温，低于15℃需准备越冬','罗非鱼适温20-35℃'],['越冬准备',0.40,'水温下降前加强育肥或转移越冬','温室或深水越冬'],['育肥',0.70,'强化投喂促进快速增重','蛋白含量28-32%'],['起捕上市',1,'达到0.8斤以上规格起捕','选择晴朗天气']]],
    blunt_snout_bream:[120,12,28,[['放苗',0,'选择健康团头鲂苗，消毒放养','团头鲂草食为主'],['投喂牧草',0.04,'投喂黑麦草、苏丹草等牧草','日投草量体重的15-20%'],['水质管理',0.15,'保持溶氧充足水质清新','团头鲂对溶氧要求高'],['转食颗粒',0.30,'逐步转为配合饲料投喂','日投喂量2-4%'],['育肥',0.65,'强化投喂促进快速生长','蛋白含量28%'],['起捕上市',1,'达到0.8斤以上规格起捕','选择适宜天气']]],
    black_carp:[200,15,28,[['放苗',0,'选择健康青鱼苗，消毒放养','青鱼肉食性较大个体'],['投喂螺蛳',0.03,'投喂鲜活螺蛳蚌类','青鱼喜食底栖贝类'],['驯食配合料',0.10,'逐步驯化摄食配合饲料','过渡期7-10天'],['日常投喂',0.25,'日投喂量2-4%，蛋白含量35%以上','青鱼需高蛋白'],['水质管理',0.40,'保持水深水质良好','定期换水'],['育肥',0.70,'强化投喂促进快速增重','注意肠炎防治'],['起捕上市',1,'达到3斤以上规格起捕','选择晴朗天气']]],
    catfish:[140,15,30,[['放苗',0,'选择健康鲶鱼苗，消毒放养','鲶鱼底栖喜暗环境'],['驯食投喂',0.04,'驯化摄食配合饲料，日投喂量3-5%','傍晚投喂为主'],['暗环境管理',0.15,'保持适当遮光，鲶鱼畏强光','可在池中放水草遮荫'],['水质管理',0.30,'定期换水保持底质清洁','鲶鱼耗氧较低'],['育肥',0.65,'强化投喂促进快速生长','蛋白含量32-36%'],['起捕上市',1,'达到1斤以上规格起捕','选择傍晚操作']]],
    yellow_catfish:[150,15,28,[['放苗',0,'选择健康黄颡鱼苗，消毒放养','黄颡鱼底栖群居'],['驯食高蛋白',0.03,'驯化摄食高蛋白配合饲料','蛋白含量38-42%'],['日常投喂',0.10,'日投喂量3-5%，傍晚为主','黄颡鱼夜行性'],['水质管理',0.25,'保持溶氧充足水质清新','对溶氧要求较高'],['分级管理',0.45,'检查生长差异分级养殖','避免大小互残'],['育肥',0.70,'强化投喂促进增重','注意肠炎防治'],['起捕上市',1,'达到0.3斤以上规格起捕','选择傍晚操作']]],
    snakehead:[180,18,32,[['放苗',0,'选择健康乌鳢苗，消毒放养','乌鳢凶猛需单养'],['投喂活饵',0.03,'投喂活饵鱼或冰鲜鱼','日投喂量4-6%'],['驯食冰鲜鱼',0.08,'驯化摄食冰鲜鱼和配合饲料','过渡期5-7天'],['防互残管理',0.20,'注意大小差异防互残','及时分级分离'],['水质管理',0.35,'定期换水保持水质','乌鳢耐低氧'],['育肥',0.70,'强化投喂促进快速增重','蛋白含量40%以上'],['起捕上市',1,'达到1.5斤以上规格起捕','选择适宜天气']]],
    mandarin_fish:[180,15,28,[['放苗',0,'选择健康鳜鱼苗，消毒放养','鳜鱼凶猛肉食'],['投喂活饵鱼',0.03,'投喂活饵鱼（鲮鱼、麦穗鱼等）','活饵充足是关键'],['驯食死饵',0.10,'逐步驯化摄食死饵和冰鲜鱼','驯食难度较大'],['水质管理',0.25,'保持溶氧充足水质优良','鳜鱼对水质要求高'],['中期管理',0.45,'检查摄食和生长情况','注意寄生虫病'],['育肥',0.70,'保证充足饵料促进增重','活饵+冰鲜搭配'],['起捕上市',1,'达到1斤以上规格起捕','选择适宜天气']]],
    loach:[100,10,28,[['放苗',0,'选择健康泥鳅苗，消毒放养','泥鳅耐低氧适应性强'],['投喂',0.05,'驯化摄食配合饲料，日投喂量2-4%','杂食性易饲养'],['底质管理',0.20,'保持底质软泥丰富有机质','泥鳅喜底栖钻泥'],['水质管理',0.40,'定期换水保持水质清洁','泥鳅耐低氧但需清洁'],['育肥',0.70,'强化投喂促进快速生长','蛋白含量28-32%'],['起捕上市',1,'达到0.1斤以上规格起捕','笼捕或干池起捕']]],
    swamp_eel:[150,15,30,[['放苗',0,'选择健康黄鳝苗，消毒放养','黄鳝底栖喜洞穴'],['投喂',0.04,'驯化摄食蚯蚓、冰鲜鱼等','日投喂量3-5%'],['洞穴管理',0.15,'设置竹筒或人工洞穴供栖息','黄鳝喜穴居'],['水质调控',0.30,'保持水位稳定水质清洁','水深10-20cm为宜'],['育肥',0.65,'强化投喂高蛋白饲料','蛋白含量35-40%'],['起捕上市',1,'达到0.3斤以上规格起捕','笼捕为主']]],
    freshwater_bass:[160,15,25,[['放苗',0,'选择健康淡水鲈苗，消毒放养','淡水鲈肉食性'],['驯食冰鲜鱼',0.03,'驯化摄食冰鲜鱼和配合饲料','过渡期7天'],['日常投喂',0.10,'日投喂量3-5%，蛋白含量38%','定时定点投喂'],['水质管理',0.25,'保持溶氧充足水质清新','对溶氧要求较高'],['中期管理',0.45,'检查生长和健康状况','注意烂鳃病防治'],['育肥',0.70,'强化投喂促进快速增重','冰鲜+配合料搭配'],['起捕上市',1,'达到1斤以上规格起捕','选择适宜天气']]],
    dace:[140,18,32,[['放苗',0,'选择健康鲮鱼苗，消毒放养','鲮鱼暖水性不耐低温'],['水温适应',0.04,'放养后适应环境，保持水温18℃以上','鲮鱼适温18-32℃'],['投喂',0.10,'驯化摄食配合饲料，日投喂量2-4%','杂食性'],['越冬管理',0.30,'水温低于15℃需越冬保护','深水或温室越冬'],['恢复投喂',0.50,'水温回升后恢复正常投喂','逐步增加投喂量'],['育肥',0.75,'强化投喂促进增重','蛋白含量28-32%'],['起捕上市',1,'达到0.5斤以上规格起捕','选择适宜天气']]],
    topmouth_culter:[160,15,28,[['放苗',0,'选择健康翘嘴鲌苗，消毒放养','翘嘴鲌性情活跃'],['大水面投喂',0.04,'需大水面养殖，投喂配合饲料','日投喂量3-5%'],['水质管理',0.15,'保持大水体溶氧充足','翘嘴鲌需高溶氧'],['分级管理',0.35,'及时分级避免互残','生长差异大'],['育肥',0.65,'强化投喂促进快速生长','蛋白含量35%以上'],['起捕上市',1,'达到1斤以上规格起捕','选择适宜天气']]],
    channel_catfish:[180,15,30,[['放苗',0,'选择健康斑点叉尾鮰苗，消毒放养','引进品种适应性强'],['驯食投喂',0.03,'驯化摄食配合饲料，日投喂量2-4%','杂食性易驯化'],['日常投喂',0.10,'正常投喂，蛋白含量30-34%','日投2次'],['水质管理',0.20,'定期换水保持水质清洁','斑点叉尾鮰耐低氧'],['中期管理',0.40,'检查生长和健康状况','注意肠败血症防治'],['育肥',0.70,'强化投喂促进快速增重','增加投喂频次'],['起捕上市',1,'达到1.5斤以上规格起捕','选择适宜天气']]],
    tench:[150,10,25,[['放苗',0,'选择健康丁桂苗，消毒放养','丁桂底栖耐寒'],['投喂',0.04,'驯化摄食配合饲料，日投喂量2-4%','杂食性'],['日常管理',0.15,'定期检测水质保持清洁','丁桂适应性强'],['越冬',0.35,'水温下降前加强育肥','丁桂耐寒可自然越冬'],['恢复摄食',0.55,'开春后恢复投喂促进生长','逐步增加投喂'],['育肥',0.75,'强化投喂促进增重','蛋白含量28%'],['起捕上市',1,'达到1斤以上规格起捕','选择适宜天气']]],
    wuchang_bream:[130,12,28,[['放苗',0,'选择健康长春鳊苗，消毒放养','长春鳊草食为主'],['投喂水草',0.04,'投喂水草和颗粒饲料','日投草量体重的10-15%'],['水质管理',0.15,'保持溶氧充足水质清新','长春鳊对溶氧敏感'],['育肥',0.50,'强化投喂配合饲料促进生长','日投喂量2-4%'],['起捕上市',1,'达到0.8斤以上规格起捕','选择适宜天气']]],
    large_yellow_croaker:[200,15,28,[['放苗',0,'选择健康大黄鱼苗，淡水浴消毒','大黄鱼海水网箱养殖'],['网箱适应',0.03,'放养后适应网箱环境','注意防风浪'],['投喂',0.08,'驯化摄食冰鲜鱼和配合饲料','日投喂量2-4%'],['防风浪管理',0.20,'风浪大时减少投喂加固网箱','大黄鱼怕风浪'],['水质监控',0.35,'监测盐度温度溶氧','海水网箱依赖水流交换'],['育肥',0.70,'强化投喂促进增重','蛋白含量38-42%'],['起捕上市',1,'达到1斤以上规格起捕','选择风平浪静天气']]],
    flounder:[240,12,22,[['放苗',0,'选择健康牙鲆苗，淡水浴消毒','牙鲆底栖海水鱼'],['底栖适应',0.02,'放养后适应底栖环境','注意底质清洁'],['投喂冰鲜鱼',0.05,'驯化摄食冰鲜鱼和配合饲料','日投喂量2-3%'],['水温监控',0.15,'保持水温12-22℃适宜范围','牙鲆适低温'],['中期管理',0.35,'检查生长和体色变化','注意白化病防治'],['育肥',0.70,'强化投喂促进增重','蛋白含量40%以上'],['起捕上市',1,'达到1.5斤以上规格起捕','选择适宜天气']]],
    turbot:[240,12,20,[['放苗',0,'选择健康大菱鲆苗，消毒放养','大菱鲆冷水性工厂化养殖'],['工厂化适应',0.02,'适应工厂化循环水环境','水温控制12-20℃'],['投喂',0.05,'驯化摄食配合饲料，日投喂量1-3%','蛋白含量42-46%'],['水温控制',0.15,'严格控制水温12-20℃','大菱鲆对水温敏感'],['分级管理',0.30,'定期分级避免互残','生长差异大'],['中期管理',0.50,'监测水质和摄食状况','注意肠炎防治'],['育肥',0.75,'强化投喂促进增重','高蛋白高脂肪饲料'],['起捕上市',1,'达到2斤以上规格起捕','工厂化出池']]],
    tongue_sole:[270,15,25,[['放苗',0,'选择健康半滑舌鳎苗，消毒放养','半滑舌鳎底栖生长慢'],['底栖适应',0.02,'适应底栖环境，注意底质','舌鳎喜埋于沙中'],['驯食',0.05,'驯化摄食配合饲料难度较大','耐心驯食7-14天'],['日常投喂',0.15,'日投喂量2-3%，蛋白含量42%','舌鳎摄食量少'],['水质管理',0.30,'保持水质清洁溶氧充足','对水质要求高'],['中期管理',0.50,'检查生长和健康状况','生长较慢需耐心'],['育肥',0.75,'强化投喂促进增重','保证营养充足'],['起捕上市',1,'达到1.5斤以上规格起捕','选择适宜天气']]],
    sea_bass:[180,15,25,[['放苗',0,'选择健康海鲈苗，盐度适应','海鲈可淡水驯化'],['盐度适应',0.03,'逐步降低盐度适应淡水或半咸水','海鲈广盐性'],['驯食投喂',0.08,'驯化摄食冰鲜鱼和配合饲料','日投喂量3-5%'],['日常投喂',0.20,'正常投喂，蛋白含量38%','定时定点投喂'],['水质管理',0.35,'保持溶氧充足水质清新','海鲈对溶氧要求高'],['育肥',0.70,'强化投喂促进快速增重','冰鲜+配合料搭配'],['起捕上市',1,'达到1.5斤以上规格起捕','选择适宜天气']]],
    red_seabream:[200,15,28,[['放苗',0,'选择健康真鲷苗，淡水浴消毒','真鲷海水网箱或池塘'],['网箱适应',0.03,'适应网箱或池塘环境','注意盐度稳定'],['投喂',0.08,'驯化摄食配合饲料和冰鲜鱼','日投喂量2-4%'],['水温管理',0.20,'保持水温15-28℃适宜范围','真鲷适温范围广'],['中期管理',0.40,'检查生长和健康状况','注意寄生虫防治'],['育肥',0.70,'强化投喂促进增重','蛋白含量38-42%'],['起捕上市',1,'达到1斤以上规格起捕','选择适宜天气']]],
    black_seabream:[200,15,28,[['放苗',0,'选择健康黑鲷苗，消毒放养','黑鲷杂食适应性强'],['池塘适应',0.03,'适应池塘或网箱环境','黑鲷适应性强'],['投喂',0.08,'驯化摄食配合饲料，日投喂量2-4%','杂食性易饲养'],['水质管理',0.20,'定期监测水质保持清洁','黑鲷耐粗养'],['育肥',0.60,'强化投喂促进生长','蛋白含量32-36%'],['起捕上市',1,'达到0.8斤以上规格起捕','选择适宜天气']]],
    pufferfish:[240,15,25,[['放苗',0,'选择健康河豚苗，消毒放养','河豚有毒操作需防护'],['安全适应',0.02,'放养后适应环境，注意防逃','河豚遇险膨胀需空间'],['投喂',0.05,'驯化摄食配合饲料和冰鲜鱼','日投喂量2-4%'],['防逃管理',0.15,'加固网箱防逃，河豚会咬网','检查网衣完好'],['水质管理',0.30,'保持水质清洁溶氧充足','注意水温变化'],['育肥',0.70,'强化投喂促进增重','蛋白含量38%'],['起捕上市',1,'达到1斤以上规格起捕','操作需戴手套防护']]],
    grouper:[200,20,30,[['放苗',0,'选择健康石斑鱼苗，消毒放养','石斑鱼暖水性海水鱼'],['网箱适应',0.03,'适应网箱环境，注意盐度稳定','石斑鱼喜岩礁'],['投喂鲜杂鱼',0.05,'投喂鲜杂鱼和配合饲料','日投喂量3-5%'],['水温监控',0.15,'保持水温20-30℃适宜范围','石斑鱼适高温'],['中期管理',0.35,'检查生长和摄食状况','注意神经坏死病防治'],['育肥',0.70,'强化投喂促进增重','蛋白含量40%以上'],['起捕上市',1,'达到1.5斤以上规格起捕','选择适宜天气']]],
    cobia:[180,20,30,[['放苗',0,'选择健康军曹鱼苗，消毒放养','军曹鱼暖水性生长快'],['网箱适应',0.03,'适应网箱环境，需大网箱','军曹鱼体型大游速快'],['高蛋白投喂',0.08,'投喂高蛋白配合饲料和鲜杂鱼','日投喂量3-5%'],['快速育肥',0.30,'军曹鱼生长快强化投喂','蛋白含量42%以上'],['水质管理',0.50,'保持大水体交换良好','军曹鱼耗氧高'],['起捕上市',1,'达到5斤以上规格起捕','选择适宜天气']]],
    mitten_crab:[180,10,25,[['放苗',0,'选择肢体完整活力强的扣蟹','大闸蟹洄游性需半咸水'],['投喂',0.04,'投喂配合饲料和鲜杂鱼，日投喂量3-5%','傍晚投喂为主'],['蜕壳管理',0.12,'蜕壳期增加钙质保持水位稳定','大闸蟹多次蜕壳'],['水质调控',0.25,'定期换水保持溶氧充足pH7.5-8.5','水草覆盖50%以上'],['育肥增重',0.55,'增加动物性饵料促进膏黄积累','水温下降时调整投喂'],['起捕上市',1,'蟹膏饱满后起捕','选择低温天气运输']]],
    swimming_crab:[120,15,28,[['放苗',0,'选择健康梭子蟹苗，消毒放养','梭子蟹海水养殖'],['投喂贝类',0.05,'投喂贝类和杂鱼，日投喂量5-8%','梭子蟹食量大'],['蜕壳管理',0.15,'蜕壳期增加钙质保持环境稳定','梭子蟹多次蜕壳'],['水质管理',0.30,'定期换水保持盐度稳定溶氧充足','海水蟹需盐度15-30‰'],['育肥',0.60,'强化投喂促进增重','增加动物性饵料'],['起捕上市',1,'达到规格后起捕','选择适宜天气']]],
    mud_crab:[150,18,32,[['放苗',0,'选择健康青蟹苗，消毒放养','青蟹暖水性海水蟹'],['投喂',0.04,'投喂贝类和杂鱼，日投喂量4-6%','傍晚投喂为主'],['蜕壳管理',0.13,'蜕壳期增加钙质保持水位稳定','青蟹多次蜕壳'],['水温监控',0.30,'保持水温18-32℃适宜范围','青蟹适高温'],['育肥',0.60,'强化投喂促进膏黄积累','增加动物性饵料'],['起捕上市',1,'蟹膏饱满后起捕','选择适宜天气']]],
    white_shrimp:[90,23,32,[['放苗',0,'选择健康虾苗，盐度适应放养','南美白对虾淡水化生长快'],['投喂',0.06,'少量多餐日投喂量3-5%','虾类摄食快'],['蜕壳期',0.20,'蜕壳频繁期补充钙磷','保持水质稳定'],['水质管理',0.40,'定期换水10-20%保持溶氧>5mg/L','氨氮<0.5mg/L'],['起捕上市',1,'达到规格后起捕','选择清晨或傍晚']]],
    giant_freshwater_prawn:[120,22,32,[['放苗',0,'选择健康虾苗，水温22℃以上放养','罗氏沼虾淡水虾需越冬'],['投喂',0.05,'投喂配合饲料，日投喂量3-5%','少量多餐'],['蜕壳期',0.17,'蜕壳期补充钙磷保持水质稳定','罗氏沼虾蜕壳频繁'],['越冬准备',0.40,'水温低于20℃需准备越冬','温室或深水越冬'],['育肥',0.70,'强化投喂促进增重','蛋白含量32%'],['起捕上市',1,'达到规格后起捕','选择清晨操作']]],
    freshwater_shrimp:[80,15,28,[['放苗',0,'选择健康青虾苗，消毒放养','青虾淡水养殖'],['投喂',0.06,'投喂配合饲料，日投喂量3-5%','少量多餐'],['水质管理',0.30,'定期换水保持溶氧充足','青虾对溶氧敏感'],['育肥',0.60,'强化投喂促进生长','蛋白含量30%'],['起捕上市',1,'达到规格后起捕','选择清晨操作']]],
    black_tiger_shrimp:[120,22,32,[['放苗',0,'选择健康虾苗，盐度适应放养','斑节对虾海水养殖'],['盐度适应',0.04,'逐步适应养殖盐度','斑节对虾广盐性'],['投喂',0.08,'投喂配合饲料，日投喂量3-5%','少量多餐'],['蜕壳期',0.20,'蜕壳期补充钙磷保持水质稳定','蜕壳频繁'],['水质管理',0.40,'定期换水保持盐度溶氧稳定','海水虾需盐度10-30‰'],['起捕上市',1,'达到规格后起捕','选择清晨或傍晚']]],
    chinese_shrimp:[100,15,28,[['放苗',0,'选择健康虾苗，盐度适应放养','中国对虾北方品种'],['投喂',0.06,'投喂配合饲料，日投喂量3-5%','少量多餐'],['蜕壳期',0.20,'蜕壳期补充钙磷保持水质稳定','蜕壳频繁'],['水质管理',0.40,'定期换水保持盐度溶氧稳定','北方养殖注意水温'],['起捕上市',1,'达到规格后起捕','选择清晨或傍晚']]],
    crayfish:[90,15,28,[['放苗',0,'选择健康虾苗，消毒放养','小龙虾稻田或池塘养殖'],['投喂',0.07,'投喂配合饲料和农副产品','日投喂量3-5%'],['蜕壳期',0.20,'蜕壳期补充钙磷提供隐蔽场所','小龙虾需隐蔽物'],['稻田管理',0.40,'稻田养殖注意水位和水稻管理','水位10-30cm'],['起捕上市',1,'达到规格后起捕','地笼捕捞为主']]],
    scallop:[180,10,22,[['播苗',0,'选择健康苗种均匀播养','扇贝滤食性不需投喂'],['附着管理',0.10,'检查附着情况调整密度','扇贝附着生长'],['海上育肥',0.30,'移至海域育肥利用天然饵料','监测藻类浓度'],['日常检查',0.50,'检查生长和存活率清除敌害','定期清理附着物'],['采收上市',1,'达到规格采收','选择适宜潮汐时间']]],
    oyster:[240,8,28,[['播苗',0,'选择健康牡蛎苗均匀播养','牡蛎滤食性不需投喂'],['附着',0.05,'检查附着情况确保固着牢固','牡蛎固着生长'],['育肥',0.25,'移至肥沃海域促进快速生长','利用天然浮游饵料'],['日常管理',0.50,'检查生长和存活率清除敌害','定期清理壳表附着物'],['采收上市',1,'达到规格采收','选择适宜潮汐时间']]],
    clam:[150,10,25,[['播苗',0,'选择健康蛤蜊苗均匀播养','蛤蜊滤食性底播养殖'],['底质管理',0.15,'保持沙质底质松软透气','底播养殖关键'],['育肥',0.35,'利用天然饵料促进生长','监测藻类浓度'],['日常检查',0.60,'检查生长和存活率清除敌害','定期翻松底质'],['采收上市',1,'达到规格采收','选择适宜潮汐时间']]],
    mussel:[180,8,22,[['播苗',0,'选择健康贻贝苗均匀播养','贻贝滤食性筏式养殖'],['筏式附着',0.08,'检查附着绳情况调整密度','贻贝筏式附着生长'],['海上育肥',0.30,'利用天然浮游饵料促进生长','监测海况变化'],['日常管理',0.50,'检查生长和脱落情况','定期清理附着物'],['采收上市',1,'达到规格采收','选择适宜潮汐时间']]],
    blood_clam:[180,10,28,[['播苗',0,'选择健康泥蚶苗均匀播养','泥蚶滤食性底播养殖'],['底质管理',0.15,'保持泥质底质适宜','底播养殖关键'],['育肥',0.35,'利用天然饵料促进生长','监测藻类浓度'],['日常检查',0.60,'检查生长和存活率清除敌害','定期翻松底质'],['采收上市',1,'达到规格采收','选择适宜潮汐时间']]],
    ark_clam:[180,10,25,[['播苗',0,'选择健康毛蚶苗均匀播养','毛蚶滤食性底播养殖'],['底质管理',0.15,'保持沙泥底质适宜','底播养殖关键'],['育肥',0.35,'利用天然饵料促进生长','监测藻类浓度'],['日常检查',0.60,'检查生长和存活率清除敌害','定期翻松底质'],['采收上市',1,'达到规格采收','选择适宜潮汐时间']]],
    sea_cucumber:[270,10,18,[['放苗',0,'选择健康参苗投放附着基','海参适低温生长慢'],['投喂',0.06,'投喂配合饲料和海藻粉','日投喂量1-2%'],['夏眠管理',0.33,'水温升高进入夏眠停止投喂','保持环境安静阴暗'],['恢复摄食',0.56,'水温下降后恢复摄食','逐步增加投喂量'],['育肥',0.74,'加强营养促进增重','注意水质变化'],['采收上市',1,'达到规格采收','选择低温季节']]],
    soft_shell_turtle:[240,25,30,[['放苗',0,'选择健康稚鳖消毒后放养','中华鳖变温动物需恒温'],['投喂',0.03,'投喂高蛋白饲料日投喂量2-4%','定时定点定量'],['恒温管理',0.13,'保持水温28-30℃最佳生长温度','恒温是关键'],['越冬准备',0.38,'水温下降前加强育肥','越冬前停食2-3天'],['越冬管理',0.50,'保持水温稳定减少干扰','定期检查存活率'],['出池上市',1,'达到规格后出池','选择适宜天气']]],
    bullfrog:[120,20,28,[['放苗',0,'选择健康蝌蚪或幼蛙消毒放养','牛蛙变态期需高蛋白'],['投喂',0.04,'投喂高蛋白饲料日投喂量5-8%','变态前加大投喂'],['变态期管理',0.25,'蝌蚪变态为幼蛙注意营养充足','变态是关键期'],['日常管理',0.50,'定期换水保持水质清洁','注意红腿病防治'],['育肥',0.75,'强化投喂促进快速生长','蛋白含量35%以上'],['起捕上市',1,'达到规格后起捕','选择适宜天气']]],
    snail:[120,10,28,[['放苗',0,'选择健康田螺苗均匀放养','田螺杂食性易养殖'],['投喂菜叶',0.10,'投喂菜叶和配合饲料','少量投喂'],['日常管理',0.30,'定期换水保持水质清洁','田螺耐低氧'],['育肥',0.60,'加强营养促进生长','投喂量适当增加'],['采收上市',1,'达到规格采收','选择适宜时间']]],
    kelp:[150,5,15,[['夹苗',0,'选择健康种藻夹苗下海','海带靠光合作用生长'],['海上培育',0.20,'定期检查生长调整水层深度','注意海况变化'],['平养管理',0.40,'平养促进受光均匀生长','定期清洗藻体'],['成熟期',0.80,'藻体增厚宽度达标准备收割','监测水温变化'],['收割上市',1,'达到规格收割','选择适宜天气']]]
  };

  function findSpeciesInfo(id) {
    for (var i = 0; i < SPECIES_50.length; i++) {
      if (SPECIES_50[i][0] === id) return { id: SPECIES_50[i][0], name: SPECIES_50[i][1], category: SPECIES_50[i][2] };
    }
    return { id: id, name: id, category: '淡水鱼' };
  }

  function addDays(dateStr, days) {
    var d = new Date(dateStr + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }

  function lastYearDate(dateStr) {
    var p = dateStr.split('-');
    return (parseInt(p[0], 10) - 1) + '-' + p[1] + '-' + p[2];
  }

  function fetchOsmWeather(baseUrl, lat, lon, dates) {
    if (!dates || dates.length === 0) return Promise.resolve({});
    var sorted = dates.slice().sort();
    var url = baseUrl + '?latitude=' + lat + '&longitude=' + lon
      + '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum'
      + '&start_date=' + sorted[0] + '&end_date=' + sorted[sorted.length - 1]
      + '&timezone=Asia/Shanghai';
    return fetch(url).then(function (r) { return r.json(); }).then(function (d) {
      var map = {};
      if (d && d.daily && d.daily.time) {
        for (var i = 0; i < d.daily.time.length; i++) {
          map[d.daily.time[i]] = {
            max: d.daily.temperature_2m_max[i],
            min: d.daily.temperature_2m_min[i],
            rain: d.daily.precipitation_sum[i]
          };
        }
      }
      return map;
    }).catch(function () { return {}; });
  }

  function generateGenericTimeline(speciesId, stockDate, lat, lon) {
    var info = findSpeciesInfo(speciesId);
    var raw = SS[speciesId] || [150,15,30,[
      ['放苗',0,'选择健康苗种消毒放养','注意水温差'],
      ['投喂',0.1,'投喂配合饲料','根据水温调整'],
      ['水质管理',0.3,'保持水质良好','溶氧充足'],
      ['起捕上市',1,'达到规格起捕','选择适宜天气']
    ]];
    var cycle = raw[0], tMin = raw[1], tMax = raw[2], stages = raw[3];
    var nodes = stages.map(function (s, i) {
      var day = Math.round(cycle * s[1]);
      var isStock = i === 0;
      return {
        nodeSeq: i + 1,
        title: s[0],
        date: addDays(stockDate, day),
        dayOffset: day,
        opType: isStock ? 'stock' : 'care',
        detail: s[2],
        source: s[3] || '',  // 生成目录第 4 位是出处，不是建议；建议由天气逻辑再填
        advice: '',
        status: 'unknown',
        tempC: null
      };
    });
    var baseData = {
      species: info.name,
      stockDate: stockDate,
      stockUnit: '苗种',
      waterTempMin: tMin,
      waterTempMax: tMax,
      tips: '本时间线按' + info.name + '品种特性生成，仅供参考。实际养殖请根据当地气候调整。',
      nodes: nodes,
      tempBasis: 'air',
      tempNote: '适宜水温' + tMin + '-' + tMax + '℃，养殖周期约' + cycle + '天。未接水温传感器时用气温近似判定。'
    };

    if (lat == null || lon == null) {
      nodes.forEach(function (n) { n.status = 'ok'; });
      return Promise.resolve(baseData);
    }

    var allDates = nodes.map(function (n) { return n.date; });
    return fetchOsmWeather('https://api.open-meteo.com/v1/forecast', lat, lon, allDates)
      .then(function (forecastMap) {
        var missing = allDates.filter(function (d) { return !forecastMap[d]; }).map(lastYearDate);
        if (missing.length === 0) return { forecast: forecastMap, archive: {} };
        return fetchOsmWeather('https://archive-api.open-meteo.com/v1/archive', lat, lon, missing)
          .then(function (archiveMap) { return { forecast: forecastMap, archive: archiveMap }; });
      })
      .then(function (maps) {
        nodes.forEach(function (n) {
          var w = maps.forecast[n.date];
          var fromNormal = false;
          if (!w) {
            var ly = lastYearDate(n.date);
            w = maps.archive[ly];
            fromNormal = w != null;
          }
          if (w) {
            var temp = Math.round((w.max + w.min) / 2 * 10) / 10;
            n.tempC = temp;
            if (temp < tMin) {
              n.status = 'caution';
              n.advice = '气温 ' + temp + '℃ 低于适宜区间（' + tMin + '~' + tMax + '℃），建议推迟或加深水位';
            } else if (temp > tMax) {
              n.status = 'caution';
              n.advice = '气温 ' + temp + '℃ 高于适宜区间（' + tMin + '~' + tMax + '℃），注意增氧与降温';
            } else {
              n.status = 'ok';
              n.advice = '气温 ' + temp + '℃ 在适宜区间（' + tMin + '~' + tMax + '℃）内';
            }
            if (w.rain >= 20) {
              n.advice += '；当日降雨约 ' + Math.round(w.rain) + 'mm，注意防溢流与水质突变';
            }
            if (fromNormal) {
              n.advice = '常年同期参考：' + n.advice + '（非预报，按去年同日天气估算）';
            }
          } else {
            n.status = 'unknown';
            n.advice = '无天气数据，按经验安排';
          }
        });
        baseData.weatherStatus = 'ok';
        return baseData;
      });
  }

  function render(data, verdict) {
    result.innerHTML = '';

    var head = document.createElement('div');
    head.className = 'industry-head';
    var title = document.createElement('div');
    title.className = 'industry-head-title';
    title.textContent = data.species + ' · 生产日历';
    var meta = document.createElement('div');
    meta.className = 'industry-head-meta';
    meta.textContent = '放养 ' + data.stockDate + ' · ' + (data.stockUnit || '')
      + ' · 适宜水温 ' + data.waterTempMin + '~' + data.waterTempMax + '℃';
    head.appendChild(title);
    head.appendChild(meta);
    if (verdict) {
      var fit = document.createElement('div');
      fit.className = 'industry-fit';
      fit.textContent = '塘口适配：' + (verdict.verdict || '—')
        + (verdict.applicable ? '（' + (verdict.score || 0) + ' 分，盐度 '
          + (verdict.salinityPpt != null ? verdict.salinityPpt + '‰' : '未提供') + '）' : '');
      head.appendChild(fit);
    }
    result.appendChild(head);

    if (data.tips) {
      var tip = document.createElement('p');
      tip.className = 'industry-tip';
      tip.textContent = '养殖要点：' + data.tips;
      result.appendChild(tip);
    }

    var list = document.createElement('div');
    list.className = 'industry-nodes';
    (data.nodes || []).forEach(function (n) {
      var card = document.createElement('div');
      card.className = 'industry-node status-' + (n.status || 'unknown');

      var dot = document.createElement('span');
      dot.className = 'industry-dot';
      card.appendChild(dot);

      var body = document.createElement('div');
      body.className = 'industry-node-body';

      var top = document.createElement('div');
      top.className = 'industry-node-top';
      var name = document.createElement('span');
      name.className = 'name';
      name.textContent = n.title || '';
      var date = document.createElement('span');
      date.className = 'date';
      date.textContent = n.date + '（第 ' + n.dayOffset + ' 天）';
      top.appendChild(name);
      top.appendChild(date);
      body.appendChild(top);

      var detail = document.createElement('p');
      detail.className = 'industry-detail';
      detail.textContent = n.detail || '';
      body.appendChild(detail);

      var badge = document.createElement('span');
      badge.className = 'industry-badge';
      badge.textContent = statusLabel(n.status);
      var advice = document.createElement('p');
      advice.className = 'industry-advice';
      advice.textContent = n.advice || '';
      body.appendChild(badge);
      body.appendChild(advice);

      card.appendChild(body);
      list.appendChild(card);
    });
    result.appendChild(list);

    var note = document.createElement('p');
    note.className = 'industry-note';
    note.textContent = data.tempNote || '';
    result.appendChild(note);
  }

  function load() {
    var id = speciesSel.value;
    if (!id) return;
    var stock = dateInput.value || todayISO();
    var loc = locInput.value.trim();
    if (!loc && !fixedLL) {
      showLocHint('请填写塘口所在地，或定位、地图标点、选择关联地块');
      result.innerHTML = '<div class="industry-empty">地点未填写，本次没有生成生产日历</div>';
      locInput.focus();
      return;
    }
    result.innerHTML = '<div class="industry-empty">正在核对塘口条件…</div>';
    checkSuitability(id).then(function (verdict) {
      if (verdict && verdict.applicable === false) {
        renderUnsuitable(verdict);
        return;
      }
      result.innerHTML = '<div class="industry-empty">正在确定塘口位置…</div>';
      coordsOf(loc).then(function (c) {
        requestTimeline(id, stock, c, verdict);
      }).catch(function (err) {
        showLocHint(err.message || '地点未能确认');
        result.innerHTML = '<div class="industry-empty">地点未能确认，本次没有生成生产日历</div>';
      });
    });
  }

  function checkSuitability(id) {
    var wt = waterSel ? waterSel.value : '';
    var sal = salinityInput && salinityInput.value !== '' ? salinityInput.value : '';
    var url = API_AQUA + '/site-evaluate?species=' + encodeURIComponent(id)
      + '&waterType=' + encodeURIComponent(wt)
      + (sal !== '' ? '&salinityPpt=' + encodeURIComponent(sal) : '');
    return fetch(url, { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (b) { return b && b.data ? b.data : null; })
      .catch(function () { return null; });
  }

  function renderUnsuitable(v) {
    result.innerHTML = '';
    var card = document.createElement('div');
    card.className = 'industry-verdict';

    var head = document.createElement('div');
    head.className = 'industry-verdict-head';
    head.innerHTML = '<span class="industry-verdict-badge">不适用</span>'
      + '<strong>' + (v.species || '') + '</strong>'
      + '<span class="industry-verdict-type">需要 ' + (v.waterTypeLabel || '—')
      + '，当前 ' + (v.siteWaterTypeLabel || '—') + '</span>';
    card.appendChild(head);

    (v.failures || []).forEach(function (f) {
      var row = document.createElement('p');
      row.className = 'industry-verdict-why';
      row.textContent = f.message;
      card.appendChild(row);
      if (f.fix) {
        var fix = document.createElement('p');
        fix.className = 'industry-verdict-fix';
        fix.textContent = '怎么办：' + f.fix;
        card.appendChild(fix);
      }
    });

    if (v.advice) {
      var advice = document.createElement('p');
      advice.className = 'industry-verdict-advice';
      advice.textContent = v.advice;
      card.appendChild(advice);
    }

    var hint = document.createElement('p');
    hint.className = 'industry-note';
    hint.textContent = '判定依据：品种适宜盐度 ' + ((v.salinityRange || []).join('~'))
      + '‰，塘口约 ' + (v.salinityPpt != null ? v.salinityPpt + '‰' : '未提供')
      + '；盐度不符属于硬约束，不参与打分。';
    card.appendChild(hint);
    result.appendChild(card);
  }

  function requestTimeline(id, stock, c, verdict) {
    result.innerHTML = '<div class="industry-empty">正在生成生产日历…</div>';

    var xhr = new XMLHttpRequest();
    xhr.open('GET', API + '/timeline?species=' + encodeURIComponent(id)
      + '&stockDate=' + encodeURIComponent(stock)
      + '&lat=' + c[0] + '&lon=' + c[1], true);
    xhr.timeout = 15000;
    xhr.onload = function () {
      try {
        var body = JSON.parse(xhr.responseText);
        if (body.code === '0' && body.data) { render(body.data, verdict); return; }
        generateGenericTimeline(id, stock, c[0], c[1]).then(render);
      } catch (e) {
        generateGenericTimeline(id, stock, c[0], c[1]).then(render);
      }
    };
    xhr.onerror = xhr.ontimeout = function () {
      generateGenericTimeline(id, stock, c[0], c[1]).then(render);
    };
    xhr.send();
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    load();
  });

  speciesSel.addEventListener('change', function () {
    var id = speciesSel.value;
    for (var i = 0; i < currentSpecies.length; i++) {
      if (currentSpecies[i].id === id) { showIntro(currentSpecies[i]); return; }
    }
  });

  dateInput.value = todayISO();
  loadSpecies();
})();

/* ==== assets/js/recommend.js ==== */

(function () {
  var API = '/api/recommend';
  var GEO = '/api/geo/search';
  var geoSeq = 0;
  var recommendSeq = 0;
  var MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];

  var DEFAULT_LAT = (window.AgriDefaults||{}).lat || 35.07;
  var DEFAULT_LON = (window.AgriDefaults||{}).lon || 116.31;
  var DEFAULT_NAME = '山东济宁（默认）';

  var form, monthSel, locInput, latInput, lonInput, locBtn, resolveBtn, mapBtn;
  var locStatus, resultBox, plotSel;

  var locState = { lat: null, lon: null, name: '', source: '' };

  function init() {
    form = document.getElementById('recommend-form');
    monthSel = document.getElementById('recommend-month');
    locInput = document.getElementById('recommend-location');
    latInput = document.getElementById('recommend-lat');
    lonInput = document.getElementById('recommend-lon');
    locBtn = document.getElementById('recommend-loc-btn');
    resolveBtn = document.getElementById('recommend-resolve-btn');
    mapBtn = document.getElementById('recommend-map-btn');
    locStatus = document.getElementById('recommend-loc-status');
    resultBox = document.getElementById('recommend-result');
    plotSel = document.getElementById('recommend-plot');
    if (!form || !monthSel || !resultBox) return;

    fillMonths();
    fillPlots();
    form.addEventListener('submit', onSubmit);
    if (locBtn) locBtn.addEventListener('click', autoLocate);
    if (mapBtn) mapBtn.addEventListener('click', pickOnMap);
    if (resolveBtn) resolveBtn.addEventListener('click', function () { resolveLocation(true); });
    if (locInput) {
      locInput.addEventListener('blur', function () { resolveLocation(false); });
      locInput.addEventListener('input', function () {
        if (locState.name && locInput.value.trim() !== locState.name) {
          locState = { lat: null, lon: null, name: '', source: 'default' };
          latInput.value = '';
          lonInput.value = '';
          setStatus('地点已修改，将重新解析', 'warn');
        }
      });
    }
    window.addEventListener('agritime:module-changed', function (e) {
      var m = e && e.detail && e.detail.module;
      if (m === 'recommend') fillPlots();
    });
    showHint();
  }

  function fillMonths() {
    monthSel.innerHTML = '<option value="">请选择月份</option>';
    MONTHS.forEach(function (label, i) {
      var opt = document.createElement('option');
      opt.value = String(i + 1);
      opt.textContent = label;
      monthSel.appendChild(opt);
    });
  }

  function fillPlots() {
    if (!plotSel || !window.MyPlotsStore) return;
    var plots = [];
    try { plots = window.MyPlotsStore.list() || []; } catch (e) { plots = []; }
    if (!plots.length) {
      plotSel.disabled = true;
      plotSel.innerHTML = '<option value="">还没有地块（去「我的地块」框一块）</option>';
      return;
    }
    plotSel.disabled = false;
    var keep = plotSel.value;
    plotSel.innerHTML = '<option value="">不关联地块</option>';
    plots.forEach(function (p) {
      var opt = document.createElement('option');
      opt.value = p.plotId;
      var hasAnalysis = p.analysis && p.analysis.suitableCrops && p.analysis.suitableCrops.length;
      opt.textContent = (p.name || '未命名地块') + (hasAnalysis ? '' : '（需先做地块分析）');
      plotSel.appendChild(opt);
    });
    if (keep) plotSel.value = keep;
  }

  function setStatus(text, level) {
    if (!locStatus) return;
    locStatus.textContent = text;
    locStatus.className = 'recommend-loc-status' + (level ? ' is-' + level : '');
  }

  function autoLocate() {
    if (!window.LocationPicker || !window.LocationPicker.getCurrentLocation) {
      setStatus('定位组件不可用，请手动输入地点', 'warn');
      return;
    }
    setStatus('定位中…');
    window.LocationPicker.getCurrentLocation().then(function (loc) {
      if (loc && window.LocationPicker.validateLatLon && window.LocationPicker.validateLatLon(loc.lat, loc.lon)) {
        locState = { lat: loc.lat, lon: loc.lon, name: loc.name || '当前位置', source: 'locate' };
        latInput.value = loc.lat.toFixed(4);
        lonInput.value = loc.lon.toFixed(4);
        locInput.value = locState.name;
        setStatus(loc.source === 'ip'
          ? '已按网络位置定位到城市，精度有限；可点地图选更准确的地点'
          : '已使用当前位置：' + locState.name, 'ok');
      } else {
        setStatus('定位失败，请手动填写地点后点「解析地点」', 'error');
      }
    }).catch(function () {
      setStatus('定位失败，请手动填写地点后点「解析地点」', 'error');
    });
  }

  function pickOnMap() {
    if (!window.LocationPicker || !window.LocationPicker.open) {
      setStatus('地图组件未加载，请刷新页面重试', 'warn');
      return;
    }
    window.LocationPicker.open(function (res) {
      if (!res || res.lat == null) return;
      locState = { lat: res.lat, lon: res.lon, name: res.name || '地图选点', source: 'map' };
      latInput.value = res.lat.toFixed(4);
      lonInput.value = res.lon.toFixed(4);
      locInput.value = locState.name;
      setStatus('已在地图上标点（' + res.lat.toFixed(4) + ', ' + res.lon.toFixed(4) + '）', 'ok');
    }, { target: 'recommend-location' });
  }

  var PROVINCES = ['河北', '山西', '辽宁', '吉林', '黑龙江', '江苏', '浙江', '安徽', '福建', '江西',
    '山东', '河南', '湖北', '湖南', '广东', '广西', '海南', '四川', '贵州', '云南', '西藏',
    '陕西', '甘肃', '青海', '宁夏', '新疆', '内蒙古', '北京', '天津', '上海', '重庆'];

  function stripRegion(q) {
    var s = q.trim();
    PROVINCES.forEach(function (p) {
      if (s.indexOf(p) === 0 && s.length > p.length) {
        s = s.slice(p.length).replace(/^(省|市|自治区|壮族自治区|回族自治区|维吾尔自治区)/, '');
      }
    });
    return s.replace(/(市|地区|自治州|盟|区|县)$/, '') || q;
  }

  function pickBest(items, q) {
    if (!items || !items.length) return null;
    var scored = items.map(function (it) {
      var t = (it.title || '').trim();
      var sc = 0;
      if (t === q) sc = 100;
      else if (t.indexOf(q) === 0) sc = 85;
      else if (q.indexOf(t) === 0) sc = 80;
      else if (t.indexOf(q) >= 0) sc = 70;
      else if (q.indexOf(t.replace(/(市|区|县)$/, '')) >= 0) sc = 65;
      else sc = 40;
      var over = Math.max(0, t.length - q.length);
      sc -= Math.min(25, over * 3);
      return { item: it, score: sc };
    });
    scored.sort(function (a, b) { return b.score - a.score; });
    return scored[0].item;
  }

  function searchGeo(q) {
    return fetch(GEO + '?q=' + encodeURIComponent(q)).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) {
      return (d && d.data && d.data.items) || [];
    });
  }

  function geocode(text) {
    var q = text.trim();
    return searchGeo(q).then(function (items) {
      var best = pickBest(items, q);
      var short = stripRegion(q);
      if (short === q) return { hit: best, name: q };
      return searchGeo(short).then(function (items2) {
        var best2 = pickBest(items2, short);
        if (!best2) return { hit: best, name: q };
        if (!best) return { hit: best2, name: q };
        var better = best2.title === short || best2.title.length < best.title.length;
        return { hit: better ? best2 : best, name: q };
      }).catch(function () {
        return { hit: best, name: q };
      });
    });
  }

  function resolveLocation(loud) {
    var text = (locInput.value || '').trim();
    if (!text) {
      clearLoc('请选择地点或关联地块', 'warn');
      return;
    }
    if (locState.name === text && locState.lat != null) return; // 已经解析过

    var seq = ++geoSeq;
    setStatus('正在解析「' + text + '」…');
    geocode(text).then(function (res) {
      if (seq !== geoSeq) return;
      var hit = res.hit;
      if (!hit) {
        clearLoc('没能解析「' + text + '」，请改用市/县全称、地图标点或关联地块', 'error');
        return;
      }
      var lat = parseFloat(hit.lat);
      var lon = parseFloat(hit.lon);
      if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) {
        clearLoc('解析结果坐标异常，请重新选择地点', 'error');
        return;
      }
      locState = { lat: lat, lon: lon, name: res.name, source: 'geocode' };
      latInput.value = lat.toFixed(4);
      lonInput.value = lon.toFixed(4);
      setStatus('已解析「' + res.name + '」→ ' + lat.toFixed(2) + ', ' + lon.toFixed(2)
        + (hit.title && hit.title !== res.name ? '（' + hit.title + '）' : ''), 'ok');
      if (loud) showHint('地点已解析，可以获取推荐了');
    }).catch(function (err) {
      if (seq !== geoSeq) return;
      clearLoc('地点解析服务不可用（' + (err.message || '网络异常') + '），请稍后重试或使用地图标点', 'error');
    });
  }

  function clearLoc(text, level) {
    locState = { lat: null, lon: null, name: '', source: 'default' };
    latInput.value = '';
    lonInput.value = '';
    setStatus(text, level);
  }

  function plotContext() {
    if (!plotSel || !plotSel.value || !window.MyPlotsStore) {
      return { id: '', name: '', crops: '', top: [], lat: null, lon: null, location: '', type: '' };
    }
    var plot = null;
    try { plot = window.MyPlotsStore.getById(plotSel.value); } catch (e) { plot = null; }
    if (!plot) return { id: '', name: '', crops: '', top: [], lat: null, lon: null, location: '', type: '' };
    var top = (plot.analysis && plot.analysis.suitableCrops) || [];
    var crops = top.map(function (c) { return c.name + ':' + Math.round(c.score); }).join(',');
    return { id: plot.plotId, name: plot.name || '未命名地块', crops: crops, top: top,
      lat: plot.lat, lon: plot.lon, location: plot.location || plot.name || '', type: plot.type || '' };
  }

  function onSubmit(e) {
    e.preventDefault();
    var month = monthSel.value;
    if (!month) {
      showMessage('请先选择计划种植月份');
      monthSel.focus();
      return;
    }
    var plot = plotContext();
    var text = (locInput.value || '').trim();
    if (!text && plot.id && plot.lat != null && plot.lon != null) {
      locState = { lat: Number(plot.lat), lon: Number(plot.lon), name: plot.location, source: 'plot' };
      locInput.value = plot.location;
      latInput.value = Number(plot.lat).toFixed(4);
      lonInput.value = Number(plot.lon).toFixed(4);
      setStatus('已带入关联地块的位置', 'ok');
      text = plot.location;
    }
    if (!text && locState.lat == null) {
      setStatus('请选择地点或关联一个已有地块', 'error');
      showMessage('填写地点、使用当前位置、地图标点，或选择关联地块后再获取推荐');
      locInput.focus();
      return;
    }
    if (text && (locState.lat == null || locState.name !== text)) {
      var geoReq = ++geoSeq;
      setStatus('正在解析地点…');
      geocode(text).then(function (res) {
        if (geoReq !== geoSeq) return;
        if (!res.hit) {
          clearLoc('没能解析「' + text + '」，请改用市/县全称或地图标点', 'error');
          showMessage('地点未能确认，本次没有生成推荐');
          return;
        }
        var lat = parseFloat(res.hit.lat);
        var lon = parseFloat(res.hit.lon);
        if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) {
          clearLoc('解析结果坐标异常，请重新选择地点', 'error');
          return;
        }
        locState = { lat: lat, lon: lon, name: res.name, source: 'geocode' };
        latInput.value = lat.toFixed(4);
        lonInput.value = lon.toFixed(4);
        setStatus('已解析「' + res.name + '」→ ' + lat.toFixed(2) + ', ' + lon.toFixed(2), 'ok');
        doRequest(month);
      }).catch(function () {
        if (geoReq !== geoSeq) return;
        clearLoc('地点解析服务不可用，请稍后重试或使用地图标点', 'error');
        showMessage('地点未能确认，本次没有生成推荐');
      });
      return;
    }
    doRequest(month);
  }

  function doRequest(month) {
    var resolved = locState.lat != null && locState.lon != null;
    if (!resolved) {
      setStatus('请先确认地点或关联地块', 'error');
      return;
    }
    var lat = locState.lat;
    var lon = locState.lon;
    var plot = plotContext();

    var params = [
      'month=' + encodeURIComponent(month),
      'lat=' + encodeURIComponent(lat),
      'lon=' + encodeURIComponent(lon),
      'locationSource=' + encodeURIComponent(locState.source),
      'location=' + encodeURIComponent(locState.name)
    ];
    if (plot.crops) {
      params.push('plotCrops=' + encodeURIComponent(plot.crops));
      params.push('plotName=' + encodeURIComponent(plot.name));
    }

    if (window.UiState) {
      window.UiState.loading(resultBox, '正在综合节气、气候与市场数据…');
    } else {
      resultBox.innerHTML = '<div class="recommend-loading">正在综合节气、气候与市场数据…</div>';
    }
    var req = ++recommendSeq;
    window.Api.get(API + '?' + params.join('&'))
      .then(function (data) { if (req === recommendSeq) render(data, plot); })
      .catch(function (err) {
        if (req !== recommendSeq) return;
        var msg = err && err.name === 'AbortError' ? '请求超时，请稍后重试' : '获取推荐失败：' + (err.message || '网络异常');
        if (window.UiState) {
          window.UiState.error(resultBox, {
            text: msg,
            hint: '可能是网络不稳或服务繁忙，重试一次通常就好了。',
            onRetry: function () { doRequest(month); }
          });
        } else {
          showMessage(msg);
        }
      });
  }

  function showHint(text) {
    showMessage(text || '选择种植月份和地点，点「获取推荐」，这里会给出最适宜种植的作物');
  }

  function showMessage(text) {
    resultBox.innerHTML = '';
    var d = document.createElement('div');
    d.className = 'recommend-empty';
    d.textContent = text;
    resultBox.appendChild(d);
  }

  function render(data, plot) {
    resultBox.innerHTML = '';
    resultBox.appendChild(renderContext(data, plot));

    var list = data.recommendations || [];
    if (!list.length) {
      var empty = document.createElement('div');
      empty.className = 'recommend-empty';
      empty.textContent = '这个月份没有匹配的作物，换个月份或地点再试';
      resultBox.appendChild(empty);
      return;
    }
    list.forEach(function (r) { resultBox.appendChild(renderCard(r)); });

    var rejected = data.rejected || [];
    if (rejected.length) resultBox.appendChild(renderRejected(rejected));
  }

  function renderRejected(rejected) {
    var box = document.createElement('div');
    box.className = 'recommend-rejected';
    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'recommend-why-toggle';
    toggle.textContent = '不适合本地气候的作物（' + rejected.length + '）▾';
    var panel = document.createElement('div');
    panel.className = 'recommend-rejected-list';
    panel.hidden = true;
    rejected.forEach(function (r) {
      var row = document.createElement('div');
      row.className = 'recommend-rejected-row';
      var name = document.createElement('strong');
      name.textContent = r.name;
      var why = document.createElement('span');
      why.textContent = r.why || '不适合本地气候';
      row.appendChild(name);
      row.appendChild(why);
      panel.appendChild(row);
    });
    toggle.addEventListener('click', function () {
      panel.hidden = !panel.hidden;
      toggle.textContent = panel.hidden
        ? '不适合本地气候的作物（' + rejected.length + '）▾'
        : '不适合本地气候的作物（' + rejected.length + '）▴';
    });
    box.appendChild(toggle);
    box.appendChild(panel);
    return box;
  }

  function renderContext(data, plot) {
    var box = document.createElement('div');
    box.className = 'recommend-context';

    var loc = (data && data.location) || {};
    var locLine = document.createElement('div');
    locLine.className = 'recommend-context-line';
    if (loc.resolved) {
      locLine.textContent = '按地点「' + loc.name + '」（' + Number(loc.lat).toFixed(2) + ', '
        + Number(loc.lon).toFixed(2) + '）计算';
      locLine.classList.add('is-ok');
    } else {
      locLine.textContent = '未解析到地点，本次按默认地点（' + DEFAULT_LAT + ', ' + DEFAULT_LON + '）计算';
      locLine.classList.add('is-warn');
    }
    box.appendChild(locLine);

    if (String(data.fellBack) === 'true') {
      var fb = document.createElement('div');
      fb.className = 'recommend-context-line is-warn';
      fb.textContent = '没有匹配当地气候带的作物，以下按综合评分列出，仅供参考；请结合品种适应性确认后再种';
      box.appendChild(fb);
    }

    if (plot && plot.top && plot.top.length) {
      var plotLine = document.createElement('div');
      plotLine.className = 'recommend-context-line is-ok';
      plotLine.textContent = '已结合地块「' + plot.name + '」的适宜作物 Top' + plot.top.length
        + '（' + plot.top.slice(0, 3).map(function (c) { return c.name; }).join('、') + '…）';
      box.appendChild(plotLine);
    } else if (plot && plot.id) {
      var tip = document.createElement('div');
      tip.className = 'recommend-context-line is-warn';
      tip.textContent = '所选地块还没有空间分析结果，本次未参与计算；可到地块详情点「分析这块地」';
      box.appendChild(tip);
    }

    return box;
  }

  function renderCard(r) {
    var card = document.createElement('div');
    card.className = 'recommend-card';

    var head = document.createElement('div');
    head.className = 'recommend-card-head';
    head.innerHTML = '<span class="recommend-rank">' + r.rank + '</span>' +
      '<span class="recommend-name"></span>' +
      '<span class="recommend-score">' + Math.round((r.score || 0)) + '</span>';
    head.querySelector('.recommend-name').textContent = r.name;
    card.appendChild(head);

    var bar = document.createElement('div');
    bar.className = 'recommend-bar';
    var fill = document.createElement('div');
    fill.className = 'recommend-bar-fill';
    fill.style.width = Math.min(100, Math.round((r.score || 0))) + '%';
    bar.appendChild(fill);
    card.appendChild(bar);

    var tags = document.createElement('div');
    tags.className = 'recommend-tags';
    var monthMatch = r.monthMatch === true || String(r.monthMatch) === 'true';
    var climateMatch = r.climateMatch === true || String(r.climateMatch) === 'true';
    tags.appendChild(tag(monthMatch ? '本月适播' : '临近月份', monthMatch));
    tags.appendChild(tag(climateMatch ? '气候匹配' : '气候一般', climateMatch));
    if (r.market && r.market !== '') tags.appendChild(tag('市场需求 ' + r.market, false));
    if (r.plotMatch === true || String(r.plotMatch) === 'true') tags.appendChild(tag('匹配所选地块', true));
    card.appendChild(tags);

    if (r.reason) {
      var reason = document.createElement('p');
      reason.className = 'recommend-reason';
      reason.textContent = r.reason;
      card.appendChild(reason);
    }

    if (r.reasons && r.reasons.length) {
      var toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'recommend-why-toggle';
      toggle.textContent = '为什么推荐它 ▾';
      var panel = document.createElement('div');
      panel.className = 'recommend-why';
      panel.hidden = true;

      r.reasons.forEach(function (rs) {
        var row = document.createElement('div');
        row.className = 'recommend-why-row' + (rs.points > 0 ? ' is-hit' : '');
        var lb = document.createElement('strong');
        lb.textContent = rs.label;
        var dt = document.createElement('span');
        dt.textContent = rs.detail;
        var pt = document.createElement('b');
        pt.textContent = rs.points > 0 ? '+' + rs.points : '0';
        row.appendChild(lb);
        row.appendChild(dt);
        row.appendChild(pt);
        panel.appendChild(row);
      });

      toggle.addEventListener('click', function () {
        panel.hidden = !panel.hidden;
        toggle.textContent = panel.hidden ? '为什么推荐它 ▾' : '收起依据 ▴';
      });
      card.appendChild(toggle);
      card.appendChild(panel);
    }

    if (r.sowMonths && r.sowMonths.length) {
      var sm = document.createElement('div');
      sm.className = 'recommend-sow-months';
      sm.textContent = '适宜播种：' + r.sowMonths.map(function (m) { return m + '月'; }).join('、');
      card.appendChild(sm);
    }

    var foot = document.createElement('div');
    foot.className = 'recommend-foot';
    if (r.cropId && r.cropId !== '') {
      var go = document.createElement('button');
      go.type = 'button';
      go.className = 'btn btn-primary recommend-go';
      go.textContent = '进入农事日历 →';
      go.addEventListener('click', function () { goCalendar(r); });
      foot.appendChild(go);
    } else {
      var note = document.createElement('span');
      note.className = 'recommend-nocal';
      note.textContent = '该作物暂未接入农事日历';
      foot.appendChild(note);
    }
    card.appendChild(foot);

    return card;
  }

  function tag(text, active) {
    var s = document.createElement('span');
    s.className = 'recommend-tag' + (active ? ' recommend-tag--on' : '');
    s.textContent = text;
    return s;
  }

  function goCalendar(r) {
    var resolved = locState.lat != null && locState.lon != null;
    if (resolved) window.__markerLatLon = { lat: locState.lat, lon: locState.lon, src: locState.source === 'map' ? 'map' : 'locate' };
    var plot = plotContext();

    if (window.Sidebar && window.Sidebar.switchModule) window.Sidebar.switchModule('calendar');
    var cropInput = document.getElementById('crop');
    if (cropInput) {
      cropInput.value = r.name;
      cropInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    var locField = document.getElementById('location');
    if (locField && resolved && locState.name) {
      locField.value = locState.name;
      locField.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (plot.id) {
      window.__timelinePlotId = plot.id;
      var homePlot = document.getElementById('plot-select');
      if (homePlot) {
        homePlot.value = plot.id;
        homePlot.dispatchEvent(new Event('change', { bubbles: true }));
      }
      var homeType = document.getElementById('plot-type-select');
      if (homeType && plot.type) homeType.value = plot.type;
    }
  }

  if (typeof window !== 'undefined') {
    window.Recommend = { init: init, refreshPlots: fillPlots };
    if (document.readyState !== 'loading') { init(); }
    else { document.addEventListener('DOMContentLoaded', init); }
  }
})();

/* ==== assets/js/auth-guard.js ==== */

(function () {
  'use strict';
  if (location.protocol === 'file:') return;
  var guest = false;
  try {
    guest = new URLSearchParams(location.search).get('guest') === '1' || localStorage.getItem('agritime.guest') === '1';
    if (new URLSearchParams(location.search).get('guest') === '1') localStorage.setItem('agritime.guest', '1');
  } catch (e) { guest = new URLSearchParams(location.search).get('guest') === '1'; }
  fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' })
    .then(function (r) {
      if (r.status === 401 && !guest) {
        location.replace('./auth.html?next=' + encodeURIComponent('./index.html'));
      }
      return r.ok ? r.json() : null;
    })
    .then(function (data) {
      if (data && data.data && data.data.user) document.body.setAttribute('data-auth', 'signed-in');
      else if (guest) document.body.setAttribute('data-auth', 'guest');
    })
    .catch(function () { document.body.setAttribute('data-auth', guest ? 'guest' : 'offline'); });
})();

/* ==== assets/js/service.js ==== */

(function () {
  var API = '/api/support';
  var STATUS_LABEL = {
    open: '待处理',
    processing: '处理中',
    resolved: '已解决',
    replied: '处理中',   // V4 旧值
    closed: '已解决'     // V4 旧值
  };

  var pane, listBox, detailBox, form, backBtn, newBtn;
  var tabsEl, toolbarEl, unreadEl, pagerEl, pageInfoEl, prevBtn, nextBtn;
  var state = {
    status: 'all',
    page: 1,
    pageSize: 8,
    total: 0,
    totalPages: 1,
    unread: 0,
    anonymous: false,
    seq: 0
  };

  function init() {
    pane = document.getElementById('service-pane');
    listBox = document.getElementById('service-list');
    detailBox = document.getElementById('service-detail');
    form = document.getElementById('service-form');
    backBtn = document.getElementById('service-back-btn');
    newBtn = document.getElementById('service-new-btn');
    tabsEl = document.getElementById('service-tabs');
    toolbarEl = document.getElementById('service-toolbar');
    unreadEl = document.getElementById('service-unread');
    pagerEl = document.getElementById('service-pager');
    pageInfoEl = document.getElementById('service-page-info');
    prevBtn = document.getElementById('service-prev');
    nextBtn = document.getElementById('service-next');
    if (!pane || !listBox || !form) return;

    newBtn.addEventListener('click', showForm);
    backBtn.addEventListener('click', function () { loadTickets(1, state.status); });
    form.addEventListener('submit', onSubmit);

    if (tabsEl) {
      tabsEl.addEventListener('click', function (ev) {
        var btn = ev.target.closest ? ev.target.closest('.service-tab') : null;
        if (!btn) return;
        var status = btn.getAttribute('data-status') || 'all';
        if (status === state.status) return;
        loadTickets(1, status);
      });
    }
    if (prevBtn) prevBtn.addEventListener('click', function () { if (state.page > 1) loadTickets(state.page - 1); });
    if (nextBtn) nextBtn.addEventListener('click', function () { if (state.page < state.totalPages) loadTickets(state.page + 1); });

    var nav = document.getElementById('sidebar-nav');
    if (nav && window.MutationObserver) {
      new MutationObserver(function () { updateSidebarBadge(state.unread); })
        .observe(nav, { childList: true });
    }

    loadTickets(1, 'all');
  }

  function loadTickets(page, status) {
    if (typeof page === 'number') state.page = page;
    if (status) state.status = status;
    showListLoading();

    var url = API + '/tickets?status=' + encodeURIComponent(state.status)
      + '&page=' + state.page + '&pageSize=' + state.pageSize;
    var req = ++state.seq;

    get(url)
      .then(function (body) {
        if (req !== state.seq) return;
        var d = body.data;
        if (Array.isArray(d)) {
          d = {
            items: d, total: d.length, page: 1, pageSize: d.length || state.pageSize,
            totalPages: 1, unreadCount: 0, anonymous: false,
            statusCounts: { all: d.length, open: 0, processing: 0, resolved: 0 }
          };
        }
        d = d || {};
        state.anonymous = !!d.anonymous;
        state.total = Number(d.total) || 0;
        state.totalPages = Number(d.totalPages) || 1;
        state.page = Number(d.page) || 1;
        state.unread = Number(d.unreadCount) || 0;
        updateTabs(d.statusCounts, state.unread);
        updateSidebarBadge(state.unread);

        var items = Array.isArray(d.items) ? d.items : [];
        if (!items.length) {
          if (state.anonymous) { loadAnonymousMine(); return; }
          renderEmpty();
          return;
        }
        renderList(items);
      })
      .catch(function (e) {
        if (req !== state.seq) return;
        if (window.UiState) {
          window.UiState.error(listBox, {
            text: '工单加载失败：' + (e.message || '网络异常'),
            hint: '已经提交的工单不会丢，网络恢复后点下面重新加载。',
            onRetry: loadTickets
          });
        } else {
          listBox.innerHTML = '<div class="service-empty">加载失败：' + e.message + '</div>';
        }
      });
  }

  function showListLoading() {
    if (toolbarEl) toolbarEl.hidden = false;
    if (pagerEl) pagerEl.hidden = true;
    listBox.style.display = 'block';
  }

  function renderList(items) {
    listBox.innerHTML = '';
    items.forEach(function (t) { listBox.appendChild(renderTicketItem(t)); });
    renderPager();
  }

  function renderEmpty() {
    if (state.status === 'all') {
      if (window.UiState) {
        window.UiState.empty(listBox, {
          icon: '💬',
          text: '还没有咨询记录。',
          actionText: '提第一个问题',
          onAction: function () { if (newBtn) newBtn.click(); }
        });
      } else {
        listBox.innerHTML = '<div class="service-empty">还没有咨询记录，点「新建咨询」提第一个问题</div>';
      }
    } else if (window.UiState) {
      window.UiState.empty(listBox, {
        icon: '💬',
        text: '这个状态下没有工单。',
        actionText: '看全部工单',
        onAction: function () { loadTickets(1, 'all'); }
      });
    } else {
      listBox.innerHTML = '<div class="service-empty">这个状态下没有工单</div>';
    }
    renderPager();
  }

  function loadAnonymousMine() {
    var mine = myIds();
    if (!mine.length) { renderEmpty(); return; }
    Promise.all(mine.map(function (id) {
      return get(API + '/ticket?id=' + encodeURIComponent(id) + '&markRead=0').then(function (d) {
        return d.data;
      }).catch(function () { return null; });
    })).then(function (rows) {
      var valid = rows.filter(Boolean).map(function (t) {
        t.replyCount = (t.replies || []).length;
        return t;
      });
      if (!valid.length) { renderEmpty(); return; }
      if (toolbarEl) toolbarEl.hidden = true;
      if (pagerEl) pagerEl.hidden = true;
      renderList(valid);
    });
  }

  function renderTicketItem(t) {
    var item = document.createElement('div');
    item.className = 'service-item' + (t.unread ? ' service-item--unread' : '');
    item.innerHTML =
      '<div class="service-item-head">' +
      '<span class="service-unread-dot" aria-label="未读"></span>' +
      '<span class="service-item-subject"></span>' +
      '<span class="service-item-status service-status--' + (t.status || 'open') + '">'
      + statusLabel(t.status) + '</span>' +
      '</div>' +
      '<div class="service-item-meta"></div>';
    if (!t.unread) {
      var dot = item.querySelector('.service-unread-dot');
      if (dot) dot.remove();
    }
    item.querySelector('.service-item-subject').textContent = t.subject;
    var meta = (t.category || '其他') + ' · ' + (t.createdAt || '') + ' · ' + (t.replyCount || 0) + ' 条回复';
    if (t.lastReplyAt) meta += ' · 最后回复 ' + t.lastReplyAt;
    item.querySelector('.service-item-meta').textContent = meta;
    item.addEventListener('click', function () { openDetail(t.id); });
    return item;
  }

  function renderPager() {
    if (!pagerEl) return;
    pagerEl.hidden = state.anonymous || state.totalPages <= 1;
    if (pageInfoEl) {
      pageInfoEl.textContent = '第 ' + state.page + ' / ' + state.totalPages + ' 页 · 共 ' + state.total + ' 条';
    }
    if (prevBtn) prevBtn.disabled = state.page <= 1;
    if (nextBtn) nextBtn.disabled = state.page >= state.totalPages;
  }

  function updateTabs(counts, unread) {
    if (tabsEl) {
      tabsEl.querySelectorAll('.service-tab').forEach(function (tab) {
        var key = tab.getAttribute('data-status');
        tab.classList.toggle('is-active', key === state.status);
        var badge = tab.querySelector('[data-count]');
        if (badge) badge.textContent = counts && counts[key] != null ? counts[key] : 0;
      });
    }
    if (unreadEl) {
      unreadEl.textContent = unread ? unread + ' 条未读' : '';
      unreadEl.hidden = !unread;
    }
  }

  function updateSidebarBadge(n) {
    var btn = document.querySelector('.sidebar-item[data-module="service"]');
    if (!btn) return;
    var badge = btn.querySelector('.service-sidebar-badge');
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'service-sidebar-badge';
      btn.appendChild(badge);
    }
    badge.textContent = n > 99 ? '99+' : String(n);
    badge.hidden = !n;
  }

  function statusLabel(status) {
    return STATUS_LABEL[status] || status || '待处理';
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function openDetail(id) {
    get(API + '/ticket?id=' + encodeURIComponent(id))
      .then(function (d) {
        renderDetail(d.data);
        syncUnread();
      })
      .catch(function (e) {
        if (window.UiState) {
          window.UiState.error(detailBox, {
            text: '工单详情加载失败：' + (e.message || '网络异常'),
            onRetry: function () { openDetail(id); }
          });
        } else {
          detailBox.innerHTML = '<div class="service-empty">加载失败：' + e.message + '</div>';
        }
      });
  }

  function renderDetail(t) {
    if (toolbarEl) toolbarEl.hidden = true;
    if (pagerEl) pagerEl.hidden = true;
    listBox.style.display = 'none';
    form.style.display = 'none';
    backBtn.style.display = 'inline-block';
    detailBox.style.display = 'block';
    detailBox.innerHTML = '';

    var head = document.createElement('div');
    head.className = 'service-detail-head';
    head.innerHTML = '<div class="service-detail-subject"></div>' +
      '<div class="service-detail-meta">' + esc(t.category || '') + ' · ' + esc(t.createdAt || '') + ' · ' +
      '<span class="service-item-status service-status--' + (t.status || 'open') + '">'
      + statusLabel(t.status) + '</span>' +
      '<span class="service-detail-last">' + (t.lastReplyAt ? '最后回复 ' + t.lastReplyAt : '暂无回复') + '</span>' +
      '</div>';
    head.querySelector('.service-detail-subject').textContent = t.subject;
    detailBox.appendChild(head);

    detailBox.appendChild(bubble(t.userName, t.content, t.createdAt, 'user'));

    var replies = t.replies || [];
    replies.forEach(function (r) {
      detailBox.appendChild(bubble(r.who, r.content, r.time, r.from === 'admin' ? 'admin' : 'user'));
    });

    if (t.status !== 'resolved' && t.status !== 'closed') {
      var replyBox = document.createElement('div');
      replyBox.className = 'service-reply-box';
      var ta = document.createElement('textarea');
      ta.id = 'service-reply-input';
      ta.placeholder = '继续追问…';
      ta.rows = 2;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-primary';
      btn.textContent = '发送';
      btn.addEventListener('click', function () {
        var content = ta.value.trim();
        if (!content) return;
        btn.disabled = true;
        btn.textContent = '发送中…';
        post(API + '/reply', { ticketId: t.id, content: content })
          .then(function (d) { btn.disabled = false; btn.textContent = '发送'; renderDetail(d.data); syncUnread(); })
          .catch(function (e) { btn.disabled = false; btn.textContent = '发送'; alert('发送失败：' + e.message); });
      });
      replyBox.appendChild(ta);
      replyBox.appendChild(btn);
      detailBox.appendChild(replyBox);
    } else {
      var done = document.createElement('p');
      done.className = 'service-resolved-tip';
      done.textContent = '这个工单已解决；如果还有问题，可以直接新建一条咨询。';
      detailBox.appendChild(done);
    }
  }

  function bubble(who, content, time, side) {
    var b = document.createElement('div');
    b.className = 'service-bubble service-bubble--' + side;
    var whoDiv = document.createElement('div');
    whoDiv.className = 'service-bubble-who';
    whoDiv.textContent = (who || '访客') + ' · ' + (time || '');
    var text = document.createElement('div');
    text.className = 'service-bubble-text';
    text.textContent = content;
    b.appendChild(whoDiv);
    b.appendChild(text);
    return b;
  }

  function syncUnread() {
    get(API + '/tickets?status=all&page=1&pageSize=1')
      .then(function (body) {
        var d = body.data || {};
        state.unread = Number(d.unreadCount) || 0;
        updateTabs(d.statusCounts, state.unread);
        updateSidebarBadge(state.unread);
      })
      .catch(function () { /* 角标刷新失败不影响主流程 */ });
  }

  function showForm() {
    if (toolbarEl) toolbarEl.hidden = true;
    if (pagerEl) pagerEl.hidden = true;
    listBox.style.display = 'none';
    detailBox.style.display = 'none';
    backBtn.style.display = 'inline-block';
    form.style.display = 'block';
    form.reset();
  }

  function showList() {
    form.style.display = 'none';
    detailBox.style.display = 'none';
    backBtn.style.display = 'none';
    listBox.style.display = 'block';
    if (toolbarEl) toolbarEl.hidden = false;
  }

  function onSubmit(e) {
    e.preventDefault();
    var subject = document.getElementById('service-subject').value.trim();
    var category = document.getElementById('service-category').value;
    var content = document.getElementById('service-content').value.trim();
    var userName = document.getElementById('service-user-name').value.trim();
    if (!subject || !content) { alert('请填写标题和描述'); return; }
    var submitBtn = e.target.querySelector('button[type=submit]');
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '提交中…'; }
    post(API + '/ticket', { subject: subject, category: category, content: content, userName: userName })
      .then(function (d) {
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = '提交工单'; }
        form.reset();
        rememberMine(d.data.id);
        renderSubmitted(d.data);
      })
      .catch(function (err) {
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = '提交工单'; }
        alert('提交失败：' + err.message);
      });
  }

  function renderSubmitted(t) {
    if (toolbarEl) toolbarEl.hidden = true;
    if (pagerEl) pagerEl.hidden = true;
    listBox.style.display = 'none';
    form.style.display = 'none';
    backBtn.style.display = 'inline-block';
    detailBox.style.display = 'block';
    detailBox.innerHTML = '';
    var ok = document.createElement('div');
    ok.className = 'service-submitted';
    ok.innerHTML = '<div class="service-submitted-title">工单已提交 ✓</div>' +
      '<div class="service-submitted-sub">我们会尽快回复，你可以在「我的咨询」里查看进展（登录后可在任意设备同步）</div>';
    detailBox.appendChild(ok);
    detailBox.appendChild(bubble(t.userName || '访客', t.content, t.createdAt, 'user'));
  }

  var MINE_KEY = 'agritime.my-tickets.v1';
  function myIds() {
    try { return JSON.parse(localStorage.getItem(MINE_KEY) || '[]'); } catch (e) { return []; }
  }
  function rememberMine(id) {
    try {
      var arr = myIds();
      if (arr.indexOf(id) === -1) { arr.push(id); localStorage.setItem(MINE_KEY, JSON.stringify(arr)); }
    } catch (e) { }
  }

  var REQUEST_TIMEOUT_MS = window.Api ? window.Api.TIMEOUT_MS : 20000;

  function withTimeout(url, opts, onAbort) {
    if (window.Api) {
      var isPost = opts && opts.method === 'POST';
      var fn = isPost ? window.Api.post : window.Api.get;
      var p = isPost ? fn.call(window.Api, url, opts.body, opts) : fn.call(window.Api, url, opts);
      return p.catch(function (err) {
        if (err && err.name === 'AbortError') throw new Error(onAbort);
        throw err;
      });
    }
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, REQUEST_TIMEOUT_MS);
    var init = Object.assign({}, opts || {});
    if (init.body && typeof init.body === 'object' && !(init.body instanceof FormData)
        && !(init.body instanceof Blob) && !(init.body instanceof ArrayBuffer)) {
      init.headers = Object.assign({ 'Content-Type': 'application/json' }, init.headers || {});
      init.body = JSON.stringify(init.body);
    }
    if (ctrl) init.signal = ctrl.signal;
    return fetch(url, init).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).catch(function (err) {
      if (err && err.name === 'AbortError') throw new Error(onAbort);
      throw err;
    }).finally(function () { clearTimeout(timer); });
  }

  function get(url) {
    return withTimeout(url, { timeout: REQUEST_TIMEOUT_MS },
      '请求超时（' + (REQUEST_TIMEOUT_MS / 1000) + ' 秒），请检查网络后重试');
  }

  function post(url, body) {
    return withTimeout(url, Object.assign({ method: 'POST', body: body }, { timeout: REQUEST_TIMEOUT_MS }),
      '请求超时（' + (REQUEST_TIMEOUT_MS / 1000) + ' 秒），请检查网络后重试');
  }

  if (typeof window !== 'undefined') {
    window.Service = { init: init, loadTickets: loadTickets };
    if (document.readyState !== 'loading') { init(); }
    else { document.addEventListener('DOMContentLoaded', init); }
  }
})();

/* ==== assets/js/admin.js ==== */

(function () {
  var API = '/api/support';
  var STATUS_LABEL = { open: '待处理', processing: '处理中', resolved: '已解决' };  // B5：对齐后端三态，清V4旧值

  var loginBox, panel, listBox, detailBox, filterSel, countEl, refreshBtn, logoutBtn;

  function toast(msg, kind) {
    if (window.showToast) window.showToast(msg, kind);
    else if (window.alert) window.alert(msg);
  }

  function init() {
    loginBox = document.getElementById('admin-login');
    panel = document.getElementById('admin-panel');
    listBox = document.getElementById('admin-tickets');
    detailBox = document.getElementById('admin-detail');
    filterSel = document.getElementById('admin-filter');
    countEl = document.getElementById('admin-count');
    refreshBtn = document.getElementById('admin-refresh');
    logoutBtn = document.getElementById('admin-logout');
    if (!panel || !listBox) return;

    refreshBtn.addEventListener('click', load);
    if (logoutBtn) {
      logoutBtn.addEventListener('click', function () {
        try { localStorage.removeItem('agritime.guest'); } catch (e) { /* 隐私模式忽略 */ }
        fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' })
          .then(function () { location.reload(); })
          .catch(function () { toast('退出登录失败，请稍后再试', 'error'); });
      });
    }
    filterSel.addEventListener('change', load);
    var oldForm = document.getElementById('admin-login-form');
    if (oldForm) {
      oldForm.addEventListener('submit', function (e) { e.preventDefault(); boot(); });
    }
    boot();
  }

  function boot() {
    fetch('/api/auth/me', { credentials: 'same-origin' })
      .then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function (d) {
        var user = d.data && d.data.user;
        if (user && user.role === 'admin') {
          loginBox.style.display = 'none';
          panel.style.display = 'block';
          load();
        } else {
          loginBox.style.display = 'block';
          panel.style.display = 'none';
          loginBox.querySelector('p').textContent =
            user ? '当前账号不是超管，请用超管账号登录后查看工单'
                 : '请先在登录页用超管账号登录，再回来管理工单';
        }
      })
      .catch(function () {
        loginBox.style.display = 'block';
        panel.style.display = 'none';
      });
  }

  function load() {
    var status = filterSel ? filterSel.value : '';
    var url = API + '/tickets' + (status ? '?status=' + encodeURIComponent(status) : '');
    fetch(url, { credentials: 'same-origin' })
      .then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function (d) {
        if (d.code !== 0) throw new Error(d.message || '加载失败');
        var payload = d.data || {};
        var list = Array.isArray(payload) ? payload : (Array.isArray(payload.items) ? payload.items : []);
        var total = payload && payload.total != null ? payload.total : list.length;
        if (countEl) countEl.textContent = '共 ' + total + ' 条';
        renderList(list);
      })
      .catch(function (e) {
        if (window.UiState) {
          window.UiState.error(listBox, {
            text: '工单加载失败：' + (e.message || '网络异常'),
            onRetry: load
          });
        } else {
          listBox.innerHTML = '<div class="service-empty">加载失败：' + e.message + '</div>';
        }
      });
  }

  function renderList(list) {
    listBox.innerHTML = '';
    detailBox.innerHTML = '';
    if (!list.length) {
      listBox.innerHTML = '<div class="service-empty">没有工单</div>';
      return;
    }
    list.forEach(function (t) { listBox.appendChild(renderItem(t)); });
  }

  function renderItem(t) {
    var item = document.createElement('div');
    item.className = 'service-item';
    item.innerHTML =
      '<div class="service-item-head">' +
      '<span class="service-item-subject"></span>' +
      '<span class="service-item-status service-status--' + (t.status || 'open') + '">' + (STATUS_LABEL[t.status] || t.status) + '</span>' +
      '</div>' +
      '<div class="service-item-meta"></div>';
    item.querySelector('.service-item-subject').textContent = t.subject;
    item.querySelector('.service-item-meta').textContent =
      (t.userName || '访客') + ' · ' + (t.category || '') + ' · ' + (t.createdAt || '');
    item.addEventListener('click', function () { openDetail(t.id); });
    return item;
  }

  function openDetail(id) {
    fetch(API + '/ticket?id=' + encodeURIComponent(id), { credentials: 'same-origin' })
      .then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function (d) {
        if (d.code !== 0) throw new Error(d.message || '加载失败');
        renderDetail(d.data);
      })
      .catch(function (e) {
        if (window.UiState) {
          window.UiState.error(detailBox, {
            text: '工单详情加载失败：' + (e.message || '网络异常'),
            onRetry: function () { openDetail(id); }
          });
        } else {
          detailBox.innerHTML = '<div class="service-empty">' + e.message + '</div>';
        }
      });
  }

  function renderDetail(t) {
    detailBox.innerHTML = '';
    var head = document.createElement('div');
    head.className = 'service-detail-head';
    head.innerHTML = '<div class="service-detail-subject"></div>' +
      '<div class="service-detail-meta"></div>';
    head.querySelector('.service-detail-subject').textContent = t.subject;
    head.querySelector('.service-detail-meta').textContent =
      (t.userName || '访客') + ' · ' + (t.category || '') + ' · ' + (t.createdAt || '');
    detailBox.appendChild(head);

    detailBox.appendChild(bubble(t.userName, t.content, t.createdAt, 'user'));
    (t.replies || []).forEach(function (r) {
      detailBox.appendChild(bubble(r.who, r.content, r.time, r.from === 'admin' ? 'admin' : 'user'));
    });

    if (t.status !== 'closed') {
      var replyBox = document.createElement('div');
      replyBox.className = 'service-reply-box';
      var ta = document.createElement('textarea');
      ta.placeholder = '回复用户…';
      ta.rows = 2;
      var sendBtn = document.createElement('button');
      sendBtn.type = 'button';
      sendBtn.className = 'btn btn-primary';
      sendBtn.textContent = '回复';
      sendBtn.addEventListener('click', function () {
        var content = ta.value.trim();
        if (!content) return;
        sendBtn.disabled = true;
        sendBtn.textContent = '回复中…';
        send(API + '/reply', { ticketId: t.id, content: content })
          .then(function (d) { renderDetail(d.data); })
          .catch(function (e) { sendBtn.disabled = false; sendBtn.textContent = '回复'; toast(e.message, 'error'); });
      });
      var closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'btn btn-ghost';
      closeBtn.textContent = '关闭工单';
      closeBtn.addEventListener('click', function () {
        closeBtn.disabled = true;
        closeBtn.textContent = '关闭中…';
        send(API + '/close', { ticketId: t.id })
          .then(function (d) { renderDetail(d.data); load(); })
          .catch(function (e) { closeBtn.disabled = false; closeBtn.textContent = '关闭工单'; toast(e.message, 'error'); });
      });
      replyBox.appendChild(ta);
      replyBox.appendChild(sendBtn);
      replyBox.appendChild(closeBtn);
      detailBox.appendChild(replyBox);
    }
  }

  function bubble(who, content, time, side) {
    var b = document.createElement('div');
    b.className = 'service-bubble service-bubble--' + side;
    var whoDiv = document.createElement('div');
    whoDiv.className = 'service-bubble-who';
    whoDiv.textContent = (who || '访客') + ' · ' + (time || '');
    var text = document.createElement('div');
    text.className = 'service-bubble-text';
    text.textContent = content;
    b.appendChild(whoDiv);
    b.appendChild(text);
    return b;
  }

  function send(url, body) {
    return fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
      .then(function (r) { return r.json().catch(function () { return {}; }); })
      .then(function (d) {
        if (d.code !== 0) throw new Error(d.message || '操作失败');
        return d;
      });
  }

  if (typeof window !== 'undefined') {
    window.AdminTickets = { init: init, boot: boot };
    if (document.readyState !== 'loading') { init(); }
    else { document.addEventListener('DOMContentLoaded', init); }
  }
})();

/* ==== components/floating-ball/floating-ball.js ==== */

(function () {
  var CHAT_API_URL = '/api/chat';
  var COLLAPSE_KEY = 'agritime.chatcollapsed';
  var POSITION_KEY = 'agritime.chatposition';

  function chatIcon() {
    return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>';
  }

  function readCollapsed() {
    try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch (e) { return false; }
  }
  function saveCollapsed(v) {
    try { localStorage.setItem(COLLAPSE_KEY, v ? '1' : '0'); } catch (e) { /* 忽略 */ }
  }
  function readPosition() {
    try { return JSON.parse(localStorage.getItem(POSITION_KEY) || 'null'); } catch (e) { return null; }
  }
  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

  function applyPosition(dock, pos) {
    if (!pos || !isFinite(pos.left) || !isFinite(pos.top)) return;
    var rect = dock.getBoundingClientRect();
    var left = clamp(Number(pos.left), 8, Math.max(8, window.innerWidth - rect.width - 8));
    var top = clamp(Number(pos.top), 8, Math.max(8, window.innerHeight - rect.height - 8));
    dock.style.left = left + 'px';
    dock.style.top = top + 'px';
    dock.style.right = 'auto';
    dock.style.bottom = 'auto';
  }

  function enableDragging(dock, ball) {
    ball.addEventListener('pointerdown', function (ev) {
      if (ev.button != null && ev.button !== 0) return;
      var rect = dock.getBoundingClientRect();
      var startX = ev.clientX, startY = ev.clientY;
      var offsetX = ev.clientX - rect.left, offsetY = ev.clientY - rect.top;
      var moved = false;
      ball.setPointerCapture(ev.pointerId);
      function move(e) {
        if (Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) > 5) moved = true;
        if (!moved) return;
        ball._dragMoved = true;
        dock.style.left = clamp(e.clientX - offsetX, 8, window.innerWidth - rect.width - 8) + 'px';
        dock.style.top = clamp(e.clientY - offsetY, 8, window.innerHeight - rect.height - 8) + 'px';
        dock.style.right = 'auto';
        dock.style.bottom = 'auto';
      }
      function up() {
        ball.removeEventListener('pointermove', move);
        ball.removeEventListener('pointerup', up);
        ball.removeEventListener('pointercancel', up);
        if (moved) {
          try { localStorage.setItem(POSITION_KEY, JSON.stringify({ left: parseFloat(dock.style.left), top: parseFloat(dock.style.top) })); } catch (e) { /* 忽略 */ }
        }
      }
      ball.addEventListener('pointermove', move);
      ball.addEventListener('pointerup', up);
      ball.addEventListener('pointercancel', up);
    });
  }

  function positionPanel() {
    var dock = document.querySelector('.floating-ball-dock');
    var panel = document.getElementById('chat-panel');
    if (!dock || !panel || !panel.classList.contains('chat-panel--open')) return;
    var rect = dock.getBoundingClientRect();
    var width = Math.min(360, window.innerWidth - 24);
    var height = Math.min(500, window.innerHeight - 24);
    var left = rect.left + rect.width + 12 + width < window.innerWidth ? rect.right + 12 : rect.left - width - 12;
    left = clamp(left, 12, Math.max(12, window.innerWidth - width - 12));
    var top = clamp(rect.top + rect.height / 2 - height / 2, 12, Math.max(12, window.innerHeight - height - 12));
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
  }

  function init() {
    var dock = document.createElement('div');
    dock.className = 'floating-ball-dock';
    var ball = document.createElement('div');
    ball.className = 'floating-ball';
    ball.setAttribute('role', 'button');
    ball.setAttribute('tabindex', '0');
    ball.setAttribute('aria-label', '农事智能问答，可拖动');
    ball.innerHTML = chatIcon();
    ball.addEventListener('click', function () {
      if (ball._dragMoved) { ball._dragMoved = false; return; }
      toggleChat();
    });
    ball.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleChat(); }
    });
    dock.appendChild(ball);
    enableDragging(dock, ball);

    var hideBtn = document.createElement('button');
    hideBtn.type = 'button';
    hideBtn.className = 'floating-ball-hide';
    hideBtn.setAttribute('aria-label', '收起客服按钮');
    hideBtn.title = '收起（可在设置中彻底关闭）';
    hideBtn.textContent = '×';
    hideBtn.addEventListener('click', function (e) { e.stopPropagation(); setCollapsed(true); });
    dock.appendChild(hideBtn);
    document.body.appendChild(dock);
    applyPosition(dock, readPosition());

    var tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'chat-tab';
    tab.setAttribute('aria-label', '展开农事问答');
    tab.title = '农事问答';
    tab.innerHTML = chatIcon();
    tab.addEventListener('click', function () { setCollapsed(false); });
    document.body.appendChild(tab);

    var panel = document.createElement('div');
    panel.className = 'chat-panel';
    panel.id = 'chat-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', '农事问答');
    panel.innerHTML = '<div class="chat-header"><span>农事问答</span><button type="button" class="chat-close" id="chat-close" aria-label="关闭问答">×</button></div><div class="chat-messages" id="chat-messages"></div><div class="chat-input-area"><input type="text" id="chat-input" placeholder="询问功能或农事问题…" /><button type="button" id="chat-send">发送</button></div>';
    document.body.appendChild(panel);
    document.getElementById('chat-close').addEventListener('click', closeChat);
    document.getElementById('chat-send').addEventListener('click', sendMessage);
    document.getElementById('chat-input').addEventListener('keydown', function (e) { if (e.key === 'Enter') sendMessage(); });
    window.addEventListener('resize', function () { applyPosition(dock, readPosition()); positionPanel(); });
    document.addEventListener('agritime:assistant-changed', function (e) { setEnabled(!e.detail || e.detail.enabled !== false); });
    setEnabled(!window.Prefs || window.Prefs.get('assistant') !== false);
    setCollapsed(readCollapsed());
  }

  var lastChatFocus = null;
  function onChatKey(e) {
    var panel = document.getElementById('chat-panel');
    if (!panel || !panel.classList.contains('chat-panel--open')) return;
    if (e.key === 'Escape') { closeChat(); return; }
    if (e.key !== 'Tab') return;
    var focusables = panel.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])');
    if (!focusables.length) return;
    var first = focusables[0];
    var last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function closeChat() {
    var panel = document.getElementById('chat-panel');
    if (panel) panel.classList.remove('chat-panel--open');
    document.removeEventListener('keydown', onChatKey);
    if (lastChatFocus && typeof lastChatFocus.focus === 'function') lastChatFocus.focus();
    lastChatFocus = null;
  }

  function setEnabled(enabled) {
    document.body.classList.toggle('assistant-disabled', !enabled);
    if (!enabled) closeChat();
  }

  function setCollapsed(collapsed) {
    var dock = document.querySelector('.floating-ball-dock');
    var tab = document.querySelector('.chat-tab');
    if (dock) dock.classList.toggle('is-hidden', collapsed);
    if (tab) tab.classList.toggle('is-shown', collapsed);
    if (collapsed) closeChat();
    saveCollapsed(collapsed);
  }

  function toggleChat() {
    var panel = document.getElementById('chat-panel');
    if (!panel) return;
    var opening = !panel.classList.contains('chat-panel--open');
    panel.classList.toggle('chat-panel--open');
    positionPanel();
    if (opening) {
      lastChatFocus = document.activeElement;
      document.addEventListener('keydown', onChatKey);
      var input = document.getElementById('chat-input');
      if (input) input.focus();
    } else {
      closeChat();
    }
  }

  function addMessage(role, text) {
    var msgs = document.getElementById('chat-messages');
    if (!msgs) return;
    var div = document.createElement('div');
    div.className = 'chat-msg chat-msg--' + role;
    div.textContent = text;
    msgs.appendChild(div);
    msgs.scrollTop = msgs.scrollHeight;
  }

  function sendMessage() {
    var input = document.getElementById('chat-input');
    if (!input) return;
    var text = input.value.trim();
    if (!text) return;
    addMessage('user', text);
    input.value = '';
    addMessage('bot', '正在查询…');
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (controller) controller.abort(); }, 10000);
    fetch(CHAT_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: text }),
      signal: controller ? controller.signal : undefined
    }).then(function (r) {
      if (!r.ok) throw new Error('API error');
      return r.json();
    }).then(function (data) {
      clearTimeout(timer);
      var msgs = document.getElementById('chat-messages');
      if (msgs && msgs.lastChild) msgs.removeChild(msgs.lastChild);
      var body = data && data.data ? data.data : data;
      addMessage('bot', body.answer || body.reply || body.message || '暂时没有可提供的答案');
    }).catch(function (e) {
      clearTimeout(timer);
      var msgs = document.getElementById('chat-messages');
      if (msgs && msgs.lastChild) msgs.removeChild(msgs.lastChild);
      var timedOut = e && e.name === 'AbortError';
      addMessage('bot', timedOut
        ? '这次回答有点慢，我已经停止等待。请再问一次，或直接用下面的功能入口。'
        : '刚才没连上问答服务，请稍后重试；农事日历、种植推荐、病害检查和我的地块仍可正常使用。');
    });
  }

  if (typeof window !== 'undefined') {
    window.FloatingBall = { init: init, setCollapsed: setCollapsed, setEnabled: setEnabled, isCollapsed: readCollapsed };
    if (document.readyState !== 'loading') { init(); }
    else { document.addEventListener('DOMContentLoaded', init); }
  }
})();

/* ==== components/location-picker/location-picker.js ==== */

(function () {
  var LEAFLET_CSS = '../assets/leaflet/leaflet.css';
  var LEAFLET_JS = '../assets/leaflet/leaflet.js';
  var OSM_TILE = 'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}';
  var GEO_API = '/api/geo/reverse';
  var GEO_SEARCH = '/api/geo/search';
  var GEO_SUITABILITY = '/api/geo/suitability';
  var LOAD_TIMEOUT = 5000;
  var DEFAULT_CENTER = [39.9042, 116.4074];
  var DEFAULT_ZOOM = 13;
  var LOCATE_ZOOM = 15;
  var SEARCH_ZOOM = 16;
  var M_PER_MU = 666.6667;          // 1 亩 ≈ 666.67 平方米

  var leafletReady = null;
  var mapInstance = null;

  function ic(name) {
    return (window.Icons && window.Icons.svg) ? window.Icons.svg(name) : '';
  }

  var currentMarker = null;
  var currentPoint = null;   // 当前标点（WGS84）
  var pendingCallback = null;
  var openTarget = 'location';
  var displayMap = null;
  var currentPlace = null;   // 当前标点解析出的中文地名，确认时回填
  var resolving = false;     // 反向地理编码进行中
  var geoToken = 0;          // 丢弃过期的识别结果

  var mode = 'point';        // 'point' | 'draw'
  var drawEnabled = false;   // 本次打开是否允许画地块（我的地块传入 opts.draw=true）
  var vertices = [];         // [{lat,lng}] 均为 WGS84
  var drawGroup = null;      // 多边形 + 顶点图层
  var drawPolygonLayer = null;
  var drawPolylineLayer = null;
  var drawClosed = false;
  var drawOverride = false;  // 被判为不适合后，用户二次确认「仍要保存」
  var drawSuitability = null;
  var confirmBusy = false;


  var GCJ_A = 6378245.0;
  var GCJ_EE = 0.00669342162296594323;

  function outOfChina(lat, lon) {
    return lon < 72.004 || lon > 137.8347 || lat < 0.8293 || lat > 55.8271;
  }

  function transformLat(x, y) {
    var r = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    r += (20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0 / 3.0;
    r += (20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin(y / 3.0 * Math.PI)) * 2.0 / 3.0;
    r += (160.0 * Math.sin(y / 12.0 * Math.PI) + 320 * Math.sin(y * Math.PI / 30.0)) * 2.0 / 3.0;
    return r;
  }

  function transformLng(x, y) {
    var r = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    r += (20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0 / 3.0;
    r += (20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin(x / 3.0 * Math.PI)) * 2.0 / 3.0;
    r += (150.0 * Math.sin(x / 12.0 * Math.PI) + 300.0 * Math.sin(x / 30.0 * Math.PI)) * 2.0 / 3.0;
    return r;
  }

  function wgs84ToGcj02(lat, lon) {
    if (outOfChina(lat, lon)) return { lat: lat, lon: lon };
    var dLat = transformLat(lon - 105.0, lat - 35.0);
    var dLon = transformLng(lon - 105.0, lat - 35.0);
    var radLat = lat / 180.0 * Math.PI;
    var magic = Math.sin(radLat);
    magic = 1 - GCJ_EE * magic * magic;
    var sqrtMagic = Math.sqrt(magic);
    dLat = (dLat * 180.0) / ((GCJ_A * (1 - GCJ_EE)) / (magic * sqrtMagic) * Math.PI);
    dLon = (dLon * 180.0) / (GCJ_A / sqrtMagic * Math.cos(radLat) * Math.PI);
    return { lat: lat + dLat, lon: lon + dLon };
  }

  function gcj02ToWgs84(lat, lon) {
    if (outOfChina(lat, lon)) return { lat: lat, lon: lon };
    var wlat = lat, wlon = lon;
    for (var i = 0; i < 2; i++) {
      var g = wgs84ToGcj02(wlat, wlon);
      wlon += lon - g.lon;
      wlat += lat - g.lat;
    }
    return { lat: wlat, lon: wlon };
  }

  var MARKER_SVG = "<svg xmlns='http://www.w3.org/2000/svg' width='28' height='40' viewBox='0 0 28 40' aria-hidden='true' focusable='false'>" +
    "<path d='M14 1C7.4 1 2 6.3 2 12.9 2 21.6 14 39 14 39s12-17.4 12-26.1C26 6.3 20.6 1 14 1z' " +
    "fill='#4a7c59' stroke='#ffffff' stroke-width='2'/><circle cx='14' cy='13' r='4.5' fill='#ffffff'/></svg>";
  var markerIcon = null;

  function getMarkerIcon() {
    if (markerIcon) return markerIcon;
    if (typeof L === 'undefined' || !L.divIcon) return null;
    markerIcon = L.divIcon({
      className: 'agritime-marker',
      html: MARKER_SVG,
      iconSize: [28, 40],
      iconAnchor: [14, 40],
      popupAnchor: [0, -40]
    });
    return markerIcon;
  }

  function getVertexIcon(isFirst) {
    return L.divIcon({
      className: 'agritime-vertex',
      html: '<span class="agritime-vertex-dot' + (isFirst ? ' is-first' : '') + '"></span>',
      iconSize: [14, 14],
      iconAnchor: [7, 7]
    });
  }

  function loadLeaflet() {
    if (leafletReady) return leafletReady;
    leafletReady = new Promise(function (resolve) {
      if (typeof L !== 'undefined') { resolve(true); return; }
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = LEAFLET_CSS;
      document.head.appendChild(link);
      var script = document.createElement('script');
      script.src = LEAFLET_JS;
      script.onload = function () { resolve(true); };
      script.onerror = function () { resolve(false); };
      document.head.appendChild(script);
      setTimeout(function () { resolve(typeof L !== 'undefined'); }, LOAD_TIMEOUT);
    });
    return leafletReady;
  }

  function isReady() { return typeof L !== 'undefined'; }

  function validateLatLon(lat, lon) {
    var la = Number(lat), lo = Number(lon);
    if (isNaN(la) || isNaN(lo)) return false;
    if (la < -90 || la > 90) return false;
    if (lo < -180 || lo > 180) return false;
    return true;
  }

  function fetchJson(url, timeoutMs, cb) {
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, timeoutMs) : null;
    var init = { credentials: 'same-origin', cache: 'no-store' };
    if (controller) init.signal = controller.signal;
    fetch(url, init)
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (body) { if (timer) clearTimeout(timer); cb(body); })
      .catch(function () { if (timer) clearTimeout(timer); cb(null); });
  }

  function reverseGeocode(lat, lon, cb) {
    var url = GEO_API + '?lat=' + encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lon);
    fetchJson(url, 6000, function (res) {
      var d = res && res.data;
      cb(d && d.displayName ? d : null);
    });
  }

  function searchGeocode(query, cb) {
    var center = mapInstance ? mapInstance.getCenter() : null;
    var w = center ? gcj02ToWgs84(center.lat, center.lng) : null;
    var url = GEO_SEARCH + '?q=' + encodeURIComponent(query)
      + (w ? '&lat=' + w.lat.toFixed(6) + '&lon=' + w.lon.toFixed(6) : '');
    fetchJson(url, 8000, function (res) {
      var items = res && res.data && res.data.items;
      cb(Array.isArray(items) ? items : []);
    });
  }

  var LOCATE_CACHE_MS = 5 * 60 * 1000;   // 设备定位只在 5 分钟内可复用

  function freshGpsCache() {
    var c = window.__lastLocation;
    if (!c || c.source !== 'gps' || !validateLatLon(c.lat, c.lon)) return null;
    if (typeof c.ts !== 'number' || Date.now() - c.ts > LOCATE_CACHE_MS) return null;
    return c;
  }

  function getCurrentLocation(callback) {
    var p = new Promise(function (resolve) {
      var cached = freshGpsCache();
      if (cached) {
        resolve({ lat: cached.lat, lon: cached.lon, name: cached.name || null, source: 'gps' });
        return;
      }
      if (navigator.geolocation && !(window.Prefs && window.Prefs.get('location') === false)) {
        navigator.geolocation.getCurrentPosition(
          function (pos) {
            var loc = { lat: pos.coords.latitude, lon: pos.coords.longitude, source: 'gps' };
            window.__lastLocation = {
              lat: loc.lat, lon: loc.lon,
              name: (cached && cached.name) || null,
              source: 'gps', ts: Date.now()
            };
            resolve(loc);
          },
          function () { getLocationByIP().then(resolve); },
          { enableHighAccuracy: true, timeout: 6000, maximumAge: 300000 }
        );
      } else {
        getLocationByIP().then(resolve);
      }
    });
    if (typeof callback === 'function') p.then(callback);
    return p;
  }

  function getLocationByIP() {
    return fetchIpApi('/api/geo/ip', 4000).then(function (r) {
      if (r) { r.source = 'ip'; return r; }
      return fetchIpApi('https://ipinfo.io/json', 5000).then(function (x) {
        if (x) x.source = 'ip';
        return x;
      });
    });
  }

  function fetchIpApi(url, timeoutMs) {
    return new Promise(function (resolve) {
      var controller = new AbortController();
      var timer = setTimeout(function () { controller.abort(); }, timeoutMs);
      fetch(url, { signal: controller.signal })
        .then(function (r) { clearTimeout(timer); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (body) {
          var data = (body && body.data && typeof body.data === 'object') ? body.data : body;
          var lat = parseFloat(data && data.lat);
          var lon = parseFloat(data && data.lon);
          if (isFinite(lat) && isFinite(lon)) { resolve({ lat: lat, lon: lon }); return; }
          if (data && data.loc) {
            var parts = String(data.loc).split(',');
            resolve({ lat: parseFloat(parts[0]), lon: parseFloat(parts[1]) });
            return;
          }
          resolve(null);
        })
        .catch(function () { clearTimeout(timer); resolve(null); });
    });
  }


  function buildOverlay() {
    var overlay = document.createElement('div');
    overlay.id = 'map-overlay';
    overlay.className = 'map-overlay';
    overlay.innerHTML =
      '<div class="map-panel">' +
      '<div class="map-header"><span id="map-title">地图标点</span><button type="button" class="map-close" id="map-close">×</button></div>' +
      '<div class="map-mode-switch" id="map-mode-switch" hidden>' +
      '<button type="button" class="map-mode-btn active" id="map-mode-point">' + ic('pin') + ' 标点</button>' +
      '<button type="button" class="map-mode-btn" id="map-mode-draw">' + ic('pencil') + ' 画地块</button>' +
      '</div>' +
      '<div class="map-search-area">' +
      '<input type="text" id="map-search-input" autocomplete="off" placeholder="搜索地点或输入地名" />' +
      '<button type="button" id="map-search-btn">搜索</button>' +
      '<button type="button" id="map-locate-btn" title="定位到当前位置">' + ic('locate') + '</button>' +
      '</div>' +
      '<div class="map-search-results" id="map-search-results" hidden></div>' +
      '<div class="map-draw-tools" id="map-draw-tools" hidden>' +
      '<div class="map-draw-hint" id="map-draw-hint">点击地图添加顶点，至少 3 个点；双击或点「完成绘制」闭合</div>' +
      '<div class="map-draw-row">' +
      '<span class="map-draw-area" id="map-draw-area">已选 0 个顶点</span>' +
      '<span class="map-draw-btns">' +
      '<button type="button" id="map-draw-undo">撤销点</button>' +
      '<button type="button" id="map-draw-clear">清除</button>' +
      '<button type="button" id="map-draw-finish">完成绘制</button>' +
      '</span></div></div>' +
      '<div class="map-canvas" id="map-canvas"></div>' +
      '<div class="map-info" id="map-info">' +
      '<div class="map-info-main" id="map-info-main">点击地图选择位置</div>' +
      '<div class="map-info-sub" id="map-info-sub">也可以在上方搜索地名或详细地址</div>' +
      '</div>' +
      '<div class="map-verdict" id="map-verdict" hidden></div>' +
      '<div class="map-actions"><button type="button" class="btn btn-primary" id="map-confirm">确认</button><button type="button" class="btn btn-ghost" id="map-cancel">取消</button></div>' +
      '</div>';
    document.body.appendChild(overlay);

    document.getElementById('map-close').addEventListener('click', close);
    document.getElementById('map-cancel').addEventListener('click', close);
    document.getElementById('map-confirm').addEventListener('click', confirmSelect);
    document.getElementById('map-search-btn').addEventListener('click', doSearch);
    document.getElementById('map-locate-btn').addEventListener('click', locateToCurrent);
    document.getElementById('map-search-input').addEventListener('keydown', function (e) { if (e.key === 'Enter') doSearch(); });
    document.getElementById('map-mode-point').addEventListener('click', enterPointMode);
    document.getElementById('map-mode-draw').addEventListener('click', function () { enterDrawMode(); });
    document.getElementById('map-draw-undo').addEventListener('click', undoVertex);
    document.getElementById('map-draw-clear').addEventListener('click', clearDraw);
    document.getElementById('map-draw-finish').addEventListener('click', finishDraw);
    return overlay;
  }

  function initMap(center) {
    var canvas = document.getElementById('map-canvas');
    if (!canvas || canvas.offsetWidth <= 0) return false;
    mapInstance = L.map('map-canvas', { zoomControl: false, attributionControl: true })
      .setView(center, DEFAULT_ZOOM);
    L.tileLayer(OSM_TILE, { subdomains: ['1', '2', '3', '4'], attribution: '© 高德地图', maxZoom: 18 }).addTo(mapInstance);
    L.control.zoom({ position: 'bottomright' }).addTo(mapInstance);
    L.control.scale({ position: 'bottomleft', imperial: false, maxWidth: 110 }).addTo(mapInstance);
    mapInstance.on('click', onMapClick);
    mapInstance.on('dblclick', onMapDblClick);
    return true;
  }

  function open(onConfirm, opts) {
    pendingCallback = onConfirm;
    openTarget = (opts && opts.target) || 'location';
    drawEnabled = !!(opts && opts.draw);
    mode = drawEnabled ? (opts.mode === 'point' ? 'point' : 'draw') : 'point';

    loadLeaflet().then(function (ok) {
      if (!ok) { degrade(); return; }
      var overlay = document.getElementById('map-overlay') || buildOverlay();
      overlay.style.display = 'flex';

      geoToken++;            // 作废上一次打开时还没回来的识别结果
      currentPlace = null;
      currentPoint = null;
      resolving = false;
      confirmBusy = false;
      drawSuitability = null;
      setConfirmBusy(false);
      resetDrawState();
      updateModeUI();
      resetVerdict();
      hideSearchResults();

      getCurrentLocation().then(function (loc) {
        var hasLoc = loc && validateLatLon(loc.lat, loc.lon);
        var center = hasLoc ? toGcj(loc.lat, loc.lon) : { lat: DEFAULT_CENTER[0], lon: DEFAULT_CENTER[1] };
        setTimeout(function () {
          if (!mapInstance) {
            if (!initMap([center.lat, center.lon])) return;
          } else {
            mapInstance.setView([center.lat, center.lon], DEFAULT_ZOOM);
            if (currentMarker) { mapInstance.removeLayer(currentMarker); currentMarker = null; }
          }
          mapInstance.doubleClickZoom.enable();
          if (mode === 'draw') {
            enterDrawMode();
          } else if (hasLoc) {
            placeMarker(loc.lat, loc.lon);
            if (loc.source === 'ip') {
              setSub('已按网络位置定位到城市，可拖动标记或搜索更精确的地点');
            }
          }
          mapInstance.invalidateSize();
        }, 200);
      });
    });
  }

  function toGcj(lat, lon) {
    var g = wgs84ToGcj02(lat, lon);
    return { lat: g.lat, lon: g.lon };
  }

  function onMapClick(e) {
    if (!mapInstance) return;
    var w = gcj02ToWgs84(e.latlng.lat, e.latlng.lng);
    if (mode !== 'draw') { placeMarker(w.lat, w.lon); return; }
    if (drawClosed) return;
    if (vertices.length >= 3) {
      var first = mapInstance.latLngToContainerPoint(toGcj(vertices[0].lat, vertices[0].lng));
      var here = mapInstance.latLngToContainerPoint(e.latlng);
      if (first.distanceTo(here) < 14) { finishDraw(); return; }
    }
    vertices.push({ lat: w.lat, lng: w.lon });
    drawOverride = false;
    redrawDraw();
  }

  function onMapDblClick() {
    if (mode !== 'draw') return;
    finishDraw();
  }


  function placeMarker(lat, lon) {
    if (!mapInstance || !validateLatLon(lat, lon)) return;
    currentPoint = { lat: Number(lat), lon: Number(lon) };
    var g = toGcj(lat, lon);
    if (currentMarker) mapInstance.removeLayer(currentMarker);
    currentMarker = L.marker([g.lat, g.lon], {
      icon: getMarkerIcon(), draggable: true, zIndexOffset: 900, keyboard: false
    }).addTo(mapInstance);
    currentMarker.on('dragend', function (e) {
      var pos = e.target.getLatLng();
      var w = gcj02ToWgs84(pos.lat, pos.lng);
      updateInfo(w.lat, w.lon);
    });
    updateInfo(lat, lon);
  }

  function coordText(lat, lon) {
    return '经度 ' + Number(lon).toFixed(5) + '，纬度 ' + Number(lat).toFixed(5);
  }

  function updateInfo(lat, lon) {
    currentPoint = { lat: Number(lat), lon: Number(lon) };
    currentPlace = null;
    resolving = true;
    setConfirmBusy(true, '识别位置…');
    setInfo('正在识别位置…', coordText(lat, lon));

    var token = ++geoToken;
    reverseGeocode(lat, lon, function (place) {
      if (token !== geoToken) return;   // 拖拽过快时丢弃过期结果
      resolving = false;
      currentPlace = place;

      if (place) {
        var precise = place.level === 'street' || place.level === 'poi'
          || place.level === 'building' || place.level === 'community';
        setInfo(place.displayName, coordText(lat, lon) + (precise ? ' · 可拖动标记微调' : ' · 可拖动标记或搜索更精确的地点'));
      } else {
        setInfo('未识别到中文地名', coordText(lat, lon)
          + ' · 坐标已保留，点「确认」同样生效；若搜索也不可用，多半是本地服务没启动（先运行 start-local.bat）');
      }
      setConfirmBusy(false);
    });
  }

  function setConfirmBusy(busy, label) {
    confirmBusy = !!busy;
    var btn = document.getElementById('map-confirm');
    if (!btn) return;
    btn.disabled = !!busy;
    btn.textContent = busy ? (label || '识别位置…') : '确认';
  }

  function focusTo(lat, lon, zoom) {
    if (!mapInstance || !validateLatLon(lat, lon)) return;
    var g = toGcj(lat, lon);
    mapInstance.setView([g.lat, g.lon], zoom || SEARCH_ZOOM);
    if (mode !== 'draw') placeMarker(lat, lon);
  }


  function resetDrawState() {
    vertices = [];
    drawClosed = false;
    drawOverride = false;
    drawPolygonLayer = null;
    drawPolylineLayer = null;
    if (drawGroup) drawGroup.clearLayers();
  }

  function enterDrawMode() {
    if (!drawEnabled) return;
    mode = 'draw';
    if (mapInstance) mapInstance.doubleClickZoom.disable();
    if (currentMarker && mapInstance) { mapInstance.removeLayer(currentMarker); currentMarker = null; }
    if (!drawGroup && mapInstance) drawGroup = L.layerGroup().addTo(mapInstance);
    resetDrawState();
    updateModeUI();
    updateDrawInfo();
    resetVerdict();
    setInfo('点击地图添加顶点，至少 3 个点');
    setConfirmBusy(false);
  }

  function enterPointMode() {
    mode = 'point';
    if (mapInstance) mapInstance.doubleClickZoom.enable();
    resetDrawState();
    updateModeUI();
    resetVerdict();
    setInfo('点击地图选择位置');
    setConfirmBusy(false);
    if (mapInstance) {
      var c = mapInstance.getCenter();
      var w = gcj02ToWgs84(c.lat, c.lng);
      placeMarker(w.lat, w.lon);
    }
  }

  function updateModeUI() {
    var sw = document.getElementById('map-mode-switch');
    if (sw) sw.hidden = !drawEnabled;
    var tools = document.getElementById('map-draw-tools');
    if (tools) tools.hidden = !(drawEnabled && mode === 'draw');
    var title = document.getElementById('map-title');
    if (title) title.textContent = (mode === 'draw' && drawEnabled) ? '框选地块' : '地图标点';
    var pb = document.getElementById('map-mode-point');
    var db = document.getElementById('map-mode-draw');
    if (pb) pb.classList.toggle('active', mode === 'point');
    if (db) db.classList.toggle('active', mode === 'draw');
  }

  function undoVertex() {
    if (drawClosed) return;
    if (!vertices.length) return;
    vertices.pop();
    drawOverride = false;
    redrawDraw();
  }

  function clearDraw() {
    resetDrawState();
    updateDrawInfo();
    resetVerdict();
    setInfo('已清除，点击地图重新框选');
    setConfirmBusy(false);
  }

  function finishDraw() {
    if (vertices.length < 3) { setInfo('至少需要 3 个顶点才能围成地块'); return; }
    dedupeVertices();
    drawClosed = true;
    redrawDraw();
    var hint = document.getElementById('map-draw-hint');
    if (hint) hint.textContent = '已闭合，可拖拽顶点微调；点「撤销点」或「清除」重新绘制';
    setInfo('地块已闭合，点「确认」保存');
  }

  function dedupeVertices() {
    var out = [];
    for (var i = 0; i < vertices.length; i++) {
      var v = vertices[i];
      var prev = out[out.length - 1];
      if (prev && Math.abs(prev.lat - v.lat) < 1e-7 && Math.abs(prev.lng - v.lng) < 1e-7) continue;
      out.push(v);
    }
    vertices = out;
  }

  function redrawDraw() {
    if (!mapInstance || !drawGroup) return;
    drawGroup.clearLayers();
    drawPolygonLayer = null;
    drawPolylineLayer = null;

    var latlngs = vertices.map(function (v) {
      var g = toGcj(v.lat, v.lng);
      return [g.lat, g.lon];
    });
    if (latlngs.length >= 3) {
      drawPolygonLayer = L.polygon(latlngs, {
        color: '#3f8f56', weight: 2, fillColor: '#3f8f56', fillOpacity: 0.18
      }).addTo(drawGroup);
    } else if (latlngs.length === 2) {
      drawPolylineLayer = L.polyline(latlngs, {
        color: '#3f8f56', weight: 2, dashArray: '6,6'
      }).addTo(drawGroup);
    }

    vertices.forEach(function (v, i) {
      var g = toGcj(v.lat, v.lng);
      var m = L.marker([g.lat, g.lon], {
        draggable: true, icon: getVertexIcon(i === 0), zIndexOffset: 1000
      }).addTo(drawGroup);
      m.on('drag', function (e) {
        var p = e.target.getLatLng();
        var w = gcj02ToWgs84(p.lat, p.lng);
        vertices[i] = { lat: w.lat, lng: w.lon };
        updateDrawGeometry();
        updateDrawInfo();
      });
      m.on('dragend', function (e) {
        var p = e.target.getLatLng();
        var w = gcj02ToWgs84(p.lat, p.lng);
        vertices[i] = { lat: w.lat, lng: w.lon };
        drawOverride = false;
        redrawDraw();
      });
    });

    updateDrawInfo();
  }

  function updateDrawGeometry() {
    var latlngs = vertices.map(function (v) {
      var g = toGcj(v.lat, v.lng);
      return [g.lat, g.lon];
    });
    if (drawPolygonLayer && latlngs.length >= 3) drawPolygonLayer.setLatLngs(latlngs);
    if (drawPolylineLayer && latlngs.length === 2) drawPolylineLayer.setLatLngs(latlngs);
  }

  function updateDrawInfo() {
    var areaEl = document.getElementById('map-draw-area');
    var hint = document.getElementById('map-draw-hint');
    if (areaEl) {
      if (vertices.length >= 3) {
        var sqm = polygonAreaSqm(vertices);
        areaEl.textContent = '面积 ' + formatArea(sqm) + '（' + (sqm / M_PER_MU).toFixed(1) + ' 亩）';
      } else {
        areaEl.textContent = '已选 ' + vertices.length + ' 个顶点（至少 3 个）';
      }
    }
    if (hint && !drawClosed) {
      hint.textContent = '点击地图添加顶点，至少 3 个点；双击或点「完成绘制」闭合';
    }
  }

  function formatArea(sqm) {
    if (sqm >= 1000000) return (sqm / 1000000).toFixed(2) + ' km²';
    if (sqm >= 10000) return (sqm / 10000).toFixed(2) + ' 公顷';
    return Math.round(sqm).toLocaleString('zh-CN') + ' ㎡';
  }

  function polygonAreaSqm(latlngs) {
    var n = latlngs.length;
    if (n < 3) return 0;
    var R = 6378137;
    var area = 0;
    for (var i = 0; i < n; i++) {
      var p1 = latlngs[i], p2 = latlngs[(i + 1) % n];
      var lat1 = p1.lat * Math.PI / 180, lon1 = p1.lng * Math.PI / 180;
      var lat2 = p2.lat * Math.PI / 180, lon2 = p2.lng * Math.PI / 180;
      area += (lon2 - lon1) * (2 + Math.sin(lat1) + Math.sin(lat2));
    }
    return Math.abs(area * R * R / 2);
  }

  function polygonCentroid(latlngs) {
    var la = 0, lo = 0;
    for (var i = 0; i < latlngs.length; i++) { la += latlngs[i].lat; lo += latlngs[i].lng; }
    return { lat: la / latlngs.length, lon: lo / latlngs.length };
  }

  function setInfo(text, sub) {
    var main = document.getElementById('map-info-main');
    if (main) main.textContent = text;
    if (arguments.length > 1) setSub(sub);
  }

  function setSub(text) {
    var sub = document.getElementById('map-info-sub');
    if (sub) sub.textContent = text || '';
  }

  function resetVerdict() {
    var el = document.getElementById('map-verdict');
    if (el) { el.hidden = true; el.textContent = ''; el.className = 'map-verdict'; }
    drawSuitability = null;
    drawOverride = false;
  }

  function renderVerdict(suit) {
    var el = document.getElementById('map-verdict');
    if (!el) return;
    el.hidden = false;
    var st = suit.status || 'unknown';
    el.className = 'map-verdict map-verdict-' + st;
    var icon = st === 'unsuitable' ? '⛔' : st === 'caution' ? '⚠️' : st === 'suitable' ? '✅' : 'ℹ️';
    el.textContent = icon + ' ' + (suit.reason || '');
  }

  function postSuitability(ring, cb) {
    var sqm = polygonAreaSqm(vertices);
    var fallback = {
      status: 'unknown',
      reason: '未能连接土地校验服务，请自行确认地块性质与用地规定。',
      areaSqm: Math.round(sqm),
      areaMu: Math.round(sqm / M_PER_MU * 10) / 10
    };
    window.Api.post(GEO_SUITABILITY, { polygon: ring }, { timeout: 20000 })
      .then(function (res) {
        var d = res && res.data;
        if (!d) { cb(fallback); return; }
        cb({
          status: d.status || 'unknown',
          reason: d.reason || '',
          areaSqm: Number(d.areaSqm) || fallback.areaSqm,
          areaMu: Number(d.areaMu) || fallback.areaMu,
          samples: d.samples || []
        });
      })
      .catch(function () { cb(fallback); });
  }

  function confirmDraw() {
    if (confirmBusy) return;
    if (vertices.length < 3) { setInfo('请至少绘制 3 个顶点围成地块'); return; }
    dedupeVertices();
    var ring = vertices.map(function (v) { return { lat: round6(v.lat), lng: round6(v.lng) }; });
    var center = polygonCentroid(vertices);

    setConfirmBusy(true, '校验中…');
    setInfo('正在识别地块位置并校验土地性质…');

    var token = ++geoToken;
    reverseGeocode(center.lat, center.lon, function (place) {
      if (token !== geoToken) return;
      postSuitability(ring, function (suit) {
        drawSuitability = suit;
        renderVerdict(suit);

        var areaSqm = suit.areaSqm || polygonAreaSqm(vertices);
        var areaMu = suit.areaMu || (areaSqm / M_PER_MU);
        setInfo('面积 ' + formatArea(areaSqm) + '（' + Number(areaMu).toFixed(1) + ' 亩）');

        if (suit.status === 'unsuitable' && !drawOverride) {
          drawOverride = true;
          setConfirmBusy(false);
          var btn = document.getElementById('map-confirm');
          if (btn) btn.textContent = '仍要保存（不推荐）';
          return;
        }

        var result = {
          mode: 'polygon',
          polygon: ring,
          center: { lat: round6(center.lat), lon: round6(center.lon) },
          areaSqm: Math.round(areaSqm),
          areaMu: Math.round(areaMu * 10) / 10,
          name: (place && place.displayName) ? place.displayName : '地图框选地块',
          place: place ? {
            displayName: place.displayName,
            name: place.name,
            district: place.district,
            city: place.city,
            level: place.level
          } : null,
          suitability: suit
        };

        setConfirmBusy(false);
        var cb = pendingCallback;
        pendingCallback = null;
        if (cb) cb(result);
        close();
      });
    });
  }

  function confirmSelect() {
    if (mode === 'draw') { confirmDraw(); return; }
    if (!currentMarker || !currentPoint) { close(); return; }
    if (resolving) return;   // 按钮此时是禁用的，这里再兜一层

    var name = selectionName();
    var lat = round6(currentPoint.lat);
    var lon = round6(currentPoint.lon);
    var place = currentPlace ? {
      displayName: currentPlace.displayName,
      name: currentPlace.name,
      district: currentPlace.district,
      city: currentPlace.city,
      level: currentPlace.level
    } : null;

    if (openTarget === 'location') {
      window.__markerLatLon = { lat: lat, lon: lon, src: 'map' };
      window.__resolvedLL = { lat: lat, lon: lon, title: name, text: name };
      window.__markerPlace = place;
    }

    var loc = document.getElementById(openTarget);
    if (loc) loc.value = name;

    var cb = pendingCallback;
    pendingCallback = null;
    if (cb) {
      cb({ lat: lat, lon: lon, name: name, place: place });
    }
    close();
  }

  function selectionName() {
    if (currentPlace && currentPlace.displayName) return currentPlace.displayName;
    if (currentPoint && validateLatLon(currentPoint.lat, currentPoint.lon)) {
      return '地图选点（' + currentPoint.lat.toFixed(5) + ', ' + currentPoint.lon.toFixed(5) + '）';
    }
    return '地图选点';
  }

  function round6(v) {
    return Math.round(v * 1e6) / 1e6;
  }

  function locateToCurrent() {
    setInfo('正在定位…', '优先使用设备定位，失败时回退到网络位置');
    getCurrentLocation().then(function (loc) {
      if (loc && validateLatLon(loc.lat, loc.lon) && mapInstance) {
        focusTo(loc.lat, loc.lon, LOCATE_ZOOM);
        if (loc.source === 'ip') {
          setSub('已按网络位置定位到城市，可拖动标记或搜索更精确的地点');
        }
      } else {
        setInfo('定位失败', '请在地图上点击选择，或在上方搜索地点');
      }
    });
  }


  function hideSearchResults() {
    var box = document.getElementById('map-search-results');
    if (box) { box.hidden = true; box.innerHTML = ''; }
  }

  function showSearchState(html) {
    var box = document.getElementById('map-search-results');
    if (!box) return null;
    box.hidden = false;
    box.innerHTML = html;
    return box;
  }

  function doSearch() {
    var input = document.getElementById('map-search-input');
    if (!input) return;
    var kw = input.value.trim();
    if (!kw) { input.focus(); return; }

    showSearchState('<div class="map-searching">正在搜索「' + escapeHtml(kw) + '」…</div>');
    searchGeocode(kw, function (items) {
      if (items === null) {
        showSearchState('<div class="map-no-result">搜索服务暂不可用（多半是本地服务没启动：关掉本窗口，先运行 start-local.bat），可直接在地图上点击选择位置</div>');
        return;
      }
      if (!items.length) {
        showSearchState('<div class="map-no-result">没有找到「' + escapeHtml(kw) + '」，换个说法试试</div>');
        return;
      }
      renderSearchResults(items);
    });
  }

  function renderSearchResults(items) {
    var box = showSearchState('<div class="map-search-head">找到 ' + items.length + ' 个地点</div>');
    if (!box) return;

    items.forEach(function (item) {
      var row = document.createElement('div');
      row.className = 'map-search-item';

      var title = document.createElement('div');
      title.className = 'map-search-title';
      title.textContent = item.title || '未知地点';
      row.appendChild(title);

      if (item.address) {
        var addr = document.createElement('div');
        addr.className = 'map-search-addr';
        addr.textContent = item.address;
        row.appendChild(addr);
      }

      row.addEventListener('click', function () {
        var lat = Number(item.lat);
        var lon = Number(item.lon);
        if (!validateLatLon(lat, lon)) return;
        hideSearchResults();
        focusTo(lat, lon, SEARCH_ZOOM);
      });
      box.appendChild(row);
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function close() {
    var overlay = document.getElementById('map-overlay');
    if (overlay) overlay.style.display = 'none';
    hideSearchResults();
    pendingCallback = null;
  }

  function degrade() {
    var loc = document.getElementById(openTarget);
    if (loc) loc.focus();
    if (pendingCallback) { pendingCallback(null); pendingCallback = null; }
  }

  function init() {
    var btn = document.getElementById('map-picker-btn');
    if (btn) btn.addEventListener('click', function () { open(null); });
  }

  function normalizePolygon(polygon) {
    if (!Array.isArray(polygon)) return [];
    var out = [];
    polygon.forEach(function (p) {
      var la, lo;
      if (Array.isArray(p)) { la = Number(p[0]); lo = Number(p[1]); }
      else if (p && typeof p === 'object') { la = Number(p.lat); lo = Number(p.lng != null ? p.lng : p.lon); }
      else return;
      if (validateLatLon(la, lo)) out.push([la, lo]);
    });
    return out;
  }

  function initDisplay(containerId, lat, lon, polygon) {
    loadLeaflet().then(function (ok) {
      if (!ok) return;
      var el = document.getElementById(containerId);
      if (!el) return;
      var pts = normalizePolygon(polygon).map(function (p) {
        var g = toGcj(p[0], p[1]);
        return [g.lat, g.lon];
      });
      var center;
      if (pts.length >= 3) {
        var la = 0, lo = 0;
        pts.forEach(function (p) { la += p[0]; lo += p[1]; });
        center = [la / pts.length, lo / pts.length];
      } else if (validateLatLon(lat, lon)) {
        var g = toGcj(lat, lon);
        center = [g.lat, g.lon];
      } else {
        center = DEFAULT_CENTER;
      }

      if (displayMap) { try { displayMap.remove(); } catch (e) {} displayMap = null; }
      displayMap = L.map(containerId, { zoomControl: true, scrollWheelZoom: false }).setView(center, DEFAULT_ZOOM);
      L.tileLayer(OSM_TILE, { subdomains: ['1', '2', '3', '4'], attribution: '© 高德地图', maxZoom: 18 }).addTo(displayMap);

      if (pts.length >= 3) {
        var poly = L.polygon(pts, {
          color: '#3f8f56', weight: 2, fillColor: '#3f8f56', fillOpacity: 0.2
        }).addTo(displayMap);
        try { displayMap.fitBounds(poly.getBounds(), { padding: [18, 18] }); } catch (e) {}
      } else if (validateLatLon(lat, lon)) {
        L.marker(center, { icon: getMarkerIcon() }).addTo(displayMap);
      }
      setTimeout(function () { displayMap.invalidateSize(); }, 100);
    });
  }

  var api = {
    init: init,
    open: open,
    close: close,
    initDisplay: initDisplay,
    isReady: isReady,
    validateLatLon: validateLatLon,
    getCurrentLocation: getCurrentLocation,
    polygonAreaSqm: polygonAreaSqm,
    wgs84ToGcj02: wgs84ToGcj02,
    gcj02ToWgs84: gcj02ToWgs84
  };

  if (typeof window !== 'undefined') {
    window.LocationPicker = api;
    if (document.readyState !== 'loading') { init(); }
    else { document.addEventListener('DOMContentLoaded', init); }
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      validateLatLon: validateLatLon,
      polygonAreaSqm: polygonAreaSqm,
      wgs84ToGcj02: wgs84ToGcj02,
      gcj02ToWgs84: gcj02ToWgs84
    };
  }
})();

/* ==== components/plot-3d/plot-3d.js ==== */

(function () {
  var LIB = {
    js: '../assets/maplibre/maplibre-gl.js',
    css: '../assets/maplibre/maplibre-gl.css'
  };
  var M_PER_MU = 666.6667;
  var loading = null;
  var state = null;

  function loadLib() {
    if (window.maplibregl) return Promise.resolve(window.maplibregl);
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      var css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = LIB.css;
      document.head.appendChild(css);
      var s = document.createElement('script');
      s.src = LIB.js;
      s.async = true;
      s.onload = function () { resolve(window.maplibregl); };
      s.onerror = function () { reject(new Error('地图库加载失败')); };
      document.head.appendChild(s);
    });
    return loading;
  }

  function style() {
    var sat = ['01', '02', '03', '04'].map(function (s) {
      return 'https://webst' + s + '.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}';
    });
    var anno = ['01', '02', '03', '04'].map(function (s) {
      return 'https://webst' + s + '.is.autonavi.com/appmaptile?style=8&x={x}&y={y}&z={z}';
    });
    return {
      version: 8,
      sources: {
        sat: { type: 'raster', tiles: sat, tileSize: 256, maxzoom: 18, attribution: '影像 © 高德地图' },
        anno: { type: 'raster', tiles: anno, tileSize: 256, maxzoom: 18 },
        dem: {
          type: 'raster-dem',
          tiles: ['https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png'],
          encoding: 'terrarium',
          tileSize: 256,
          maxzoom: 14,
          attribution: '地形 © AWS Terrain Tiles'
        }
      },
      layers: [
        { id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-brightness-max': 0.92 } },
        { id: 'anno', type: 'raster', source: 'anno', paint: { 'raster-opacity': 0.85 } }
      ],
      terrain: { source: 'dem', exaggeration: 1.4 }
    };
  }

  function ringAreaSqm(ring) {
    if (!ring || ring.length < 3) return 0;
    var R = 6378137, area = 0, n = ring.length;
    for (var i = 0; i < n; i++) {
      var p1 = ring[i], p2 = ring[(i + 1) % n];
      area += (p2[0] - p1[0]) * Math.PI / 180 *
        (2 + Math.sin(p1[1] * Math.PI / 180) + Math.sin(p2[1] * Math.PI / 180));
    }
    return Math.abs(area * R * R / 2);
  }

  function ringPerimeter(ring) {
    if (!ring || ring.length < 2) return 0;
    var R = 6378137, sum = 0;
    for (var i = 0; i < ring.length; i++) {
      var a = ring[i], b = ring[(i + 1) % ring.length];
      var dLat = (b[1] - a[1]) * Math.PI / 180;
      var dLng = (b[0] - a[0]) * Math.PI / 180;
      var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(a[1] * Math.PI / 180) * Math.cos(b[1] * Math.PI / 180) *
        Math.sin(dLng / 2) * Math.sin(dLng / 2);
      sum += 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
    }
    return sum;
  }

  function centroid(ring) {
    var lat = 0, lon = 0;
    for (var i = 0; i < ring.length; i++) { lon += ring[i][0]; lat += ring[i][1]; }
    return { lat: lat / ring.length, lon: lon / ring.length };
  }

  function fmt(n, d) {
    return Number(n).toFixed(d == null ? 1 : d);
  }

  function buildOverlay() {
    var wrap = document.createElement('div');
    wrap.className = 'p3d-overlay';
    wrap.innerHTML =
      '<div class="p3d-panel">' +
      '  <div class="p3d-head">' +
      '    <div><div class="p3d-title">3D 框选地块</div>' +
      '    <div class="p3d-sub">拖动地图看地形起伏；单击加顶点，双击闭合</div></div>' +
      '    <button type="button" class="p3d-close" aria-label="关闭">×</button>' +
      '  </div>' +
      '  <div class="p3d-map" id="p3d-map"></div>' +
      '  <div class="p3d-hud">' +
      '    <div class="p3d-stat"><span class="k">顶点</span><span class="v" data-k="n">0</span></div>' +
      '    <div class="p3d-stat"><span class="k">面积</span><span class="v" data-k="area">—</span></div>' +
      '    <div class="p3d-stat"><span class="k">周长</span><span class="v" data-k="peri">—</span></div>' +
      '    <div class="p3d-stat"><span class="k">海拔</span><span class="v" data-k="elev">—</span></div>' +
      '  </div>' +
      '  <div class="p3d-tools">' +
      '    <button type="button" class="p3d-btn" data-act="undo">撤销一点</button>' +
      '    <button type="button" class="p3d-btn" data-act="clear">清空重画</button>' +
      '    <button type="button" class="p3d-btn" data-act="reset">复位视角</button>' +
      '    <button type="button" class="p3d-btn" data-act="tilt">切换俯视/倾斜</button>' +
      '  </div>' +
      '  <div class="p3d-foot">' +
      '    <div class="p3d-hint" data-k="hint">至少 3 个顶点才能生成地块</div>' +
      '    <div class="p3d-actions">' +
      '      <button type="button" class="p3d-btn ghost" data-act="cancel">取消</button>' +
      '      <button type="button" class="p3d-btn primary" data-act="done" disabled>用这块地</button>' +
      '    </div>' +
      '  </div>' +
      '</div>';
    document.body.appendChild(wrap);
    return wrap;
  }

  function open(opts) {
    opts = opts || {};
    loadLib().then(function (maplibregl) {
      var wrap = buildOverlay();
      var mapEl = wrap.querySelector('#p3d-map');
      var hint = wrap.querySelector('[data-k="hint"]');
      var doneBtn = wrap.querySelector('[data-act="done"]');
      var center = opts.center || { lat: 35.07, lon: 116.31 };
      var vertices = (opts.polygon || []).map(function (p) {
        return Array.isArray(p) ? [Number(p[1]), Number(p[0])] : [Number(p.lon), Number(p.lat)];
      });
      var closed = vertices.length >= 3;
      var tilted = true;

      var map = new maplibregl.Map({
        container: mapEl,
        style: style(),
        center: [center.lon, center.lat],
        zoom: opts.zoom || 15.2,
        pitch: 55,
        bearing: -18,
        maxPitch: 75,
        attributionControl: { compact: true }
      });
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
      map.addControl(new maplibregl.ScaleControl({ maxWidth: 90, unit: 'metric' }), 'bottom-left');

      map.on('load', function () {
        map.addSource('draw', {
          type: 'geojson',
          data: emptyFC()
        });
        map.addLayer({
          id: 'draw-fill', type: 'fill', source: 'draw',
          filter: ['==', ['get', 'kind'], 'polygon'],
          paint: { 'fill-color': '#2f7d4f', 'fill-opacity': 0.28 }
        });
        map.addLayer({
          id: 'draw-line', type: 'line', source: 'draw',
          filter: ['in', ['get', 'kind'], ['literal', ['polygon', 'line']]],
          paint: { 'line-color': '#ffd75e', 'line-width': 2.2, 'line-dasharray': [2, 1] }
        });
        map.addLayer({
          id: 'draw-point', type: 'circle', source: 'draw',
          filter: ['==', ['get', 'kind'], 'point'],
          paint: {
            'circle-radius': 5, 'circle-color': '#fff',
            'circle-stroke-color': '#2f7d4f', 'circle-stroke-width': 2
          }
        });
        refresh();
        if (vertices.length >= 3) map.fitBounds(boundsOf(vertices), { padding: 60, pitch: 55, duration: 0 });
      });

      function emptyFC() { return { type: 'FeatureCollection', features: [] }; }

      function boundsOf(v) {
        var b = new maplibregl.LngLatBounds();
        v.forEach(function (p) { b.extend(p); });
        return b;
      }

      function fc() {
        var features = [];
        var ring = vertices.slice();
        if (closed && ring.length >= 3) {
          var poly = ring.concat([ring[0]]);
          features.push({ type: 'Feature', properties: { kind: 'polygon' }, geometry: { type: 'Polygon', coordinates: [poly] } });
        } else if (ring.length >= 2) {
          features.push({ type: 'Feature', properties: { kind: 'line' }, geometry: { type: 'LineString', coordinates: ring } });
        }
        ring.forEach(function (p) {
          features.push({ type: 'Feature', properties: { kind: 'point' }, geometry: { type: 'Point', coordinates: p } });
        });
        return { type: 'FeatureCollection', features: features };
      }

      function refresh() {
        var src = map.getSource('draw');
        if (src) src.setData(fc());
        var sqm = closed ? ringAreaSqm(vertices) : 0;
        wrap.querySelector('[data-k="n"]').textContent = String(vertices.length);
        wrap.querySelector('[data-k="area"]').textContent = sqm > 0
          ? (sqm >= 10000 ? fmt(sqm / 10000, 2) + ' 公顷' : fmt(sqm, 0) + ' m²') + '（' + fmt(sqm / M_PER_MU, 1) + ' 亩）'
          : '—';
        wrap.querySelector('[data-k="peri"]').textContent = vertices.length >= 2 ? fmt(ringPerimeter(vertices), 0) + ' m' : '—';
        doneBtn.disabled = !closed;
        if (closed) updateElev();
        hint.textContent = closed
          ? '面积按球面多边形计算；点「用这块地」后由后端分析地形与土壤'
          : (vertices.length === 0 ? '单击地图开始描点，双击闭合' : '还需 ' + (3 - vertices.length) + ' 个顶点');
      }

      var lastElevationStats = null;

      function insideRing(point, ring) {
        var x = point[0], y = point[1], inside = false;
        for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
          var cross = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi);
          if (cross) inside = !inside;
        }
        return inside;
      }

      function sampleElevation() {
        if (!map.queryTerrainElevation) return null;
        var points = vertices.slice();
        if (closed && vertices.length >= 3) {
          var c = centroid(vertices);
          points.push([c.lon, c.lat]);
          var b = boundsOf(vertices);
          for (var xi = 1; xi <= 3; xi++) {
            for (var yi = 1; yi <= 3; yi++) {
              var p = [b.getWest() + (b.getEast() - b.getWest()) * xi / 4,
                b.getSouth() + (b.getNorth() - b.getSouth()) * yi / 4];
              if (insideRing(p, vertices)) points.push(p);
            }
          }
        } else {
          var mc = map.getCenter();
          points.push([mc.lng, mc.lat]);
        }
        var values = points.map(function (p) { return map.queryTerrainElevation(p); })
          .filter(function (h) { return h != null && isFinite(h); });
        if (!values.length) return null;
        var min = Math.min.apply(null, values), max = Math.max.apply(null, values);
        var avg = values.reduce(function (a, b) { return a + b; }, 0) / values.length;
        return { min: min, max: max, mean: avg, samples: values.length, source: 'AWS Terrarium DEM', exaggeration: 1.4 };
      }

      function updateElev() {
        var stats = sampleElevation();
        lastElevationStats = stats;
        var el = wrap.querySelector('[data-k="elev"]');
        el.textContent = stats ? fmt(stats.min, 0) + '–' + fmt(stats.max, 0) + ' m · 平均 ' + fmt(stats.mean, 0) + ' m' : 'DEM 加载中';
        el.title = '地块顶点与内部网格采样，共 ' + (stats ? stats.samples : 0) + ' 个有效点；1.4 倍只放大视觉，不改海拔值';
      }

      map.on('moveend', updateElev);
      map.on('idle', updateElev);
      map.on('sourcedata', function () { if (closed) updateElev(); });

      map.doubleClickZoom.disable();
      map.on('click', function (e) {
        if (closed) return;
        vertices.push([e.lngLat.lng, e.lngLat.lat]);
        refresh();
      });
      map.on('dblclick', function (e) {
        e.preventDefault();
        closeRing();
      });

      function closeRing() {
        if (vertices.length < 3) { hint.textContent = '至少 3 个顶点才能闭合'; return; }
        closed = true;
        refresh();
      }

      wrap.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-act]');
        if (!btn) return;
        var act = btn.getAttribute('data-act');
        if (act === 'undo') {
          vertices.pop();
          if (vertices.length < 3) closed = false;
          refresh();
        } else if (act === 'clear') {
          vertices = [];
          closed = false;
          refresh();
        } else if (act === 'reset') {
          map.easeTo({ pitch: tilted ? 55 : 0, bearing: tilted ? -18 : 0, duration: 500 });
        } else if (act === 'tilt') {
          tilted = !tilted;
          map.easeTo({ pitch: tilted ? 55 : 0, bearing: tilted ? -18 : 0, duration: 500 });
        } else if (act === 'cancel') {
          destroy();
        } else if (act === 'done') {
          if (!closed) return;
          var ringLatLon = vertices.map(function (p) {
            return [Number(p[1].toFixed(6)), Number(p[0].toFixed(6))];
          });
          var c = centroid(vertices);
          var sqm = ringAreaSqm(vertices);
          destroy();
          if (opts.onConfirm) {
            opts.onConfirm({
              polygon: ringLatLon,
              center: { lat: Number(c.lat.toFixed(6)), lon: Number(c.lon.toFixed(6)) },
              areaSqm: Math.round(sqm),
              areaMu: Math.round(sqm / M_PER_MU * 10) / 10,
              perimeterM: Math.round(ringPerimeter(vertices)),
              elevation: lastElevationStats,
              mode: 'polygon-3d'
            });
          }
        }
      });

      wrap.querySelector('.p3d-close').addEventListener('click', destroy);

      function onKey(e) { if (e.key === 'Escape') destroy(); }
      document.addEventListener('keydown', onKey);

      function destroy() {
        document.removeEventListener('keydown', onKey);
        try { map.remove(); } catch (err) {}
        wrap.remove();
        state = null;
      }

      state = { map: map, destroy: destroy };
      requestAnimationFrame(function () { map.resize(); });
    }).catch(function (err) {
      alert('3D 地图加载失败：' + (err && err.message ? err.message : '网络异常') + '，可改用普通地图框选');
    });
  }

  function close() { if (state && state.destroy) state.destroy(); }

  if (typeof window !== 'undefined') {
    window.Plot3D = { open: open, close: close, ringAreaSqm: ringAreaSqm };
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ringAreaSqm: ringAreaSqm, ringPerimeter: ringPerimeter };
  }
})();

/* ==== components/voice-input/voice-input.js ==== */

(function () {
  var DIALECT_MAP = {
    '北京': 'zh-CN', '上海': 'zh-CN', '广州': 'zh-CN', '深圳': 'zh-CN',
    '成都': 'zh-CN', '武汉': 'zh-CN', '西安': 'zh-CN', '哈尔滨': 'zh-CN',
    '昆明': 'zh-CN', '乌鲁木齐': 'zh-CN', '拉萨': 'zh-CN',
    '香港': 'zh-HK', '澳门': 'zh-HK', '台北': 'zh-TW',
    '厦门': 'zh-CN', '泉州': 'zh-CN', '汕头': 'zh-CN',
    '南宁': 'zh-CN', '贵阳': 'zh-CN', '长沙': 'zh-CN'
  };

  function getRecognition() {
    var SR = null;
    if (typeof window !== 'undefined') {
      SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
    }
    return SR;
  }

  function getDialect(location) {
    if (!location || typeof location !== 'string') return 'zh-CN';
    for (var key in DIALECT_MAP) {
      if (location.indexOf(key) !== -1) return DIALECT_MAP[key];
    }
    return 'zh-CN';
  }

  function micIcon() {
    return (window.Icons && window.Icons.svg) ? window.Icons.svg('mic') : '';
  }
  function stopIcon() {
    return (window.Icons && window.Icons.svg) ? window.Icons.svg('stop') : '';
  }

  function createVoiceButton(targetInput, opts) {
    var SR = getRecognition();
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'voice-btn';
    btn.setAttribute('aria-label', '语音输入');
    btn.innerHTML = micIcon();

    if (!SR) {
      btn.style.display = 'none';
      return btn;
    }

    var isRecording = false;
    var recognition = null;

    var hintBox = targetInput && targetInput.closest ? targetInput.closest('.field') : null;
    var status = null;

    function showStatus(text) {
      if (!hintBox) return;
      if (!status) {
        status = document.createElement('span');
        status.className = 'voice-status';
        status.setAttribute('role', 'status');
        status.innerHTML = '<span class="voice-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>'
          + '<span class="voice-status-text"></span>';
        hintBox.appendChild(status);
      }
      status.querySelector('.voice-status-text').textContent = text;
      status.hidden = false;
    }

    function hideStatus() { if (status) status.hidden = true; }

    btn.addEventListener('click', function () {
      var errorShown = false;
      if (isRecording) {
        if (recognition) recognition.stop();
        return;
      }
      recognition = new SR();
      var lang = opts && opts.getLocation ? getDialect(opts.getLocation()) : 'zh-CN';
      recognition.lang = lang;
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = function () {
        isRecording = true;
        btn.classList.add('voice-btn--active');
        btn.setAttribute('aria-label', '正在录音，点一下结束');
        btn.innerHTML = stopIcon();
        showStatus('正在聆听…说完点一下结束');
      };

      recognition.onresult = function (event) {
        if (event.results && event.results[0]) {
          var transcript = (event.results[0][0].transcript || '').trim();
          if (!transcript || !targetInput) return;

          var apply = function (result) {
            targetInput.value = result.text;
            targetInput.focus();
            targetInput.dispatchEvent(new Event('input', { bubbles: true }));
            targetInput.dispatchEvent(new Event('change', { bubbles: true }));
            if (result.matched) {
              document.dispatchEvent(new CustomEvent('voice-corrected', {
                detail: { raw: transcript, corrected: result.text, corrections: result.corrections, region: result.region }
              }));
            }
          };

          if (window.Dialect) {
            var addr = '';
            var locEl = document.getElementById('location');
            if (locEl) addr = locEl.value || '';
            window.Dialect.load().then(function () {
              apply(window.Dialect.correct(transcript, addr));
            }).catch(function () {
              apply({ text: transcript, matched: false });
            });
          } else {
            apply({ text: transcript, matched: false });
          }
        }
      };

      recognition.onerror = function (e) {
        btn.classList.remove('voice-btn--active');
        btn.setAttribute('aria-label', '语音输入');
        btn.innerHTML = micIcon();
        isRecording = false;
        var code = e && e.error;
        var msg = code === 'not-allowed' || code === 'service-not-allowed'
          ? '请授权麦克风后重试'
          : code === 'network' ? '离线时语音不可用，可直接打字'
            : '语音识别失败，请重试或打字输入';
        showStatus(msg);
        errorShown = true;
      };

      recognition.onend = function () {
        btn.classList.remove('voice-btn--active');
        btn.setAttribute('aria-label', '语音输入');
        btn.innerHTML = micIcon();
        isRecording = false;
        if (errorShown) setTimeout(hideStatus, 3500);
        else hideStatus();
      };

      try {
        recognition.start();
      } catch (e) {
        isRecording = false;
        btn.innerHTML = micIcon();
        hideStatus();
      }
    });

    return btn;
  }

  function init() {
    var cropInput = document.getElementById('crop');
    var locationInput = document.getElementById('location');
    var yearSel = document.getElementById('date-year');
    var monthSel = document.getElementById('date-month');
    var daySel = document.getElementById('date-day');

    if (cropInput) {
      var btn1 = createVoiceButton(cropInput, {
        getLocation: function () { return locationInput ? locationInput.value : ''; }
      });
      cropInput.parentNode.appendChild(btn1);
    }
    if (locationInput) {
      var btn2 = createVoiceButton(locationInput);
      locationInput.parentNode.appendChild(btn2);
    }
    if (yearSel) {
      var btn3 = createVoiceButton(yearSel, {
        getLocation: function () { return locationInput ? locationInput.value : ''; }
      });
      yearSel.parentNode.appendChild(btn3);
    }
  }

  if (typeof window !== 'undefined') {
    window.VoiceInput = { init: init, createVoiceButton: createVoiceButton, getDialect: getDialect, getRecognition: getRecognition };
    if (document.readyState !== 'loading') { init(); }
    else { document.addEventListener('DOMContentLoaded', init); }
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { getDialect: getDialect, DIALECT_MAP: DIALECT_MAP };
  }
})();

/* ==== components/sidebar/sidebar.js ==== */

(function () {
  var MODULE_ENTRIES = [
    { id: 'calendar', label: '农事日历', icon: 'calendar', implemented: true },
    { id: 'recommend', label: '种植推荐', icon: 'sprout', implemented: true },
    { id: 'disease', label: '病害检查', icon: 'search', implemented: true },
    { id: 'my', label: '我的', icon: 'user', implemented: true, children: [
      { id: 'plots', label: '我的地块', icon: 'pin', implemented: true },
      { id: 'my-crops', label: '我的作物', icon: 'leaf', implemented: true }
    ]},
    { id: 'service', label: '反馈', icon: 'chat', implemented: true },
    { id: 'admin', label: '管理后台', icon: 'gear', implemented: true, adminOnly: true }
  ];

  function iconSvg(name) {
    if (window.Icons && window.Icons.svg) return window.Icons.svg(name);
    return '';
  }

  var currentModule = 'calendar';
  var isAdmin = false;
  var adminChecked = false;

  function findEntry(id) {
    for (var i = 0; i < MODULE_ENTRIES.length; i++) {
      if (MODULE_ENTRIES[i].id === id) return MODULE_ENTRIES[i];
      if (MODULE_ENTRIES[i].children) {
        for (var j = 0; j < MODULE_ENTRIES[i].children.length; j++) {
          if (MODULE_ENTRIES[i].children[j].id === id) return MODULE_ENTRIES[i].children[j];
        }
      }
    }
    return null;
  }

  function renderSidebar() {
    var nav = document.getElementById('sidebar-nav');
    if (!nav) return;
    nav.innerHTML = '';
    MODULE_ENTRIES.forEach(function (entry) {
      if (entry.adminOnly && !isAdmin) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sidebar-item' + (entry.id === currentModule ? ' sidebar-item--active' : '');
      btn.setAttribute('data-module', entry.id);
      btn.setAttribute('aria-label', entry.label);
      btn.innerHTML = '<span class="sidebar-icon">' + iconSvg(entry.icon) + '</span><span class="sidebar-label">' + entry.label + '</span>';
      if (entry.children) {
        btn.addEventListener('click', function () { toggleSubmenu(entry.id); });
        nav.appendChild(btn);
        var sub = document.createElement('div');
        sub.className = 'sidebar-submenu';
        sub.setAttribute('data-parent', entry.id);
        entry.children.forEach(function (child) {
          var childBtn = document.createElement('button');
          childBtn.type = 'button';
          childBtn.className = 'sidebar-item sidebar-item--sub' + (child.id === currentModule ? ' sidebar-item--active' : '');
          childBtn.setAttribute('data-module', child.id);
          childBtn.innerHTML = '<span class="sidebar-icon">' + iconSvg(child.icon) + '</span><span class="sidebar-label">' + child.label + '</span>';
          childBtn.addEventListener('click', function () { switchModule(child.id); });
          sub.appendChild(childBtn);
        });
        nav.appendChild(sub);
      } else {
        btn.addEventListener('click', function () {
          if (entry.id === 'admin') {
            location.href = './admin.html';
            return;
          }
          switchModule(entry.id);
        });
        nav.appendChild(btn);
      }
    });
  }

  function toggleSubmenu(id) {
    var sub = document.querySelector('.sidebar-submenu[data-parent="' + id + '"]');
    if (sub) sub.classList.toggle('sidebar-submenu--open');
  }

  function openParentOf(id) {
    for (var i = 0; i < MODULE_ENTRIES.length; i++) {
      var e = MODULE_ENTRIES[i];
      if (!e.children) continue;
      for (var j = 0; j < e.children.length; j++) {
        if (e.children[j].id === id) {
          var sub = document.querySelector('.sidebar-submenu[data-parent="' + e.id + '"]');
          if (sub) sub.classList.add('sidebar-submenu--open');
          return;
        }
      }
    }
  }

  function switchModule(id) {
    var guard = findEntry(id);
    if (guard && guard.adminOnly && !isAdmin) return;
    currentModule = id;
    try {
      window.dispatchEvent(new CustomEvent('agritime:module-changed', { detail: { module: id } }));
    } catch (e) {
      if (document.createEvent) {
        var ev = document.createEvent('CustomEvent');
        ev.initCustomEvent('agritime:module-changed', true, true, { module: id });
        window.dispatchEvent(ev);
      }
    }
    document.body.classList.toggle('pane-mode', id !== 'calendar');
    openParentOf(id);
    var tp = document.getElementById('timeline-pane');
    if (tp) tp.style.display = 'none';
    document.body.classList.remove('split-active');
    var bk = document.getElementById('home-back');
    if (bk) bk.style.display = 'none';
    var homeMain = document.querySelector('.page--home');
    if (homeMain) {
      homeMain.style.display = (id === 'calendar') ? '' : 'none';
    }
    var nav = document.getElementById('sidebar-nav');
    if (nav) {
      var items = nav.querySelectorAll('.sidebar-item');
      items.forEach(function (item) {
        item.classList.toggle('sidebar-item--active', item.getAttribute('data-module') === id);
      });
    }
    var panes = document.querySelectorAll('.content-pane');
    panes.forEach(function (pane) {
      pane.classList.toggle('content-pane--active', pane.getAttribute('data-module') === id);
    });
    closeDrawer();
  }

  function closeDrawer() {
    var sidebar = document.getElementById('sidebar');
    if (!sidebar) return;
    sidebar.classList.remove('sidebar--open');
    document.body.classList.remove('sidebar-open');
  }

  function toggleDrawer() {
    var sidebar = document.getElementById('sidebar');
    if (!sidebar) return;
    var open = sidebar.classList.toggle('sidebar--open');
    document.body.classList.toggle('sidebar-open', open);
  }

  function initResize() {
    var handle = document.getElementById('sidebar-resize');
    if (!handle) return;
    var MIN = 180, MAX = 320, KEY = 'agritime.sidebar.width';
    var width = MIN;
    try { width = Number(localStorage.getItem(KEY)) || 216; } catch (e) { width = 216; }
    function apply(value, save) {
      width = Math.max(MIN, Math.min(MAX, Math.round(value)));
      document.body.style.setProperty('--sidebar-width', width + 'px');
      handle.setAttribute('aria-valuenow', String(width));
      if (save) { try { localStorage.setItem(KEY, String(width)); } catch (e) {} }
    }
    apply(width, false);
    handle.addEventListener('pointerdown', function (ev) {
      if (window.matchMedia('(max-width: 767px)').matches) return;
      ev.preventDefault();
      var startX = ev.clientX, startWidth = width;
      handle.setPointerCapture(ev.pointerId);
      document.body.classList.add('sidebar-resizing');
      function move(e) { apply(startWidth + e.clientX - startX, false); }
      function up() {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', up);
        document.body.classList.remove('sidebar-resizing');
        apply(width, true);
      }
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
    });
    handle.addEventListener('keydown', function (ev) {
      if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight' && ev.key !== 'Home') return;
      ev.preventDefault();
      apply(ev.key === 'Home' ? MIN : width + (ev.key === 'ArrowRight' ? 8 : -8), true);
    });
  }

  function init() {
    renderSidebar();
    initResize();
    var burger = document.getElementById('sidebar-burger');
    if (burger) burger.addEventListener('click', function (e) {
      e.stopPropagation();
      toggleDrawer();
    });

    document.addEventListener('click', function (e) {
      var sidebar = document.getElementById('sidebar');
      if (!sidebar || !sidebar.classList.contains('sidebar--open')) return;
      if (sidebar.contains(e.target) || (burger && burger.contains(e.target))) return;
      closeDrawer();
    });
    var pane = new URLSearchParams(location.search).get('pane');
    if (pane && findEntry(pane)) currentModule = pane;
    switchModule(currentModule);
    checkAdmin();
  }

  function checkAdmin() {
    if (typeof fetch !== 'function') return;
    fetch('/api/auth/me')
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (d) {
        var user = d && d.data && d.data.user;
        isAdmin = !!(user && user.role === 'admin');
        if (!adminChecked && isAdmin) {
          adminChecked = true;
          renderSidebar();
          switchModule(currentModule);
        }
        adminChecked = true;
      })
      .catch(function () { adminChecked = true; });
  }

  if (typeof window !== 'undefined') {
    window.Sidebar = { init: init, switchModule: switchModule, renderSidebar: renderSidebar, MODULE_ENTRIES: MODULE_ENTRIES };
    if (document.readyState !== 'loading') { init(); }
    else { document.addEventListener('DOMContentLoaded', init); }
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { MODULE_ENTRIES: MODULE_ENTRIES, switchModule: switchModule };
  }
})();

/* ==== shared/utils/timeline-logic.js ==== */

(function () {
  var WEATHER_ICON_MAP = {
    clear: { label: '晴', icon: '☀️' },
    sunny: { label: '晴', icon: '☀️' },
    multiCloud: { label: '多云', icon: '⛅' },
    cloudy: { label: '多云', icon: '⛅' },
    overcast: { label: '阴', icon: '☁️' },
    lightRain: { label: '小雨', icon: '🌦️' },
    rain: { label: '雨', icon: '🌧️' },
    heavyRain: { label: '大雨', icon: '🌧️' },
    storm: { label: '暴雨', icon: '⛈️' },
    thunder: { label: '雷', icon: '⛈️' },
    snow: { label: '雪', icon: '❄️' },
    fog: { label: '雾', icon: '🌫️' },
    windy: { label: '风', icon: '🌬️' },
    gale: { label: '大风', icon: '🌬️' },
    hot: { label: '高温', icon: '🔥' },
    cold: { label: '低温', icon: '🧊' },
    haze: { label: '霾', icon: '😷' }
  };
  var WEATHER_ICON_FALLBACK = { label: '天气', icon: '🌡️' };

  var SUITABILITY_MAP = {
    green: { label: '适宜', class: 'tl-suit-green', tone: 'good' },
    yellow: { label: '谨慎', class: 'tl-suit-yellow', tone: 'warn' },
    red: { label: '不宜', class: 'tl-suit-red', tone: 'bad' }
  };

  var SEVERE_WEATHER_MAP = {
    storm: { label: '暴雨', tip: '强降水易致涝渍与冲刷' },
    heavyRain: { label: '暴雨', tip: '强降水易致涝渍与冲刷' },
    gale: { label: '大风', tip: '大风易致倒伏与飘移' },
    windy: { label: '大风', tip: '大风易致倒伏与飘移' },
    highTemp: { label: '高温', tip: '高温易致灼伤与失水' },
    hot: { label: '高温', tip: '高温易致灼伤与失水' },
    frost: { label: '霜冻', tip: '霜冻易致冻害' },
    cold: { label: '霜冻', tip: '霜冻易致冻害' }
  };

  function normStr(v) {
    return typeof v === 'string' ? v.trim() : '';
  }

  function parseDate(s) {
    var str = normStr(s);
    if (!str) return null;
    var m = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) return null;
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    var dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    return dt;
  }

  function todayOnly() {
    var now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }

  function calcCountdown(festivalDate, today) {
    var target = parseDate(festivalDate);
    if (!target) return { days: null, state: 'invalid' };
    var base;
    if (today instanceof Date) base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    else if (typeof today === 'string') { var t = parseDate(today); base = t || todayOnly(); }
    else base = todayOnly();
    var days = Math.round((target.getTime() - base.getTime()) / 86400000);
    var state = days > 0 ? 'future' : (days === 0 ? 'today' : 'past');
    return { days: days, state: state };
  }

  function getWeatherIcon(type) {
    if (type === null || type === undefined || type === '' || type === 'null') return null;
    var key = String(type);
    var hit = WEATHER_ICON_MAP[key];
    if (hit) return { label: hit.label, icon: hit.icon, known: true };
    return { label: key, icon: WEATHER_ICON_FALLBACK.icon, known: false };
  }

  function getSuitability(value) {
    if (value === null || value === undefined || value === '' || value === 'null') return null;
    var hit = SUITABILITY_MAP[String(value)];
    if (!hit) return null;
    return { label: hit.label, class: hit.class, tone: hit.tone };
  }

  function getSevereAlert(alert) {
    if (alert === null || alert === undefined || alert === '' || alert === 'null') return null;
    if (typeof alert === 'object') {
      var t = alert.type || alert.code || alert.label;
      if (!t) return null;
      var hit = SEVERE_WEATHER_MAP[String(t)];
      return { label: hit ? hit.label : String(t), tip: alert.tip || (hit ? hit.tip : '') };
    }
    var key = String(alert);
    var known = SEVERE_WEATHER_MAP[key];
    if (known) return { label: known.label, tip: known.tip };
    return { label: key, tip: '' };
  }

  function normalizeFactors(input) {
    if (input === null || input === undefined) return [];
    if (typeof input === 'string') {
      var s = input.trim();
      return s ? [s] : [];
    }
    if (Array.isArray(input)) {
      return input
        .map(function (v) { return normStr(v); })
        .filter(function (v) { return v.length > 0; });
    }
    return [];
  }


  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function formatDate(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function addDays(dateStr, days) {
    var d = parseDate(dateStr);
    if (!d) return '';
    d.setDate(d.getDate() + Number(days || 0));
    return formatDate(d);
  }

  function diffDays(a, b) {
    var da = parseDate(a), db = parseDate(b);
    if (!da || !db) return NaN;
    return Math.round((da.getTime() - db.getTime()) / 86400000);
  }

  function nodeKey(node) {
    if (!node) return '';
    if (node.nodeId !== null && node.nodeId !== undefined && node.nodeId !== '') return 'n' + node.nodeId;
    return 'o' + (node.daysAfterSowing != null ? node.daysAfterSowing : '') + '|' + (node.operationType || '');
  }

  function cloneNodes(nodes) {
    return (Array.isArray(nodes) ? nodes : []).map(function (n) { return Object.assign({}, n); });
  }

  function reschedule(nodes, index, newDate) {
    if (!Array.isArray(nodes) || index < 0 || index >= nodes.length) {
      return { ok: false, error: '节点不存在' };
    }
    var target = nodes[index];
    if (!parseDate(target.date)) return { ok: false, error: '该节点没有可调整的具体日期' };
    if (!parseDate(newDate)) return { ok: false, error: '请选择有效日期' };

    var prev = null;
    for (var p = index - 1; p >= 0; p--) {
      if (parseDate(nodes[p].date)) { prev = nodes[p]; break; }
    }
    if (prev && diffDays(newDate, prev.date) < 1) {
      return { ok: false, error: '不能早于上一节点「' + (prev.name || '') + '」（' + prev.date + '），至少间隔 1 天' };
    }

    var delta = diffDays(newDate, target.date);
    var out = cloneNodes(nodes);
    if (delta !== 0) {
      for (var i = index; i < out.length; i++) {
        if (!parseDate(out[i].date)) continue;
        out[i].date = addDays(out[i].date, delta);
      }
    }

    var prevValid = null;
    for (var k = 0; k < out.length; k++) {
      if (!parseDate(out[k].date)) continue;
      if (prevValid && diffDays(out[k].date, prevValid.date) < 0) {
        return { ok: false, error: '调整后节点顺序会倒置，请换一个日期' };
      }
      prevValid = out[k];
    }
    return { ok: true, nodes: out };
  }

  function diffDates(protocolNodes, adjustedNodes) {
    var base = {};
    (protocolNodes || []).forEach(function (n) { base[nodeKey(n)] = n.date; });
    var out = {};
    (adjustedNodes || []).forEach(function (n) {
      var k = nodeKey(n);
      if (base[k] != null && n.date && n.date !== base[k]) out[k] = n.date;
    });
    return out;
  }

  function applyOverrides(nodes, overrides) {
    var out = cloneNodes(nodes);
    if (!overrides || !overrides.dates) return out;
    out.forEach(function (n) {
      var k = nodeKey(n);
      if (overrides.dates[k] == null) return;
      n.date = overrides.dates[k];
      n.rescheduled = true;
      n.manualReschedule = !!(overrides.manual && overrides.manual[k]);
      n.originalDate = (overrides.manual && overrides.manual[k]) || n.date;
    });
    return out;
  }

  function hasOverrides(overrides) {
    return !!(overrides && overrides.dates && Object.keys(overrides.dates).length > 0);
  }

  var api = {
    WEATHER_ICON_MAP: WEATHER_ICON_MAP,
    WEATHER_ICON_FALLBACK: WEATHER_ICON_FALLBACK,
    SUITABILITY_MAP: SUITABILITY_MAP,
    SEVERE_WEATHER_MAP: SEVERE_WEATHER_MAP,
    calcCountdown: calcCountdown,
    getWeatherIcon: getWeatherIcon,
    getSuitability: getSuitability,
    getSevereAlert: getSevereAlert,
    normalizeFactors: normalizeFactors,
    addDays: addDays,
    diffDays: diffDays,
    nodeKey: nodeKey,
    reschedule: reschedule,
    diffDates: diffDates,
    applyOverrides: applyOverrides,
    hasOverrides: hasOverrides
  };

  if (typeof window !== 'undefined') window.TimelineLogic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();

/* ==== components/reminder-center/reminder-center.js ==== */

(function () {
  'use strict';

  var KEY = 'agritime.reminders.center.v1';
  var LEGACY_KEY = 'agritime.reminders.v1';
  var API = '/api/reminders';

  var TYPES = {
    weather: { label: '灾害天气', icon: 'storm', hint: '高温、暴雨、大风等天气预警' },
    disease: { label: '病害风险', icon: 'germ', hint: '高湿或高温时易发的病害' },
    window: { label: '农事适宜窗口', icon: 'partly', hint: '适宜作业的节点与手动设的提醒' },
    sensor: { label: '设备告警', icon: 'thermo', hint: '溶氧、水温、氨氮等传感器超阈值' }
  };
  var LEVELS = {
    high: { label: '高风险', cls: 'rc-high' },
    medium: { label: '中风险', cls: 'rc-medium' },
    low: { label: '低风险', cls: 'rc-low' }
  };

  var state = {
    items: [],
    settings: { weather: true, disease: true, window: true, sensor: true },
    storage: 'local',
    loaded: false,
    entry: null,
    panel: null,
    panelBody: null,
    inlineHost: null
  };

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function daysFromToday(dateStr) {
    if (!dateStr) return 9999;
    var t = new Date(todayStr() + 'T00:00:00');
    var d = new Date(dateStr + 'T00:00:00');
    if (isNaN(d.getTime())) return 9999;
    return Math.round((d - t) / 86400000);
  }

  function safeParse(raw, fallback) {
    try { var v = JSON.parse(raw); return v == null ? fallback : v; } catch (e) { return fallback; }
  }

  function readLocal() {
    var stored = null;
    try { stored = localStorage.getItem(KEY); } catch (e) { /* 隐私模式 */ }
    var data = stored ? safeParse(stored, null) : null;
    var items = data && Array.isArray(data.items) ? data.items : [];
    var settings = Object.assign({ weather: true, disease: true, window: true, sensor: true },
      data && data.settings ? data.settings : {});

    try {
      var legacy = localStorage.getItem(LEGACY_KEY);
      if (legacy) {
        var old = safeParse(legacy, []);
        if (Array.isArray(old)) {
          old.forEach(function (r) {
            if (!r || !r.date) return;
            var id = 'manual|' + (r.crop || '') + '|' + r.date + '|' + (r.name || '');
            if (!items.some(function (x) { return x.id === id; })) {
              items.push({
                id: id, type: 'window', level: 'low',
                title: '节点提醒：' + (r.name || '农事节点'),
                detail: '由旧版「设提醒」迁移而来',
                advice: '按节点规程执行，临近前再刷新一次天气',
                date: r.date, crop: r.crop || '', name: r.name || '',
                nodeKey: r.key || '', source: 'legacy',
                read: false, createdAt: new Date().toISOString()
              });
            }
          });
        }
        localStorage.removeItem(LEGACY_KEY);
      }
    } catch (e) { /* 迁移失败不影响主流程 */ }

    var today = todayStr();
    var cut = new Date();
    cut.setDate(cut.getDate() - 7);
    var cutStr = cut.getFullYear() + '-' + String(cut.getMonth() + 1).padStart(2, '0') + '-' + String(cut.getDate()).padStart(2, '0');
    items = items.filter(function (r) { return !r.date || r.date >= cutStr; });
    return { items: items, settings: settings, today: today };
  }

  function saveLocal() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ items: state.items, settings: state.settings }));
    } catch (e) { /* 隐私模式忽略 */ }
  }

  function visible() {
    return state.items.filter(function (r) {
      return !r.type || state.settings[r.type] !== false;
    }).sort(function (a, b) {
      var rank = { high: 0, medium: 1, low: 2 };
      var ra = rank[a.level] == null ? 2 : rank[a.level];
      var rb = rank[b.level] == null ? 2 : rank[b.level];
      if (ra !== rb) return ra - rb;
      return String(a.date || '').localeCompare(String(b.date || ''));
    });
  }

  function unreadCount() {
    return visible().filter(function (r) { return !r.read; }).length;
  }

  function emit() {
    if (typeof document === 'undefined') return;
    document.dispatchEvent(new CustomEvent('agritime:reminders-changed', {
      detail: { unread: unreadCount(), storage: state.storage }
    }));
    renderEntry();
    if (state.panelBody && state.panel && !state.panel.hidden) renderPanel(state.panelBody);
    if (state.inlineHost) renderPanel(state.inlineHost);
  }

  function applyServer(data) {
    if (!data) return;
    if (Array.isArray(data.items)) state.items = data.items;
    if (data.settings) {
      state.settings = Object.assign({ weather: true, disease: true, window: true, sensor: true }, data.settings);
    }
    state.storage = 'server';
    saveLocal();
    emit();
  }

  function push(actions) {
    saveLocal();
    if (state.storage !== 'server') return Promise.resolve();
    var payload = { items: state.items, settings: state.settings };
    if (actions) payload.actions = actions;
    return fetch(API, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (body) {
        if (body && body.code === 0 && body.data) applyServer(body.data);
      })
      .catch(function () {
        state.storage = 'local';
        emit();
      });
  }

  function load() {
    var local = readLocal();
    state.items = local.items;
    state.settings = local.settings;
    state.loaded = true;
    emit();

    return fetch(API, { credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error('not-logged-in'); return r.json(); })
      .then(function (body) {
        var data = body && body.data;
        if (!data) throw new Error('bad-response');
        var serverItems = Array.isArray(data.items) ? data.items : [];
        var localItems = state.items.slice();
        var localSettings = Object.assign({}, state.settings);
        if (serverItems.length > 0 && localItems.length > 0) {
          var ids = {};
          serverItems.forEach(function (it) { ids[String(it.id)] = true; });
          localItems.forEach(function (it) {
            if (!ids[String(it.id)]) { serverItems.push(it); ids[String(it.id)] = true; }
          });
          data = Object.assign({}, data, { items: serverItems });
        }
        if (serverItems.length === 0 && localItems.length > 0) {
          state.items = localItems;
          state.settings = localSettings;
          state.storage = 'server';
          saveLocal();
          emit();
          return push();
        }
        applyServer(data);
        return state;
      })
      .catch(function () {
        state.storage = 'local';
        emit();
        return state;
      });
  }

  function normalize(item) {
    if (!item || !item.id || !item.title) return null;
    return {
      id: String(item.id).slice(0, 160),
      type: TYPES[item.type] ? item.type : 'window',
      level: LEVELS[item.level] ? item.level : 'low',
      title: String(item.title).slice(0, 200),
      detail: item.detail ? String(item.detail).slice(0, 400) : '',
      advice: item.advice ? String(item.advice).slice(0, 400) : '',
      date: item.date || '',
      crop: item.crop || '',
      plotId: item.plotId || '',
      name: item.name || '',
      nodeKey: item.nodeKey || '',
      source: item.source || 'manual',
      read: !!item.read,
      createdAt: item.createdAt || new Date().toISOString()
    };
  }

  function add(raw, silent) {
    var item = normalize(raw);
    if (!item) return false;
    var idx = -1;
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].id === item.id) { idx = i; break; }
    }
    if (idx >= 0) {
      var keepRead = state.items[idx].read;
      item.read = keepRead;
      item.createdAt = state.items[idx].createdAt || item.createdAt;
      state.items[idx] = item;
      if (!silent) { push(); emit(); }
      return false;
    }
    state.items.push(item);
    if (!silent) {
      push();
      emit(); // 本地降级时 push 不会触发服务端回调，必须自己重渲染
    }
    return true;
  }

  function remove(id) {
    var before = state.items.length;
    state.items = state.items.filter(function (r) { return r.id !== id; });
    if (state.items.length !== before) push({ removeIds: [id] });
    emit();
  }

  function markRead(id) {
    var hit = false;
    state.items.forEach(function (r) { if (r.id === id) { r.read = true; hit = true; } });
    if (hit) push({ readIds: [id] });
    emit();
  }

  function markAllRead() {
    state.items.forEach(function (r) { r.read = true; });
    push({ readAll: true });
    emit();
  }

  function setSetting(type, on) {
    if (!TYPES[type]) return;
    state.settings[type] = !!on;
    push();
    emit();
  }

  function has(id) {
    return state.items.some(function (r) { return r.id === id; });
  }

  function manualId(crop, date, name) {
    return 'manual|' + (crop || '') + '|' + (date || '') + '|' + (name || '');
  }

  function toggleManual(node, crop) {
    if (!node || !node.date) return;
    var id = manualId(crop, node.date, node.name);
    if (has(id)) { remove(id); return false; }
    add({
      id: id, type: 'window', level: 'low',
      title: '节点提醒：' + (node.name || '农事节点'),
      detail: '你在农事日历上给这个节点设了提醒',
      advice: node.copy || node.suggest || '按节点规程执行，临近前再刷新天气判断',
      date: node.date, crop: crop || '', name: node.name || '',
      nodeKey: node.nodeId || '', source: 'manual'
    });
    return true;
  }

  function generateFromTimeline(data) {
    if (!data || !Array.isArray(data.nodes)) return 0;
    var crop = data.cropName || data.requestedCrop || '';
    var count = 0;
    data.nodes.forEach(function (n) {
      if (!n || !n.date) return;
      var ahead = daysFromToday(n.date);
      if (ahead < 0) return;                                  // 过期节点
      if (n.status === 'done' || n.completed) return;           // 已完成节点
      if (n.precision === 'season' || n.certainty === 'planned') return; // 远期只有常年概览，不给某天预警
      var key = n.nodeId || n.operationType || '';

      var alert = (window.TimelineLogic && window.TimelineLogic.getSevereAlert)
        ? window.TimelineLogic.getSevereAlert(n.severeWeatherAlert) : null;
      if (alert || n.status === 'red') {
        var label = alert ? (alert.label || '极端天气') : '天气不宜作业';
        if (add({
          id: 'weather|' + n.date + '|' + key + '|' + (n.name || ''),
          type: 'weather', level: 'high',
          title: label + ' · ' + (n.name || '农事节点'),
          detail: '农事日历在 ' + n.date + ' 的节点判定为' + (n.status === 'red' ? '不宜作业' : '存在极端天气')
            + (n.copy ? '：' + n.copy : '') + '。',
          advice: alert && alert.tip ? alert.tip : '把这项作业顺延到天气转好后再做，不要抢在坏天气前硬干',
          date: n.date, crop: crop, name: n.name || '', nodeKey: String(key), source: 'calendar'
        }, true)) count++;
      }

      var g = n.guidance;
      if (g && g.pest && g.pest.length) {
        var basis = (g.watering && g.watering.basis) ? g.watering.basis : '';
        var wet = /降雨|雨|湿度|高温|无雨且最高/.test(basis);
        if (wet) {
          var p = g.pest[0] || {};
          if (add({
            id: 'disease|' + n.date + '|' + key + '|' + (p.name || ''),
            type: 'disease', level: 'medium',
            title: '病害风险：' + (p.name || '常见病虫害'),
            detail: '节点窗口天气依据「' + basis + '」，这种天气容易诱发'
              + (p.name || '病害') + (p.symptom ? '（典型症状：' + p.symptom + '）' : '') + '。',
            advice: p.prevention || '提前巡查田间，发现初期病斑及时处理，避免雨后高温蔓延',
            date: n.date, crop: crop, name: p.name || '', nodeKey: String(key), source: 'calendar'
          }, true)) count++;
        }
      }

      if (n.status === 'green' && ahead <= 7) {
        if (add({
          id: 'window|' + n.date + '|' + key + '|' + (n.name || ''),
          type: 'window', level: 'low',
          title: '适宜窗口：' + (n.name || '农事节点'),
          detail: '未来 ' + ahead + ' 天内天气条件适宜，可安排「' + (n.name || '该作业') + '」。',
          advice: n.copy || n.suggest || '按节点规程准备农具与用量，作业当天再确认一次天气',
          date: n.date, crop: crop, name: n.name || '', nodeKey: String(key), source: 'calendar'
        }, true)) count++;
      }
    });
    if (count) push();
    emit();
    return count;
  }


  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function ic(name) {
    return (window.Icons && window.Icons.svg) ? window.Icons.svg(name) : '';
  }
  function elIcon(cls, name) {
    var s = document.createElement('span');
    if (cls) s.className = cls;
    s.innerHTML = ic(name);
    return s;
  }

  function renderEntry() {
    if (!state.entry) return;
    var n = unreadCount();
    var badge = state.entry.querySelector('.rc-badge');
    if (badge) {
      badge.textContent = n > 99 ? '99+' : String(n);
      badge.hidden = n === 0;
    }
    state.entry.setAttribute('aria-label', n ? '提醒中心，' + n + ' 条未读' : '提醒中心，暂无未读');
    state.entry.title = state.storage === 'server'
      ? '提醒中心（已同步到账号）' : '提醒中心（当前为本地提醒，未登录或未同步）';
  }

  function renderSettings(host) {
    var box = el('div', 'rc-settings');
    var title = el('div', 'rc-settings-title', '提醒类型');
    box.appendChild(title);
    Object.keys(TYPES).forEach(function (type) {
      var label = el('label', 'rc-switch');
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = state.settings[type] !== false;
      cb.addEventListener('change', function () { setSetting(type, cb.checked); });
      label.appendChild(cb);
      label.appendChild(elIcon('rc-switch-icon', TYPES[type].icon));
      label.appendChild(el('span', 'rc-switch-label', TYPES[type].label));
      label.title = TYPES[type].hint;
      box.appendChild(label);
    });
    host.appendChild(box);

    var meta = el('p', 'rc-storage');
    meta.textContent = state.storage === 'server'
      ? '已同步到账号，换设备也能看到'
      : '当前为本地提醒（未登录或同步不可用），仅保存在这台设备';
    if (state.storage !== 'server') meta.classList.add('rc-storage--local');
    host.appendChild(meta);
  }

  function renderList(host) {
    var list = visible();
    if (!list.length) {
      var empty = el('div', 'rc-empty');
      empty.appendChild(elIcon('rc-empty-icon', 'bell'));
      empty.appendChild(el('p', 'rc-empty-title', '暂时没有提醒'));
      empty.appendChild(el('p', 'rc-empty-hint', '从农事日历生成风险提醒，或在节点上点「设提醒」'));
      host.appendChild(empty);
      return;
    }
    list.forEach(function (r) {
      var lv = LEVELS[r.level] || LEVELS.low;
      var tp = TYPES[r.type] || TYPES.window;
      var row = el('div', 'rc-item' + (r.read ? ' rc-item--read' : '')
        + (r.level === 'high' ? ' rc-item--high' : ''));
      row.appendChild(el('span', 'rc-level ' + lv.cls, lv.label));
      var head = el('div', 'rc-item-head');
      var typeSpan = el('span', 'rc-type');
      typeSpan.innerHTML = ic(tp.icon) + ' ' + tp.label;
      head.appendChild(typeSpan);
      head.appendChild(el('span', 'rc-date', r.date || '无日期'));
      if (window.TimelineLogic && window.TimelineLogic.calcCountdown) {
        var cd = window.TimelineLogic.calcCountdown(r.date);
        head.appendChild(el('span', 'rc-count',
          cd.state === 'today' ? '今天' : cd.state === 'past' ? '已过' : '还有 ' + cd.days + ' 天'));
      }
      row.appendChild(head);
      row.appendChild(el('div', 'rc-item-title', r.title));
      if (r.detail) row.appendChild(el('p', 'rc-item-detail', r.detail));
      if (r.advice) row.appendChild(el('p', 'rc-item-advice', '建议：' + r.advice));

      var ops = el('div', 'rc-item-ops');
      if (!r.read) {
        var readBtn = el('button', 'rc-op', '标为已读');
        readBtn.type = 'button';
        readBtn.addEventListener('click', function () { markRead(r.id); });
        ops.appendChild(readBtn);
      }
      var delBtn = el('button', 'rc-op rc-op--del', '删除');
      delBtn.type = 'button';
      delBtn.addEventListener('click', function () { remove(r.id); });
      ops.appendChild(delBtn);
      row.appendChild(ops);
      host.appendChild(row);
    });
  }

  function renderPanel(host) {
    if (!host) return;
    host.innerHTML = '';
    var bar = el('div', 'rc-toolbar');
    bar.appendChild(el('span', 'rc-unread', '未读 ' + unreadCount() + ' 条'));
    var all = el('button', 'rc-tool-btn', '全部已读');
    all.type = 'button';
    all.disabled = unreadCount() === 0;
    all.addEventListener('click', function () { markAllRead(); });
    bar.appendChild(all);
    host.appendChild(bar);
    renderSettings(host);
    renderList(host);
  }

  function ensurePanel() {
    if (state.panel) return state.panel;
    var panel = el('div', 'rc-panel');
    panel.id = 'reminder-center-panel';
    panel.hidden = true;
    var head = el('div', 'rc-panel-head');
    head.appendChild(el('strong', '', '提醒中心'));
    var close = el('button', 'rc-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', '关闭提醒中心');
    close.addEventListener('click', function () { panel.hidden = true; });
    head.appendChild(close);
    panel.appendChild(head);
    var body = el('div', 'rc-body');
    panel.appendChild(body);
    document.body.appendChild(panel);
    state.panel = panel;
    state.panelBody = body;

    document.addEventListener('click', function (ev) {
      if (panel.hidden) return;
      if (panel.contains(ev.target)) return;
      if (state.entry && state.entry.contains(ev.target)) return;
      panel.hidden = true;
    });
    return panel;
  }

  function mountEntry(host) {
    if (state.entry) return state.entry;
    var parent = host || document.getElementById('sidebar-footer') || document.body;
    var btn = el('button', 'rc-entry');
    btn.type = 'button';
    btn.id = 'reminder-center-entry';
    btn.innerHTML = '<span class="rc-bell" aria-hidden="true">' + ic('bell') + '</span>'
      + '<span class="rc-badge" hidden>0</span>'
      + '<span class="rc-entry-label">提醒</span>';
    btn.addEventListener('click', function () {
      var panel = ensurePanel();
      panel.hidden = !panel.hidden;
      if (!panel.hidden) renderPanel(state.panelBody);
    });
    if (parent.firstChild) parent.insertBefore(btn, parent.firstChild);
    else parent.appendChild(btn);
    state.entry = btn;
    renderEntry();
    return btn;
  }

  function renderInto(host) {
    state.inlineHost = host;
    renderPanel(host);
  }

  function ready() {
    if (!state.readyPromise) state.readyPromise = load();
    return state.readyPromise;
  }

  function init() {
    if (!window.__reminderCenterNoEntry) mountEntry();
    window.addEventListener('storage', function (e) {
      if (e.key !== KEY || !e.newValue) return;
      var local = readLocal();
      state.items = local.items;
      state.settings = local.settings;
      renderEntry();
      if (state.panelBody && state.panel && !state.panel.hidden) renderPanel(state.panelBody);
      if (state.inlineHost) renderPanel(state.inlineHost);
    });
  }

  var api = {
    KEY: KEY, TYPES: TYPES, LEVELS: LEVELS,
    init: init, load: load, ready: ready, mountEntry: mountEntry, renderInto: renderInto,
    list: visible, unreadCount: unreadCount, storage: function () { return state.storage; },
    add: add, remove: remove, markRead: markRead, markAllRead: markAllRead,
    setSetting: setSetting, has: has, manualId: manualId, toggleManual: toggleManual,
    generateFromTimeline: generateFromTimeline
  };

  if (typeof window !== 'undefined') window.ReminderCenter = api;
  if (typeof document !== 'undefined') {
    state.readyPromise = load();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
})();

/* ==== assets/js/user-chip.js ==== */

(function () {
  var API = '/api/auth';

  var AVATARS = ['🌾', '🌱', '🌽', '🍅', '🥕', '🐟', '🐔', '🐮', '🌻', '🍎', '🍚', '🌶️'];

  function ic(name, size) {
    return (window.Icons && window.Icons.svg) ? window.Icons.svg(name, size || 16) : '';
  }

  function pickHost() {
    var footer = document.getElementById('sidebar-footer');
    if (footer) return { el: footer, inSidebar: true };
    var row = document.querySelector('.brand-row');
    if (row) return { el: row, inSidebar: false };
    return null;
  }

  function avatarText(name, avatar) {
    if (avatar) return avatar;
    return (name || '·').trim().charAt(0) || '👤';
  }

  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }


  function art(scene, colors) {
    var sky = colors[0];
    var ink = colors[1];
    var crop = colors[3] || colors[1];   // 穗粒/花瓣本色，比主色更亮
    var head = '<svg viewBox="0 0 76 38" preserveAspectRatio="xMidYMid slice" aria-hidden="true">'
      + '<rect width="76" height="38" fill="' + sky + '"/>';
    function ear(x, baseY, tipY, grain, w) {
      var out = '<path d="M' + x + ' ' + baseY + ' Q' + (x + 1.5) + ' ' + ((baseY + tipY) / 2) + ' '
        + (x - 1) + ' ' + tipY + '" stroke="' + ink + '" stroke-width="' + w + '" fill="none" stroke-linecap="round"/>';
      var n = 4, step = (baseY - tipY) / (n + 1);
      for (var i = 0; i < n; i += 1) {
        var y = baseY - step * (i + 1);
        out += '<ellipse cx="' + (x - 0.6) + '" cy="' + y + '" rx="1.5" ry="2.6" fill="' + grain + '" transform="rotate(-16 ' + (x - 0.6) + ' ' + y + ')"/>'
          + '<ellipse cx="' + (x + 0.6) + '" cy="' + y + '" rx="1.5" ry="2.6" fill="' + grain + '" transform="rotate(16 ' + (x + 0.6) + ' ' + y + ')"/>';
      }
      return out + '<ellipse cx="' + x + '" cy="' + tipY + '" rx="1.5" ry="2.8" fill="' + grain + '"/>';
    }

    if (scene === 'rice') {
      return head
        + '<path d="M0 26 Q19 22 38 26 T76 25 L76 38 L0 38 Z" fill="' + ink + '" opacity="0.14"/>'
        + '<path d="M0 32 Q19 28 38 32 T76 31 L76 38 L0 38 Z" fill="' + ink + '" opacity="0.09"/>'
        + ear(20, 31, 11, crop, 1.5)
        + ear(29, 32, 16, crop, 1.3)
        + ear(54, 32, 13, crop, 1.4)
        + '</svg>';
    }
    if (scene === 'wheat') {
      return head
        + '<path d="M0 28 Q19 24 38 28 T76 27 L76 38 L0 38 Z" fill="' + ink + '" opacity="0.15"/>'
        + ear(24, 33, 10, crop, 1.5)
        + ear(34, 33, 15, crop, 1.3)
        + ear(48, 33, 12, crop, 1.4)
        + '<path d="M24 10 L22 4 M24 10 L26 3 M48 12 L46 6 M48 12 L50 6" stroke="' + crop
        + '" stroke-width="0.9" opacity="0.55" stroke-linecap="round"/>'
        + '</svg>';
    }
    if (scene === 'bloom') {
      function flower(x, y, r) {
        var out = '';
        for (var k = 0; k < 5; k += 1) {
          var a = -Math.PI / 2 + k * Math.PI * 2 / 5;
          out += '<circle cx="' + (x + Math.cos(a) * r).toFixed(2) + '" cy="' + (y + Math.sin(a) * r).toFixed(2) + '" r="' + (r * 0.95).toFixed(2) + '" fill="' + crop + '"/>';
        }
        return out + '<circle cx="' + x + '" cy="' + y + '" r="' + (r * 0.55).toFixed(2) + '" fill="' + ink + '" opacity="0.7"/>';
      }
      return head
        + '<path d="M0 29 Q19 26 38 29 T76 28 L76 38 L0 38 Z" fill="' + ink + '" opacity="0.13"/>'
        + '<path d="M22 34 Q23 28 22 20 M38 35 Q39 29 38 17 M55 34 Q56 28 55 21" stroke="' + ink + '" stroke-width="1.2" fill="none" stroke-linecap="round"/>'
        + flower(22, 17, 3.4) + flower(38, 14, 3.8) + flower(55, 18, 3.2)
        + '</svg>';
    }
    if (scene === 'terrace') {
      return head
        + '<path d="M0 35 H12 V30 H26 V25 H42 V20 H58 V15 H76 V38 H0 Z" fill="' + ink + '" opacity="0.13"/>'
        + '<path d="M0 35 H12 V30 H26 V25 H42 V20 H58 V15 H76" stroke="' + ink
        + '" stroke-width="1.5" fill="none" opacity="0.42" stroke-linejoin="round"/>'
        + '<path d="M0 38 H20 V34 H38 V30 H56 V26 H76" stroke="' + ink
        + '" stroke-width="1.1" fill="none" opacity="0.18"/>'
        + '<path d="M14 30 v-3 M26 25 v-3 M42 20 v-3 M58 15 v-3" stroke="' + crop
        + '" stroke-width="1.1" opacity="0.75" stroke-linecap="round"/>'
        + '</svg>';
    }
    if (scene === 'barn') {
      return head
        + '<path d="M0 30 Q19 27 38 30 T76 29 L76 38 L0 38 Z" fill="' + ink + '" opacity="0.15"/>'
        + '<path d="M30 20 L45 9 L60 20 Z" fill="' + ink + '"/>'
        + '<rect x="33" y="20" width="24" height="13" fill="' + ink + '" opacity="0.82"/>'
        + '<rect x="42" y="25" width="6" height="8" fill="' + sky + '" opacity="0.9"/>'
        + '<path d="M45 8 q2 -4 4 -1 q2 -3 3 1" stroke="' + crop + '" stroke-width="1.2" fill="none" opacity="0.55" stroke-linecap="round"/>'
        + '</svg>';
    }
    if (scene === 'night') {
      return head
        + '<path d="M54 7.6 A6.2 6.2 0 1 0 54 20.4 A7.6 7.6 0 1 1 54 7.6 Z" fill="' + crop + '"/>'
        + '<circle cx="14" cy="9" r="0.9" fill="' + crop + '" opacity="0.7"/>'
        + '<circle cx="26" cy="15" r="0.7" fill="' + crop + '" opacity="0.5"/>'
        + '<circle cx="34" cy="7" r="0.8" fill="' + crop + '" opacity="0.6"/>'
        + '<path d="M0 27 Q19 23 38 27 T76 26 L76 38 L0 38 Z" fill="' + ink + '" opacity="0.2"/>'
        + '<path d="M0 32 Q19 29 38 32 T76 31 L76 38 L0 38 Z" fill="' + ink + '" opacity="0.12"/>'
        + '</svg>';
    }
    if (scene === 'soil') {
      return head
        + '<circle cx="14" cy="9" r="0.8" fill="' + crop + '" opacity="0.5"/>'
        + '<circle cx="30" cy="6" r="0.6" fill="' + crop + '" opacity="0.38"/>'
        + '<circle cx="48" cy="10" r="0.7" fill="' + crop + '" opacity="0.42"/>'
        + '<circle cx="64" cy="6" r="0.9" fill="' + crop + '" opacity="0.5"/>'
        + '<path d="M0 28 Q19 25 38 28 T76 27 L76 38 L0 38 Z" fill="' + ink + '" opacity="0.16"/>'
        + '<path d="M0 33 Q19 30 38 33 T76 32 L76 38 L0 38 Z" fill="' + ink + '" opacity="0.1"/>'
        + '</svg>';
    }
    return '<svg viewBox="0 0 76 38" preserveAspectRatio="xMidYMid slice" aria-hidden="true">'
      + '<rect width="38" height="38" fill="#f4f6f4"/><rect x="38" width="38" height="38" fill="#1b211c"/>'
      + '<circle cx="18" cy="13" r="4.4" fill="#e9b949"/>'
      + '<path d="M0 28 Q19 25 38 28 L38 38 L0 38 Z" fill="#8fae97" opacity="0.55"/>'
      + '<path d="M38 29 Q57 26 76 29 L76 38 L38 38 Z" fill="#4b7a5c" opacity="0.7"/>'
      + '<path d="M52 10.2 A4.4 4.4 0 1 0 52 19 A5.4 5.4 0 1 1 52 10.2 Z" fill="#cfe6d8"/>'
      + '<circle cx="66" cy="9" r="0.9" fill="#cfe6d8"/><circle cx="60" cy="13" r="0.7" fill="#cfe6d8" opacity="0.8"/>'
      + '</svg>';
  }


  function renderLoggedOut(chip, inSidebar) {
    chip.innerHTML = '';
    if (!inSidebar) {
      chip.innerHTML = '<a href="./auth.html">登录 / 注册</a>';
      return;
    }
    var row = el('div', 'user-chip-guest-row');
    var link = document.createElement('a');
    link.className = 'user-chip-entry';
    link.href = './auth.html';
    link.innerHTML = '<span class="user-chip-icon" aria-hidden="true">' + ic('user') + '</span>'
      + '<span class="user-chip-label">登录 / 注册</span>';
    row.appendChild(link);
    var trigger = el('button', 'user-chip-settings');
    trigger.type = 'button';
    trigger.setAttribute('aria-label', '打开设置');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.innerHTML = ic('gear');
    row.appendChild(trigger);
    chip.appendChild(row);

    var menu = buildMenu({ username: '本地数据', role: 'guest', nickname: '游客' }, '游客', '🌱');
    var sections = menu.querySelectorAll('.user-menu-section');
    if (sections[0]) sections[0].remove();
    if (sections[1]) sections[1].remove();
    var sub = menu.querySelector('.user-menu-sub');
    if (sub) sub.textContent = '游客模式 · 数据保存在本机';
    chip.appendChild(menu);
    trigger.addEventListener('click', function (e) {
      e.stopPropagation();
      menu.hidden = !menu.hidden;
      trigger.setAttribute('aria-expanded', String(!menu.hidden));
      if (!menu.hidden) syncMenuState(menu, null, '游客');
    });
    menu.addEventListener('click', function (e) { e.stopPropagation(); });
    document.addEventListener('click', function () { menu.hidden = true; trigger.setAttribute('aria-expanded', 'false'); });
  }


  function renderLoggedIn(chip, user, inSidebar) {
    var name = user.nickname || user.username || '我';
    var avatar = (window.Prefs && window.Prefs.get('avatar')) || '';
    chip.innerHTML = '';

    if (!inSidebar) {
      var safe = el('span', 'user-chip-name');
      safe.textContent = name;
      chip.appendChild(safe);
      return;
    }

    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'user-chip-trigger';
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.innerHTML =
      '<span class="user-chip-avatar" aria-hidden="true"></span>'
      + '<span class="user-chip-name"></span>'
      + '<span class="user-chip-caret" aria-hidden="true">' + ic('chevronDown', 14) + '</span>';
    trigger.querySelector('.user-chip-avatar').textContent = avatarText(name, avatar);
    trigger.querySelector('.user-chip-name').textContent = name;
    chip.appendChild(trigger);

    var menu = buildMenu(user, name, avatar);
    chip.appendChild(menu);

    var menuOpen = false;
    function setOpen(open) {
      menuOpen = open;
      menu.hidden = !open;
      trigger.setAttribute('aria-expanded', String(open));
      trigger.classList.toggle('is-open', open);
      if (open) syncMenuState(menu, user, name);
    }

    trigger.addEventListener('click', function (e) {
      e.stopPropagation();
      setOpen(!menuOpen);
    });

    menu.addEventListener('click', function (e) { e.stopPropagation(); });

    document.addEventListener('click', function (e) {
      if (menuOpen && !chip.contains(e.target)) setOpen(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && menuOpen) setOpen(false);
    });
  }

  function preferenceToggle(pref, label, note) {
    var item = el('div', 'user-menu-item user-menu-item--block');
    item.innerHTML = '<span class="user-menu-icon">' + ic(pref === 'elder' ? 'font' : 'chat') + '</span>'
      + '<span class="user-menu-row-label">' + label + '<span class="user-menu-row-sub">' + note + '</span></span>';
    var sw = el('button', 'switch');
    sw.type = 'button';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('data-pref', pref);
    sw.setAttribute('aria-label', label);
    sw.innerHTML = '<span class="switch-knob"></span>';
    sw.addEventListener('click', function () {
      var on = sw.getAttribute('aria-checked') !== 'true';
      sw.setAttribute('aria-checked', String(on));
      sw.classList.toggle('is-on', on);
      if (window.Prefs) window.Prefs.set(pref, on);
      if (pref === 'elder') {
        document.documentElement.setAttribute('data-font-scale', on ? 'elder' : 'normal');
        try { localStorage.setItem('agritime.fontscale', on ? 'large' : 'normal'); } catch (e) { /* 忽略 */ }
      }
      if (pref === 'assistant') {
        document.dispatchEvent(new CustomEvent('agritime:assistant-changed', { detail: { enabled: on } }));
      }
    });
    item.appendChild(sw);
    return item;
  }

  function buildMenu(user, name, avatar) {
    var menu = el('div', 'user-menu');
    menu.hidden = true;

    var head = el('div', 'user-menu-header');
    head.innerHTML =
      '<span class="user-menu-avatar" aria-hidden="true"></span>'
      + '<div class="user-menu-id">'
      + '<div class="user-menu-name"></div>'
      + '<div class="user-menu-sub"></div>'
      + '</div>';
    head.querySelector('.user-menu-avatar').textContent = avatarText(name, avatar);
    head.querySelector('.user-menu-name').textContent = name;
    head.querySelector('.user-menu-sub').textContent =
      user.username + ' · ' + (user.role === 'admin' ? '管理员' : '普通用户');
    menu.appendChild(head);

    var body = el('div', 'user-menu-body');

    var acct = el('div', 'user-menu-section');
    acct.appendChild(el('div', 'user-menu-section-title', '我的账号'));
    acct.appendChild(menuLink('account.html#pwd-block', 'key', '修改密码'));
    var logout = el('button', 'user-menu-item');
    logout.type = 'button';
    logout.innerHTML = '<span class="user-menu-icon">' + ic('logout') + '</span><span>退出登录</span>';
    logout.addEventListener('click', function () {
      try { localStorage.removeItem('agritime.guest'); } catch (e) { /* 隐私模式忽略 */ }
      fetch(API + '/logout', { method: 'POST' })
        .catch(function () { /* 忽略 */ })
        .then(function () { location.reload(); });
    });
    acct.appendChild(logout);
    body.appendChild(acct);

    var prof = el('div', 'user-menu-section');
    prof.appendChild(el('div', 'user-menu-section-title', '个人'));
    prof.appendChild(menuLink('account.html', 'user', '修改昵称'));

    var avatarItem = el('div', 'user-menu-item user-menu-item--static');
    avatarItem.innerHTML = '<span class="user-menu-icon">' + ic('palette') + '</span><span>头像</span>';
    var picker = el('div', 'avatar-picker');
    AVATARS.forEach(function (a) {
      var b = el('button', 'avatar-opt' + (a === avatar ? ' is-active' : ''));
      b.type = 'button';
      b.textContent = a;
      b.setAttribute('aria-label', '选择头像 ' + a);
      b.addEventListener('click', function () {
        if (window.Prefs) window.Prefs.set('avatar', a);
        refreshAvatar(a);
        picker.querySelectorAll('.avatar-opt').forEach(function (x) { x.classList.remove('is-active'); });
        b.classList.add('is-active');
      });
      picker.appendChild(b);
    });
    var reset = el('button', 'avatar-opt avatar-opt--reset');
    reset.type = 'button';
    reset.textContent = '首字母';
    reset.title = '用昵称首字母做头像';
    if (!avatar) reset.classList.add('is-active');
    reset.addEventListener('click', function () {
      if (window.Prefs) window.Prefs.set('avatar', '');
      refreshAvatar('');
      picker.querySelectorAll('.avatar-opt').forEach(function (x) { x.classList.remove('is-active'); });
      reset.classList.add('is-active');
    });
    picker.appendChild(reset);
    avatarItem.appendChild(picker);
    prof.appendChild(avatarItem);
    body.appendChild(prof);

    var settings = el('div', 'user-menu-section');
    settings.appendChild(el('div', 'user-menu-section-title', '设置'));

    var themeItem = el('div', 'user-menu-item user-menu-item--block');
    themeItem.innerHTML = '<span class="user-menu-icon">' + ic('sun') + '</span><span class="user-menu-row-label">外观主题</span>';
    var grid = el('div', 'theme-grid');
    var THEMES = [
      { id: 'light', label: '稻米白', scene: 'rice', note: '素白底配稻绿，日常看最稳', colors: ['#f5f7f5', '#16a34a', '#ffffff', '#d9a21b'] },
      { id: 'paddy', label: '稻田晨雾', scene: 'rice', note: '清晨水田的青绿，雾气压住饱和度', colors: ['#eef5ef', '#2f7d5d', '#ffffff', '#d9a21b'] },
      { id: 'wheat', label: '麦浪金黄', scene: 'wheat', note: '麦熟时节的麦色，暖而不刺眼', colors: ['#faf4e3', '#9a5f0c', '#fffdf6', '#dda72a'] },
      { id: 'rapeseed', label: '油菜花田', scene: 'bloom', note: '三月油菜花的黄绿撞色', colors: ['#f9f8e2', '#5f7f14', '#fffef6', '#e8b81c'] },
      { id: 'terra', label: '红壤梯田', scene: 'terrace', note: '南方红壤的砖红，土气但有劲', colors: ['#f7ece5', '#a24a2f', '#fffaf7', '#d98918'] },
      { id: 'barn', label: '谷仓木纸', scene: 'barn', note: '谷仓木头与牛皮纸，最像纸的底色', colors: ['#f4e8d6', '#8a5a2b', '#fdf7ec', '#c98a15'] },
      { id: 'dark', label: '夜田墨绿', scene: 'night', note: '夜里下地看，不晃眼', colors: ['#0f1310', '#4ade80', '#161a17', '#f5d489'] },
      { id: 'amoled', label: '黑土深夜', scene: 'soil', note: '纯黑省电，OLED 屏最省', colors: ['#000000', '#22c55e', '#0a0a0a', '#f5d489'] },
      { id: 'system', label: '跟随系统', scene: 'system', note: '系统深色就深色，浅色就浅色', colors: ['#e9e9e9', '#888888', '#ffffff', '#e9b949'] }
    ];
    var currentPref = window.Theme ? window.Theme.get() : 'system';
    THEMES.forEach(function (t) {
      var card = el('button', 'theme-card' + (t.id === currentPref ? ' is-active' : ''));
      card.type = 'button';
      card.setAttribute('data-theme-opt', t.id);
      card.title = t.label + ' · ' + t.note;
      card.setAttribute('aria-label', '主题：' + t.label + '，' + t.note);
      card.appendChild(el('span', 'theme-thumb', art(t.scene, t.colors)));
      card.appendChild(el('span', 'theme-card-label', t.label));
      card.addEventListener('click', function () {
        if (window.Theme) window.Theme.set(t.id);
        grid.querySelectorAll('.theme-card').forEach(function (x) { x.classList.remove('is-active'); });
        card.classList.add('is-active');
      });
      grid.appendChild(card);
    });
    themeItem.appendChild(grid);
    settings.appendChild(themeItem);

    settings.appendChild(preferenceToggle('elder', '长辈模式', '放大字体与操作区域'));
    settings.appendChild(preferenceToggle('assistant', '农事助手', '显示可拖动的问答入口'));

    var locItem = el('div', 'user-menu-item user-menu-item--block');
    locItem.innerHTML =
      '<span class="user-menu-icon">' + ic('locate') + '</span>'
      + '<span class="user-menu-row-label">定位权限<span class="user-menu-row-sub">允许使用定位服务</span></span>';
    var sw = el('button', 'switch');
    sw.type = 'button';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('data-pref', 'location');
    sw.innerHTML = '<span class="switch-knob"></span>';
    sw.addEventListener('click', function () {
      var on = sw.getAttribute('aria-checked') !== 'true';
      sw.setAttribute('aria-checked', String(on));
      sw.classList.toggle('is-on', on);
      if (window.Prefs) window.Prefs.set('location', on);
    });
    locItem.appendChild(sw);
    settings.appendChild(locItem);

    body.appendChild(settings);

    if (user.role === 'admin') {
      var adminSec = el('div', 'user-menu-section');
      adminSec.appendChild(menuLink('admin.html', 'gear', '管理后台'));
      body.appendChild(adminSec);
    }

    menu.appendChild(body);
    return menu;
  }

  function menuLink(href, icon, label) {
    var a = el('a', 'user-menu-item');
    a.href = href;
    a.innerHTML = '<span class="user-menu-icon">' + ic(icon) + '</span><span>' + label + '</span>';
    return a;
  }

  function syncMenuState(menu, user, name) {
    var pref = (window.Theme && window.Theme.get()) || 'system';
    menu.querySelectorAll('.theme-card').forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-theme-opt') === pref);
    });
    menu.querySelectorAll('.switch[data-pref]').forEach(function (sw) {
      var key = sw.getAttribute('data-pref');
      var value = window.Prefs ? window.Prefs.get(key) : key !== 'elder';
      if (key === 'location') value = value !== false;
      if (key === 'assistant') value = value !== false;
      value = value === true;
      sw.setAttribute('aria-checked', String(value));
      sw.classList.toggle('is-on', value);
    });
  }

  function refreshAvatar(avatar) {
    var name = window.__userChipName || '';
    var val = avatarText(name, avatar);
    var chipAvatar = document.querySelector('.user-chip-avatar');
    var menuAvatar = document.querySelector('.user-menu-avatar');
    if (chipAvatar) chipAvatar.textContent = val;
    if (menuAvatar) menuAvatar.textContent = val;
  }


  function init() {
    var host = pickHost();
    if (!host || document.getElementById('user-chip')) return;

    var chip = el('div', 'user-chip' + (host.inSidebar ? ' user-chip--sidebar' : ''));
    chip.id = 'user-chip';
    host.el.appendChild(chip);

    fetch(API + '/me')
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        var user = data && data.data && data.data.user;
        if (!user) {
          renderLoggedOut(chip, host.inSidebar);
          return;
        }
        window.__userChipName = user.nickname || user.username || '我';
        renderLoggedIn(chip, user, host.inSidebar);
      })
      .catch(function () {
        renderLoggedOut(chip, host.inSidebar);
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

/* ==== assets/js/sowing-bridge.js ==== */

(function () {
  window.addEventListener('message', function (e) {
    if (e.origin !== location.origin) return;
    var d = e.data;
    if (!d || d.type !== 'agritime:sowing-confirmed') return;
    window.dispatchEvent(new CustomEvent('agritime:sowing-confirmed', { detail: d.detail || {} }));
  });
})();

/* ==== assets/js/user-sync.js ==== */

(function () {
  var API = '/api/me/data';
  var KEYS = {
    crops: 'agritime.my-crops.v1',
    plots: 'agritime.my-plots.v1',
    sensors: 'agritime.sensors.v1',
    history: 'agritime.history.v1'
  };
  var CONFLICT_KEY = 'agritime.sync.conflicts.v1';
  var CONFLICT_MAX = 50;
  var READ_LIMIT = 200;
  var HISTORY_MAX = 20;
  var DEBOUNCE_MS = 900;
  var RETRY_MS = 30000;

  var enabled = false;
  var timer = null;
  var retryTimer = null;
  var pushing = false;
  var again = false;
  var statusEl = null;

  function readArr(key) {
    try {
      var raw = localStorage.getItem(key);
      var v = raw ? JSON.parse(raw) : [];
      return Array.isArray(v) ? v : [];
    } catch (e) {
      return [];
    }
  }

  function writeArr(key, arr) {
    try {
      localStorage.setItem(key, JSON.stringify(arr));
    } catch (e) {
    }
  }


  function ensureStatusBar() {
    if (statusEl || !document.body) return statusEl;
    statusEl = document.createElement('div');
    statusEl.id = 'agri-sync-status';
    statusEl.className = 'agri-sync-status';
    statusEl.setAttribute('role', 'status');
    statusEl.hidden = true;
    document.body.appendChild(statusEl);
    return statusEl;
  }

  function setStatus(state, text) {
    window.dispatchEvent(new CustomEvent('agritime:sync-status', {
      detail: { state: state, at: new Date().toISOString() }
    }));
    var el = ensureStatusBar();
    if (!el) return;
    if (state === 'synced' || state === 'guest') {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.textContent = text || (state === 'error'
      ? '同步失败：当前为本地数据，网络恢复后会自动重试'
      : '当前为本地数据，尚未同步到账号');
  }


  function recordConflict(dataType, id, loser, winner, source) {
    try {
      var arr = [];
      try { arr = JSON.parse(localStorage.getItem(CONFLICT_KEY) || '[]'); } catch (e) { arr = []; }
      arr.unshift({
        dataType: dataType,
        id: id,
        loserUpdatedAt: String(loser.updatedAt || loser.createdAt || ''),
        winnerUpdatedAt: String(winner.updatedAt || winner.createdAt || ''),
        winner: source || 'remote',
        at: new Date().toISOString()
      });
      localStorage.setItem(CONFLICT_KEY, JSON.stringify(arr.slice(0, CONFLICT_MAX)));
    } catch (e) { /* 留痕失败不影响合并 */ }
  }


  function mergeById(local, remote, idField, dataType) {
    var map = {};
    var order = [];

    function put(rec, source) {
      if (!rec || !rec[idField]) return;
      var id = rec[idField];
      var cur = map[id];
      if (!cur) {
        map[id] = rec;
        order.push(id);
        return;
      }
      var recAt = String(rec.updatedAt || rec.createdAt || '');
      var curAt = String(cur.updatedAt || cur.createdAt || '');
      if (recAt > curAt) {
        recordConflict(dataType, id, cur, rec, source);
        map[id] = rec;
      } else if (curAt > recAt) {
        recordConflict(dataType, id, rec, cur, source === 'local' ? 'remote' : 'local');
      }
    }

    local.forEach(function (r) { put(r, 'local'); });
    remote.forEach(function (r) { put(r, 'remote'); });

    return order
      .map(function (id) { return map[id]; })
      .sort(function (a, b) {
        return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
      });
  }

  function mergeHistory(local, remote) {
    var seen = {};
    var out = [];
    local.concat(remote).forEach(function (r) {
      if (!r) return;
      var k = (r.cropName || '') + '|' + (r.sowDate || '') + '|' + (r.location || '');
      if (seen[k]) return;
      seen[k] = 1;
      out.push(r);
    });
    return out.slice(0, HISTORY_MAX);
  }

  function mergeSensors(local, remote) {
    var map = {};
    var order = [];

    function put(rec) {
      if (!rec || !rec.sensorId) return;
      var id = rec.sensorId;
      if (!map[id]) {
        map[id] = Object.assign({}, rec, { readings: (rec.readings || []).slice() });
        order.push(id);
        return;
      }
      var base = map[id];
      map[id] = Object.assign({}, rec, base, {
        readings: mergeReadings(base.readings, rec.readings)
      });
    }

    local.forEach(put);
    remote.forEach(put);
    return order
      .map(function (id) { return map[id]; })
      .sort(function (a, b) {
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      });
  }

  function mergeReadings(a, b) {
    var seen = {};
    var out = [];
    (a || []).concat(b || []).forEach(function (r) {
      if (!r || !r.at) return;
      var k = String(r.at) + '|' + String(r.value);
      if (seen[k]) return;
      seen[k] = 1;
      out.push(r);
    });
    out.sort(function (x, y) { return String(x.at).localeCompare(String(y.at)); });
    return out.slice(-READ_LIMIT);
  }


  function pull() {
    return fetch(API, { method: 'GET' })
      .then(function (res) {
        if (res.status === 401) {
          enabled = false;
          setStatus('error', '登录已过期，请重新登录后再同步');
          return null;
        }
        return res.ok ? res.json() : null;
      })
      .then(function (d) {
        if (!d || !d.data) return;
        var remote = d.data;

        var crops = mergeById(readArr(KEYS.crops), remote.crops || [], 'recordId', 'crops');
        var plots = mergeById(readArr(KEYS.plots), remote.plots || [], 'plotId', 'plots');
        var sensors = mergeSensors(readArr(KEYS.sensors), remote.sensors || []);
        var history = mergeHistory(readArr(KEYS.history), remote.history || []);

        writeArr(KEYS.crops, crops);
        writeArr(KEYS.plots, plots);
        writeArr(KEYS.sensors, sensors);
        writeArr(KEYS.history, history);

        window.dispatchEvent(new CustomEvent('agritime:data-synced'));
        setStatus('synced');
      })
      .catch(function () {
        setStatus('local');
      });
  }

  function snapshot() {
    return {
      crops: readArr(KEYS.crops),
      plots: readArr(KEYS.plots),
      sensors: readArr(KEYS.sensors),
      history: readArr(KEYS.history),
      updatedAt: new Date().toISOString()
    };
  }

  function push() {
    if (!enabled) return;
    if (pushing) { again = true; return; }
    pushing = true;
    clearTimeout(retryTimer);
    fetch(API, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshot())
    })
      .then(function (res) {
        if (res.status === 401) {
          enabled = false;
          setStatus('error', '登录已过期，请重新登录后再同步');
          return;
        }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        setStatus('synced');
      })
      .catch(function (e) {
        if (!enabled) return;
        setStatus('error');
        retryTimer = setTimeout(push, RETRY_MS);
      })
      .then(function () {
        pushing = false;
        if (again) { again = false; schedule(); }
      });
  }

  function schedule() {
    if (!enabled) return;
    clearTimeout(timer);
    timer = setTimeout(push, DEBOUNCE_MS);
  }


  function hookStore(name, methods) {
    var store = window[name];
    if (!store) return;
    methods.forEach(function (m) {
      var orig = store[m];
      if (typeof orig !== 'function' || orig.__synced) return;
      var wrapped = function () {
        var r = orig.apply(this, arguments);
        schedule();
        return r;
      };
      wrapped.__synced = true;
      store[m] = wrapped;
    });
  }

  function hookStores() {
    hookStore('MyCropsStore', ['add', 'update', 'remove', 'clear']);
    hookStore('MyPlotsStore', ['add', 'update', 'remove', 'clear']);
    hookStore('SensorsStore', ['add', 'remove', 'addReading']);
    hookStore('HistoryStore', ['add', 'remove', 'clear']);
  }

  function boot() {
    if (typeof fetch !== 'function') return;
    fetch('/api/auth/me')
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (d) {
        if (!d || !d.data || !d.data.user) {
          setStatus('guest');
          return;
        }
        enabled = true;
        hookStores();
        pull();
      })
      .catch(function () { /* 接口不可用就当没登录 */ });
  }

  window.addEventListener('online', function () {
    if (!enabled) return;
    pull();
    push();
  });

  window.AgriSync = {
    pull: pull,
    push: push,
    conflicts: function () { return readArr(CONFLICT_KEY); },
    isEnabled: function () { return enabled; }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();

/* ==== assets/js/site-config.js ==== */

(function () {
  window.AgriDefaults = window.AgriDefaults || { lat: 35.07, lon: 116.31 };

  function apply(cfg) {
    window.AgriSiteConfig = cfg;

    if (cfg.searchEnabled === false) {
      var input = document.getElementById('crop');
      if (input) {
        input.disabled = true;
        input.placeholder = '搜索已被管理员关闭，请从推荐列表中选择作物';
        input.setAttribute('aria-disabled', 'true');
      }
      var box = document.getElementById('crop-suggestions');
      if (box) {
        box.innerHTML = '';
        box.classList.remove('open');
      }
      var field = document.getElementById('field-crop');
      if (field && !field.querySelector('.field-locked')) {
        var tip = document.createElement('p');
        tip.className = 'field-locked';
        tip.textContent = '作物搜索已被管理员关闭';
        field.appendChild(tip);
      }
    }

    if (cfg.llmEnabled === false) {
    }
  }

  function boot() {
    if (typeof fetch !== 'function') return;
    fetch('/api/site-config')
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (d) { if (d && d.data) apply(d.data); })
      .catch(function () { /* 拿不到就按默认可用处理 */ });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();

/* ==== assets/js/font-scale.js ==== */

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

  function bind(btn) {
    if (!btn) return;
    function paint() {
      var elder = get() === 'large';
      btn.setAttribute('aria-pressed', elder ? 'true' : 'false');
      btn.classList.toggle('is-active', elder);
      btn.title = elder ? '当前为长辈模式，点击恢复标准字号' : '字太小？点这里切换长辈模式';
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

/* ==== assets/js/a11y.js ==== */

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

  function markDecorative(root) {
    var tiles = root.querySelectorAll('.leaflet-tile, .leaflet-tile-container img');
    for (var t = 0; t < tiles.length; t++) tiles[t].setAttribute('aria-hidden', 'true');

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
      var btn = el.closest('button, a[href], [role="button"]');
      if (btn && !hasVisibleText(btn)) {
        if (!btn.getAttribute('aria-label')) continue;
      }
      el.setAttribute('aria-hidden', 'true');
      if (el.tagName.toLowerCase() === 'svg') {
        el.setAttribute('focusable', 'false');
        if (!el.getAttribute('role')) el.setAttribute('role', 'presentation');
      }
    }
  }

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

  function ensureLandmark() {
    var mains = document.querySelectorAll('main');
    if (!mains.length) return;
    for (var i = 0; i < mains.length; i++) {
      if (!mains[i].id) mains[i].id = i === 0 ? 'main' : 'main-' + (i + 1);
      if (!mains[i].getAttribute('tabindex')) mains[i].setAttribute('tabindex', '-1');
    }
  }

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

/* ==== assets/js/pwa.js ==== */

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

/* ==== assets/js/home-hero.js ==== */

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
