# 知农时 · 微信小程序端（T11）

与网页端共用同一套 `/api/*`，不另开后端分支；核心日期与时间线逻辑复用 `shared/utils`。

## 运行前必须做的两件事（外部凭据，需你本人提供）

以下两项涉及账号与备案域名，代码里**不能也不应该**写死真实值，已收敛到 `miniprogram/config.js` 一处：

1. **AppID**：`project.config.json` 的 `appid` 目前为空，`config.js` 的 `appid` 同步留空。
   留空时微信开发者工具以「游客模式」打开，可调试但**无法真机预览/上传体验版**。
   拿到自己的 AppID 后，两处都要填；真机验证（I2）才能做。
2. **后端域名**：`config.js` 的 `apiBase` 默认是 `https://your-domain.example.com` 占位值。
   需填**已备案 HTTPS 域名**，并在小程序后台 → 开发 → 开发设置 → 服务器域名，把它加进 `request 合法域名`。
   未备案域名（包括直接用 IP）真机上无法访问——这与网页端 HTTPS 限制同源。
   启动时若检测到占位值，控制台会主动告警，避免"白屏但不知原因"。

## 共享逻辑（I3：已修复漂移）

`shared/utils/{date-window,timeline-logic}.js` 的副本已放入 `miniprogram/utils/shared/` 并**纳入版本管理**，
克隆后无需先跑同步脚本即可使用。改动源文件后重跑：

```bash
node miniprogram/scripts/sync-shared.js
```

两处内容若漂移，会在 `git diff` 中直接暴露。

## 已实现的页面

| 页面 | 路径 | 功能 |
| --- | --- | --- |
| 查询 | `pages/index` | 作物输入 + 日期选择 + 按节气推荐起点（`/api/sow-window`） |
| 农事日历 | `pages/timeline` | `/api/timeline`，节点按时间线排布，点击展开四类指导；第 5 天起标注天气为预测数据；顶部显示定位来源 |

## I1–I5 修复记录（2026-12-04）

| 编号 | 处理 |
| --- | --- |
| I1 | AppID / apiBase / 超时 / 默认坐标收敛到 `config.js` 单一来源；占位值启动时 `console.warn`；AppID 仍需用户填（外部凭据，无法代填） |
| I2 | 真机验证仍待用户填 AppID 后进行；本轮补了 `scripts/verify.js` 静态校验（语法/配置/路径/同步一致性），先守住能自动验证的部分 |
| I3 | 同步 `shared/utils` 到 `miniprogram/utils/shared/` 并从 `.gitignore` 移出，纳入版本管理，杜绝漂移与克隆后缺失 |
| I4 | `timeline.js` 用 `wx.getLocation({type:'gcj02'})` 取真实坐标；失败回退到与后端 `AppConfig` 一致的默认坐标，并在页面标注"按默认地点计算"；`app.json` 补 `permission` 与 `requiredPrivateInfos` |
| I5 | `utils/api.js` 补 `post()`，GET/POST 共用 `TIMEOUT_MS=20000`（与网页端 `api.js` 一致），超时错误文案可读 |

## 尚未验证的部分（如实说明）

- 本仓库没有真实小程序 AppID，也**没有在真机上跑过**（I2）：填 AppID 并配置合法域名后，用微信开发者工具「真机调试」验证一次即闭环。
- 登录态与「我的地块 / 我的作物」尚未接入——依赖账号 Cookie，小程序需换 token 方案，属后续工作。
