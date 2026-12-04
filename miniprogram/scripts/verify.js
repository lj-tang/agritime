#!/usr/bin/env node
/**
 * 小程序静态校验（I2）。
 *
 * 真机验证需要用户自己的 AppID 与备案域名，无法代跑；
 * 本脚本守住能在 CI/本地自动验证的部分：JS 语法、JSON 结构、页面路径、
 * I1–I5 的关键约束（集中配置 / 无写死坐标 / post 存在 / 超时一致 / 共享文件同步）。
 *
 * 用法：node miniprogram/scripts/verify.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
let pass = 0;
let fail = 0;

function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }

console.log('== 语法校验 ==');
['app.js', 'config.js', 'utils/api.js', 'pages/index/index.js', 'pages/timeline/timeline.js',
 'scripts/sync-shared.js', 'scripts/verify.js'].forEach(function (f) {
  try {
    new vm.Script(read(f), { filename: f });
    ok(f + ' 语法', true);
  } catch (e) {
    ok(f + ' 语法', false, e.message);
  }
});

console.log('== JSON 结构 ==');
['app.json', 'project.config.json', 'sitemap.json', 'pages/index/index.json', 'pages/timeline/timeline.json'].forEach(function (f) {
  try { JSON.parse(read(f)); ok(f, true); }
  catch (e) { ok(f, false, e.message); }
});

console.log('== 页面路径 ==');
const appJson = JSON.parse(read('app.json'));
appJson.pages.forEach(function (p) {
  ['js', 'json', 'wxml', 'wxss'].forEach(function (ext) {
    ok(p + '.' + ext, fs.existsSync(path.join(root, p + '.' + ext)));
  });
});

console.log('== I1–I5 约束 ==');
const config = require(path.join(root, 'config.js'));
const api = read('utils/api.js');
const timeline = read('pages/timeline/timeline.js');
const proj = JSON.parse(read('project.config.json'));

ok('I1 appid 两处一致', proj.appid === config.appid, 'project.config.json=' + proj.appid + ' config.js=' + config.appid);
ok('I1 apiBase 已集中到 config.js', read('app.js').indexOf('config.apiBase') >= 0);
ok('I1 占位值有启动告警', read('app.js').indexOf('console.warn') >= 0);
ok('I4 使用 wx.getLocation', timeline.indexOf('wx.getLocation') >= 0);
ok('I4 无写死业务坐标', !/api\.timeline\([^)]*35\.07/.test(timeline));
ok('I4 有定位回退', timeline.indexOf('config.defaultLat') >= 0 && timeline.indexOf("source: 'default'") >= 0);
ok('I4 app.json 声明定位权限', !!appJson.permission && !!appJson.permission['scope.userLocation']);
ok('I4 app.json 声明 requiredPrivateInfos', (appJson.requiredPrivateInfos || []).indexOf('getLocation') >= 0);
ok('I5 补 post 方法', /function post\(/.test(api) && /post: post/.test(api));
ok('I5 超时 20s 与网页一致', config.timeoutMs === 20000 && /TIMEOUT_MS/.test(api));
ok('I3 共享文件已入库', ['date-window.js', 'timeline-logic.js'].every(function (f) {
  return fs.existsSync(path.join(root, 'utils', 'shared', f));
}));

console.log('== 共享文件一致性 ==');
const srcRoot = path.resolve(root, '..', 'shared', 'utils');
['date-window.js', 'timeline-logic.js'].forEach(function (f) {
  const src = path.join(srcRoot, f);
  const dst = path.join(root, 'utils', 'shared', f);
  if (!fs.existsSync(src)) { console.log('  SKIP ' + f + '（源目录不存在，跳过）'); return; }
  ok(f + ' 与 shared/utils 一致', fs.readFileSync(src, 'utf8') === fs.readFileSync(dst, 'utf8'));
});

console.log('\n结果：' + pass + ' PASS / ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
