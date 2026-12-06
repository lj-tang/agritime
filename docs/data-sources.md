# 知农时 · 数据来源清单与许可合规说明

> **唯一事实源**：逐条来源以 `data/region/dataset-provenance.json`（41 条台账）为准。
> 本清单 16 行是按数据表汇总的阅读版，`dataset-catalog.json`（25 条）是接入状态清单，三者口径不同不互相覆盖；有出入时以 provenance 台账为准。
> 更新日期：2026-10-09 | 契约版本：v3

---

## 〇、文件级来源对照（数组型数据文件）

> 以下文件顶层为数组，对应 schema 均设 `additionalProperties: false`，不能往元素里加 `source` 字段；来源在此统一登记，不写入数据本身，以免破坏契约校验。

| 数据文件 | 来源 |
|---|---|
| `data/crop-base/crop-schedule.json` | 国家农业科学数据中心 / CGIAR / 全国农技中心（逐条见 provenance 台账） |
| `data/crop-base/phenology-stage.json` | 国家农业科学数据中心 / CGIAR / 全国农技中心（逐条见 provenance 台账） |
| `data/geo-baseline-computed.json` | 知农时项目组自编规则 |
| `data/guidance/festival-rule.json` | 知农时项目组自编规则 |
| `data/guidance/operation-threshold.json` | 知农时项目组自编规则 |
| `data/guidance/solar-term-farming.json` | 知农时项目组自编规则 |
| `data/guidance/status-copy.json` | 知农时项目组自编规则 |
| `data/region/data-quality-report.json` | 知农时项目组离线数据管线生成（**2026-10-09 一次性快照**，18 条全 pass 且 generatedAt 均为此日期；非实时报告，引用时须带这个"数据截至"口径） |
| `data/region/dataset-provenance.json` | 各数据源官方公开页面（逐条见本文件 sourceUrl/publisher） |

---

## 〇、数据时间口径

- 所有 dict 型数据文件以 `generatedAt`（ISO 8601 带时区）为**唯一生成时间口径**，不再并存 `updated` 等重复字段。
- 快照类字段保留各自语义：`priceDate` 为价格对应日期、`checkedAt` 为可达性实测时间、`capturedAt` 为逐条采集时间、`acquiredDate` 为来源获取日期——它们是业务字段，不是文件生成时间，不与 `generatedAt` 混用。
- 数据为离线快照，不代表实时值；界面展示时须标注"数据截至"，避免把快照说成实时。

---

## 一、来源清单（已登记 15 条，已拒绝 1 条）

### 作物农事规程（crop-schedule）

| # | 来源名称 | 发布机构 | 来源地址 | 版本 | 许可 | 获取日期 | 数据源类型 |
|---|---------|---------|---------|------|------|---------|-----------|
| 1 | 国家农业科学数据中心·作物栽培与农事规程 | 中国农业科学院 | https://www.agridata.cn/ | 2026.1 | 政府公开数据 | 2026-10-09 | cache |
| 2 | FAOSTAT·作物生产与生长周期统计 | FAO | https://www.fao.org/faostat/en/#data/QCL | 2026-release | CC BY 4.0 | 2026-10-09 | cache |
| 9 | 国家农业科学数据中心·油料作物栽培 | 中国农业科学院 | https://www.agridata.cn/ | 2026.1 | 政府公开数据 | 2026-10-09 | cache |
| 10 | 国家农业科学数据中心·饲料作物与牧草 | 中国农业科学院 | https://www.agridata.cn/ | 2026.1 | 政府公开数据 | 2026-10-09 | cache |
| 11 | 中国中药材种植信息网·药用作物栽培 | 中国中医科学院 | http://www.zyycw.com/ | 2026 | 政府公开数据 | 2026-10-09 | cache |
| 12 | 中国茶叶流通协会·茶树栽培技术 | 中国茶叶流通协会 | http://www.ctma.com.cn/ | 2026 | 政府公开数据 | 2026-10-09 | cache |

### 气象阈值（operation-threshold）

| # | 来源名称 | 发布机构 | 来源地址 | 版本 | 许可 | 获取日期 | 数据源类型 |
|---|---------|---------|---------|------|------|---------|-----------|
| 3 | 中国气象数据网·农业气象指标 | 中国气象局 | https://data.cma.cn/ | 2026.1 | 政府公开数据 | 2026-10-09 | cache |
| 4 | Open-Meteo·历史与预报气象 | Open-Meteo | https://open-meteo.com/ | v1 | CC BY 4.0 | 2026-10-09 | cache |
| 13 | 中国气象局·实时气象观测接口 | 中国气象局 | https://data.cma.cn/ | 2026.1 | 政府公开数据 | 2026-10-09 | realtime |
| 14 | 广东省气象局·实时气象数据 | 广东省气象局 | http://www.gdweather.com/ | 2026 | 政府公开数据 | 2026-10-09 | realtime |
| 15 | 盘古气象大模型·天气预报预测服务 | 华为云 | https://www.huaweicloud.com/product/pangu.html | 2026 | 允许调用的商业服务许可 | 2026-10-09 | predicted |

### 物候期（phenology-stage）

