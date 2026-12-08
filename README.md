# 知农时 · 农事日历

把「今天该干什么」送到农户手机上：拍一张病叶 → 晚上收到明日农活 → 知道几点干、带什么、几天后能收、这季大概挣多少 → 干完回填，系统用统计和数据证据证明自己有帮助。

零第三方框架：后端是 JDK 自带 HttpServer + 手写 JSON 工具，前端是原生 HTML/CSS/JS（无构建步骤）。

## 目录结构

```
/agritime
├── frontend/pages/       站点页面（nginx 直接指向这里）
│   ├── index.html        首页：今日结论、金刚区、证据条
│   ├── timeline.html     时间线：四段式节点、可信度、回填三态
│   ├── disease.html      病害识别 → 打药日/安全间隔/最早采收
│   ├── aquaculture.html  渔业：塘址/品种/日历/塘况四页签
│   └── dispatch.html     免登录派工只读页（带 token）
├── frontend/assets/      样式与脚本（设计令牌 tokens.css）
├── backend/src/          Java 源码（api / service / compute / store / util）
├── shared/               前后端共享契约与纯函数
├── data/                 规则与数据（作物规程、适宜性、土壤/水体切片、价格快照）
├── deploy/               nginx 配置、部署/运维脚本、数据资产检查
├── docs/                 接口文档、目录说明、规划与评审材料
└── var/                  运行时数据（不入库）：dispatch / completion / aqua / 缓存
```

## 本地启动

```bash
cd /agritime/backend
javac -encoding UTF-8 -d build/classes $(find src -name '*.java')
java -Dfile.encoding=UTF-8 -cp build/classes:/agritime/lib/mariadb-java-client-3.3.3.jar com.cropcalendar.Server
# 另开终端起静态站点（必须带 /assets/ /components/ /shared/ 路径映射，不能直接用 http.server）
python3 deploy/tools/dev-server.py
# 或：node deploy/dev-server.js
```

MariaDB 驱动 jar 位于 `lib/`，被 `.gitignore` 忽略；`deploy/deploy.sh` 首次部署会自动下载，本地缺少时按同样 URL 取 3.3.3 版本。

## 测试命令

```bash
bash deploy/tools/test-all.sh                    # 后端编译 + 回归
node frontend/tests/pages.test.js                # 前端页面断言
npm run test:e2e                                 # Playwright 冒烟（需 node 环境）
python3 deploy/tools/check-data-assets.py        # 数据资产接线（无孤儿）
bash deploy/tools/check-data-reachability.sh     # 25 个数据源逐项 HTTP 实测
bash deploy/tools/restore-drill.sh               # 备份恢复演练（只读）
```

## 数据文件

- `data/region/dataset-catalog.json`：29 条数据集来源、许可、消费者、回退方案
- `data/region/reachability-latest.json`：29 个数据源实测 HTTP 状态（23 可用，其中 2 个需指定域名/跟随跳转；3 受限；3 不可达）
- `data/soil/soil-slices.json`、`data/water/water-landcover-slices.json`：三县 250m / 30m 格点切片
- `data/price/snapshots.json`：公开市场低频价格快照（带市场/品种/日期/来源）
- `backend/crop-protocols.json`：400 套作物规程、3643 个节点

## 环境变量

复制 `/etc/agritime.env` 的字段名作为清单（文件本身不入库）：`STORE_BACKEND`、`STORE_MYSQL_URL/USER/PASSWORD`、`AUTH_ADMIN_PASSWORD`、`LLM_API_KEY/URL/MODEL`、`CORS_ALLOW_ORIGIN`。服务以 `agritime` 账号运行，`var/` 目录需可写。

## 数据引用与合规

- 土壤来自 OpenLandMap 250m 预测栅格，不是取土化验；水体/土地覆盖来自 JRC GSW 2020 与 ESA WorldCover 2021；价格来自公开市场低频快照，不冒充实时。
- 证据服务 `/api/evidence?factorId=…&lat=&lon=` 固定输出值/单位/来源/时间/方法/分辨率/置信度/引用；县外返回「未覆盖 / none」，不返回默认值。
- 地理边界为演示格点，不是行政边界；不导出坐标，不使用 Overpass 作底图。
- 短信与服务号渠道未接入，派工链接可直接转发；盘古大模型未真正调用的接口如实标注，不写进已实现清单。
