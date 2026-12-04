/**
 * 知农时 · 小程序集中配置（I1）
 *
 * 所有环境相关的可变值只在这里出现一次，避免散落在 app.js / project.config.json / 页面里。
 * 其中 appid 仍由 project.config.json 提供（微信开发者工具只认该文件的字面量），
 * 这里保留一份便于文档与校验脚本核对。
 */
module.exports = {
  // 小程序 AppID：需替换为你自己的值。留空时开发者工具以「游客模式」打开，
  // 可以调试但无法真机预览/上传体验版。project.config.json 的 appid 必须同步修改。
  appid: '',

  // 后端 API 根地址：必须是已备案 HTTPS 域名，并在小程序后台加入 request 合法域名。
  // 开发阶段可在开发者工具勾选「不校验合法域名」后用 http://<ECS-IP> 调试。
  apiBase: 'https://your-domain.example.com',

  // 请求超时（毫秒），与网页端 frontend/assets/js/api.js 的 TIMEOUT_MS 保持一致（I5）。
  timeoutMs: 20000,

  // 定位失败时的兜底坐标，与后端 AppConfig.defaultLat()/defaultLon() 一致（I4）。
  defaultLat: 35.07,
  defaultLon: 116.31
};