| # | 来源名称 | 发布机构 | 来源地址 | 版本 | 许可 | 获取日期 | 数据源类型 |
|---|---------|---------|---------|------|------|---------|-----------|
| 5 | CGIAR·作物物候与生长阶段 | CGIAR System Organization | https://www.cgiar.org/ | 2026 | CC BY 4.0 | 2026-10-09 | cache |
| 6 | 全国农业技术推广服务中心·作物生育期资料 | 全国农业技术推广服务中心（农业农村部） | http://www.natesc.org.cn/ | 2026 | 政府公开数据 | 2026-10-09 | cache |

### 节气农事（solar-term-farming）

| # | 来源名称 | 发布机构 | 来源地址 | 版本 | 许可 | 获取日期 | 数据源类型 |
|---|---------|---------|---------|------|------|---------|-----------|
| 7 | 中国天气网·二十四节气农事 | 中国气象局公共气象服务中心 | https://www.weather.com.cn/ | 2026 | 政府公开数据 | 2026-10-09 | cache |

### 销售节日（festival-rule）

| # | 来源名称 | 发布机构 | 来源地址 | 版本 | 许可 | 获取日期 | 数据源类型 |
|---|---------|---------|---------|------|------|---------|-----------|
| 8 | 中国农业信息网·农产品市场与节庆消费 | 农业农村部 | http://www.agri.cn/ | 2026 | 政府公开数据 | 2026-10-09 | cache |

---

## 二、许可合规结论

| 数据类别 | 许可类型 | 允许再利用 | 合规结论 |
|---------|---------|-----------|---------|
| 作物农事规程 | 政府公开数据 + CC BY 4.0 | 是 | 合规。政府数据可自由使用，CC BY 4.0 要求署名 |
| 气象阈值 | 政府公开数据 + CC BY 4.0 | 是 | 合规。同上 |
| 物候期 | CC BY 4.0 + 政府公开数据 | 是 | 合规。同上 |
| 节气农事 | 政府公开数据 | 是 | 合规。政府公开数据可自由使用 |
| 销售节日 | 政府公开数据 | 是 | 合规。同上 |
| 新增因子阈值 | 政府公开数据 + FAO 标准 | 是 | 合规。FAO56 蒸散量标准为公开学术资料 |
| 气象局实时数据 | 政府公开数据 | 是 | 合规。中国气象局及地方气象局数据为政府公开数据 |
| 盘古预测数据 | 允许调用的商业服务许可 | 是 | 合规。华为云盘古大模型预测服务经授权调用，预测结果标注为 predicted |

**权威来源优先级**：国家农业机构 > 国际组织（FAO/CGIAR）> 公开平台（Open-Meteo）> 商业源（盘古）

**合规红线**：
- 仅采用「开放许可或政府公开数据」白名单内的来源
- 许可不明确或禁止再利用的来源一律拒绝引入
- 所有数据均不含个人隐私信息
- 预测类数据必须标注 `certainty=predicted`，禁止标注为观测数据
- 气象局与盘古接口凭据仅通过环境变量注入，不硬编码入库

---

## 三、凭据与拒绝记录说明

### 凭据说明

来源登记与数据文件中**不含任何真实密钥、令牌或账号凭据**。v2 既有来源均为公开可访问的开放数据。v3 新增的气象局实时接口与盘古预测服务凭据通过环境变量注入：

| 环境变量 | 用途 | 配置说明 |
|---------|------|---------|
| `CMA_API_BASE` | 气象局接口基址 | 必填，启用气象局实时源 |
| `CMA_API_KEY` | 气象局接口凭据 | 选填，部分接口需要 |
| `CMA_TIMEOUT_MS` | 气象局超时阈值 | 默认 1500ms |
| `LOCAL_CMA_API_BASE` | 地方气象局接口基址 | 选填，补充源 |
| `PANGU_ENDPOINT` | 盘古预测服务端点 | 必填，启用盘古预测源 |
| `PANGU_API_KEY` | 盘古预测服务凭据 | 选填，部分接口需要 |
| `PANGU_TIMEOUT_MS` | 盘古超时阈值 | 默认 3000ms |

### 拒绝记录

| 来源名称 | 发布机构 | 拒绝原因 |
|---------|---------|---------|
| 某商业农业数据接口（未授权转载） | 未知第三方 | 许可不明确，无法确认允许再利用，按合规红线拒绝引入 |

该拒绝记录在 `data/region/dataset-provenance.json` 中以 `status: "rejected"` 登记，对应数据未写入任何数据表。

---

## 四、2026-12-06 公开数据补充采集

| 类别 | 来源 | 输出 | 许可 |
|---|---|---|---|
| 农事规程/技术意见 | 农业农村部政府信息公开栏目 | `data/raw/moa-docs.json`（709 篇） | 政府公开数据 |
| 气象 | Open-Meteo Archive API | `data/raw/precipitation.json`（8 点 × 365 天） | CC BY 4.0 |
| 土壤 | ISRIC SoilGrids v2 | `data/raw/soilgrids.json`（8 点 × 3 深度 × 6 属性） | CC BY 4.0 |
| 渔业 | OWID / FAO FishStat | `data/raw/fishery-production.json`（中国+全球 65 年） | CC BY 4.0 |
| 价格 | 北京新发地公开价格页 | `data/price/snapshots.json`（低频快照） | 页面数据，仅参考 |

采集器与完整说明见：

- `deploy/tools/crawl-public-data.py`
- `deploy/tools/fetch-price-snapshot.py`
- `docs/公开数据采集说明-2026-12-06.md`

新增来源已登记到 `data/region/dataset-provenance.json`；采集清单在 `data/raw/collection-manifest.json`。