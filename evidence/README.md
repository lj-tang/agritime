# 竞赛证据截图目录

本目录存放 `docs/竞赛材料清单.md` 中列出的截图证据。文件命名与清单保持一致：

## M02 研发过程证据
- `codearts-commits.png` — 提交记录截图（或 GitHub 提交历史）
- `codearts-pipeline.png` — 流水线截图（实际用 GitHub Actions，如实注明）
- `codearts-issues.png` — 问题记录截图
- `test-all-final.png` — 全量测试通过截图（后端 214 / 前端 247）
- `e2e-pass.png` — E2E 通过截图

## M03 技术底座证据
- `db-tables.png` — `mysql -e 'SHOW TABLES;' agritime`
- `db-schema.png` — `cat data/store-mysql.sql`
- `mysql-health.png` — `curl /health/detail`
- `cache-ttl.png` — `CacheStore.java` key/TTL 片段
- `degrade-path.png` — `StoreFactory.java` 降级路径片段
- `huawei-ecs.png` — 华为云 ECS 控制台实例列表
- `huawei-monitor.png` — 云监控"操作系统监控"内存/磁盘曲线
  - 注意：左上角区域切到**华东-上海一 `cn-east-3`**（服务器真实区域）

## 功能演示证据
- `home-ui.png` — 首页 UI
- `timeline.png` — 时间线
- `disease.png` — 病害识别
- `plot-aqua.png` — 地块/渔业

> 截图需人工在控制台/浏览器获取后放入本目录。README 本身会被 git 跟踪，使空目录可入库。
