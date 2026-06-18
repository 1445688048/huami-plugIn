# Zepp 越野赛运动数据小程序需求文档

## 项目目标

开发一个完整的 Zepp OS 小程序，用于越野跑比赛中的运动数据展示。

这个新项目不修改当前已有的运动数据页项目。当前数据页项目仅作为 UI 和计算逻辑参考，新项目重新建立工作区开发。

最终目标：

- 手机端 Zepp 应用设置中准备赛事数据。
- 手机端解析 GPX、填写或生成计划时间。
- 手机端确认后同步赛事包到手表。
- 手表运动中数据页读取赛事包，实时展示越野赛关键数据。
- 支持模拟器测试和真机测试。

## 核心使用场景

比赛前：

1. 用户在 Zepp 手机端进入小程序设置。
2. 导入或粘贴 GPX。
3. 设置赛事名称、起跑时间。
4. 手动填写 CP/补给点计划时间和关门时间。
5. 后续可扩展为上传计划图片并调用云端 AI 解析。
6. 手机端生成并校验赛事包。
7. 用户确认后同步到手表。

比赛中：

1. 用户开启越野跑运动。
2. 在运动数据页切换到本小程序数据页。
3. 手表端读取已同步的赛事包。
4. 根据当前 GPS 和路线投影计算剩余距离、剩余爬升、目标差等。
5. 没有赛事包、没有 GPS、没有运动数据时显示 `-`。

## 技术架构

完整小程序由三部分组成：

### 1. Device App / 手表端

运行在手表上。

职责：

- 提供运动中数据页。
- 读取手机端同步过来的 `race-package`。
- 获取当前运动数据：
  - 运动用时
  - 运动距离
  - 实时配速
  - 心率
- 获取当前 GPS。
- 将当前 GPS 投影到 GPX 路线采样点。
- 计算：
  - 距离下一站
  - 到下一站剩余爬升
  - 下一站目标到达时间
  - 下一站关门时间
  - 距离关门剩余时间
  - 目标差
- 渲染运动数据页。

不在手表端做：

- GPX 全量解析
- 图片识别
- 云端 AI 请求
- 复杂表格编辑

### 2. Settings App / 手机端设置页

运行在 Zepp App 的设备应用设置中。

职责：

- 展示赛事配置界面。
- 输入或导入 GPX。
- 手动编辑 CP 计划时间。
- 设置起跑时间。
- 设置赛事名。
- 触发生成赛事包。
- 展示校验结果。
- 点击同步到手表。

初版优先支持：

- 粘贴 GPX 文本，或导入 GPX 内容。
- 手动填写计划时间。

后续扩展：

- 图片上传/选择。
- 云端 AI 解析计划图。
- 多赛事包管理。

### 3. Side Service / 手机端后台服务

运行在 Zepp App 手机端环境中。

职责：

- 接收 Settings App 的配置。
- 解析 GPX。
- 计算路线距离、爬升、下降。
- 生成路线采样点 `routePoints`。
- 匹配 CP 到 GPX 路线点。
- 合并用户填写的计划时间。
- 生成最终 `race-package`。
- 通过 `settingsStorage` 或通信机制同步给手表端。
- 后续调用云端 AI 解析图片。

## 数据流

```mermaid
flowchart LR
  A["用户在 Zepp 设置页导入 GPX"] --> B["Settings App"]
  C["用户填写计划时间"] --> B
  B --> D["Side Service"]
  D --> E["解析 GPX / 生成 race-package"]
  E --> F["保存到 settingsStorage"]
  F --> G["同步到手表 Device App"]
  G --> H["运动数据页读取 race-package"]
  H --> I["GPS + 路线投影 + 运动数据计算"]
  I --> J["运动中展示"]
```

## race-package 数据结构

最终同步到手表的数据结构建议沿用当前已有格式：

```json
{
  "schemaVersion": 1,
  "packageType": "trail-race-plan-with-route-index",
  "generatedAt": "2026-05-09T00:00:00.000Z",
  "race": {
    "id": "race-id",
    "name": "赛事名称",
    "shortName": "短标题",
    "startClockTime": "06:00",
    "timezone": "Asia/Shanghai"
  },
  "sourcePolicy": {
    "routeDistanceAndElevation": "gpx",
    "targetAndCutoffTimes": "manual_or_ai",
    "segmentPlan": "manual_or_ai"
  },
  "route": {
    "name": "路线名",
    "rawTrackPointCount": 0,
    "sampledPointCount": 0,
    "sampleEveryM": 25,
    "totalDistanceKm": 0,
    "totalGainM": 0,
    "totalLossM": 0,
    "bounds": {
      "minlat": 0,
      "maxlat": 0,
      "minlon": 0,
      "maxlon": 0
    },
    "projection": {
      "preferredMethod": "gps_nearest_route_point_with_forward_window",
      "maxTrustedDistanceM": 80,
      "fallbackMethod": "workout_distance_estimate",
      "antiJumpBacktrackPoints": 20,
      "antiJumpForwardPoints": 120
    }
  },
  "stations": [],
  "routePoints": []
}
```

### stations 字段

每个站点包含：

- `id`: `CP1`、`CP2`、`FINISH`
- `name`
- `kind`: `checkpoint` 或 `finish`
- `lat`
- `lon`
- `routePointIndex`
- `routeDistanceKm`
- `routeGainM`
- `routeLossM`
- `targetElapsedMin`
- `targetClockTime`
- `cutoffElapsedMin`
- `cutoffClockTime`
- `segmentPlan`

### routePoints 字段

每个采样点包含：

- `i`
- `rawIndex`
- `lat`
- `lon`
- `eleM`
- `distanceKm`
- `gainM`
- `lossM`
- `stationId`

## GPX 解析规则

GPX 数据以手机端 Side Service 解析为主。

解析内容：

- `trkpt`
- `wpt`
- `trk > name`
- 经纬度
- 海拔

距离：

- 使用 Haversine 逐段累计。
- 单位 km，保留 3 位小数。

爬升：

- 不直接逐点累加原始海拔。
- 使用平滑 + 死区过滤。
- 默认参数：
  - `smoothingRadiusPoints = 3`
  - `deadbandM = 6`

站点：

- 优先使用 GPX `wpt`。
- 靠近终点的 `wpt` 归一化为 `FINISH`。
- 如果 GPX 没有终点 `wpt`，用最后一个轨迹点补 `FINISH`。

采样：

- 默认每 25 米保留一个点。
- 必须保留起点、终点、所有 CP 点。

## 计划时间设置

初版采用手动填写。

每个 CP 需要填写：

- 目标累计用时
- 目标到达时刻
- 关门累计用时
- 关门时刻

可选填写：

- 分段距离
- 分段爬升
- 分段下降
- 分段用时
- 分段配速

规则：

- 如果填写目标时刻但未填写目标累计用时，可以用起跑时间反推。
- 如果填写关门时刻但未填写关门累计用时，可以用起跑时间反推。
- 支持跨天时间，例如 `00:00+1`。
- 缺失字段保留为 `null`。

## 手表运动数据页展示字段

优先级从高到低：

1. 距离下一站
2. 剩余爬升
3. 下一站名称
4. 目标到站时间
5. 关门时间
6. 当前运动用时
7. 当前运动距离
8. 实时配速
9. 心率
10. GPS/路线状态

无数据时显示：

```text
-
```

不要显示假数据。

## 手表运动数据页布局规格

目标设备优先按圆屏 480x480 设计，例如 Amazfit T-Rex 3 Pro / T-Rex Ultra 2 类设备。

页面原则：

- 第一屏只显示比赛中最重要的数据，不做说明页。
- 视觉重点给“距离下一站”和“剩余爬升”。
- 当前用时、当前距离、配速、心率放在同一行，字号适中，避免三位数距离和长配速挤在一起。
- 避免重复展示同一信息。
- 不显示固定标题，例如“越野计划”；顶部空间用于当前时间和下一站名称。
- 无数据时显示 `-`，不显示模拟值或假数据。

### 推荐 480x480 布局

坐标仅作为初版参考，后续可根据真机截图微调。

```text
┌──────────────────────────────┐
│              14:26           │  y=10 当前手表时间，小字号
│          CP5 约理坦          │  y=34 下一站名称，中间显示
│                              │
│    剩距              剩爬     │  y=76 标签
│   12.4km            620m     │  y=102 主数据，大字号
│                              │
│  目标 13:26 / 1h12           │  y=180
│  关门 18:00 / 5h46           │  y=210
│                              │
│ 用时      距离     配速   心率 │  y=236 标签
│ 6h14     42.3km   9'58  152  │  y=262 数据
│                              │
│ 关门余 5h46      目标差 +12m  │  y=342
│                              │
│ GPS 18m  进度 42.3km         │  y=402 状态
└──────────────────────────────┘
```

### 推荐控件坐标

```text
clock:      x=190 y=12  w=100 h=24  size=20
nextName:   x=70  y=34  w=340 h=34  size=30

label 剩距: x=92  y=76  w=90  h=24  size=20
toNext:     x=40  y=102 w=180 h=66  size=50

label 剩爬: x=306 y=76  w=90  h=24  size=20
climb:      x=258 y=102 w=160 h=66  size=50

target:     x=54  y=182 w=180 h=30  size=22
detail:     x=250 y=182 w=180 h=30  size=22

label 用时: x=56  y=236 w=76  h=24  size=20
elapsed:    x=26  y=262 w=120 h=50  size=31

label 距离: x=160 y=236 w=76  h=24  size=20
distance:   x=132 y=262 w=120 h=50  size=31

label 配速: x=266 y=236 w=76  h=24  size=20
pace:       x=242 y=262 w=110 h=50  size=29

label 心率: x=366 y=236 w=76  h=24  size=20
heartRate:  x=354 y=262 w=88  h=50  size=31

cutoffLeft: x=52  y=342 w=184 h=32  size=23
targetDiff: x=246 y=342 w=184 h=32  size=23

status:     x=78  y=402 w=324 h=26  size=20
```

### 字段展示格式

| 展示字段 | 示例 | 空值 | 说明 |
|---|---:|---:|---|
| 当前时间 | `14:26` | 当前系统时间 | 使用手表系统时间 |
| 下一站 | `CP5 约理坦` | `-` | 当前进度之后的下一个站点 |
| 剩距 | `12.4km` | `-` | 到下一站的路线距离 |
| 剩爬 | `620m` | `-` | 到下一站的累计爬升差 |
| 目标 | `目标 13:26 / 1h12` | `目标 - / -` | 下一站目标到达时刻 / 距目标剩余时间 |
| 关门 | `关门 18:00 / 5h46` | `关门 - / -` | 下一站关门时刻 / 距关门剩余时间 |
| 用时 | `6h14` | `-` | 当前运动用时 |
| 距离 | `42.3km` | `-` | 当前运动累计距离 |
| 配速 | `9'58` | `-` | 当前实时配速 |
| 心率 | `152` | `-` | 当前心率 |
| 关门余 | `关门余 5h46` | `关门余 -` | 冗余强调关门压力 |
| 目标差 | `目标差 +12m` | `目标差 -` | 正数表示慢于/晚于目标，负数表示快于目标 |
| 状态 | `GPS 18m  进度 42.3km` | `估算  进度 -` | GPS/偏离/估算状态 |

### 不显示或弱化的内容

- 不单独显示赛事标题，避免占用空间。
- 不重复显示“目标到站时间”两次。
- 不显示整场总距离、总爬升，比赛中优先看下一站。
- 不显示图片计划中的分段距离/分段爬升，除非后续增加第二页。

## 数据来源和计算规则

本节定义手表端每个展示字段的数据来源。新项目实现时必须按此规则处理，避免“页面看起来有数据，但来源不清楚”。

### 数据来源分类

| 数据类别 | 来源 | 处理位置 |
|---|---|---|
| GPX 轨迹点 | 用户在手机端导入 GPX | Side Service |
| GPX 路点 CP | GPX `wpt` | Side Service |
| 路线累计距离 | GPX `trkpt` Haversine 累计 | Side Service |
| 路线累计爬升 | GPX 海拔平滑 + 死区过滤 | Side Service |
| 计划目标时间 | 手动填写或 AI 图片解析 | Settings App / Side Service |
| 关门时间 | 手动填写或 AI 图片解析 | Settings App / Side Service |
| 当前运动用时 | Zepp 运动数据 API | Device App |
| 当前运动距离 | Zepp 运动数据 API | Device App |
| 当前配速 | Zepp 运动数据 API | Device App |
| 当前心率 | Zepp 运动数据 API | Device App |
| 当前 GPS | Zepp 定位 API | Device App |
| 当前路线进度 | GPS 投影到 `routePoints` | Device App |

### 手机端生成的数据

手机端 Side Service 生成并同步：

- `race`
- `stations`
- `routePoints`
- `route.projection`

其中：

- `stations[].routeDistanceKm` 来自 GPX，不来自图片。
- `stations[].routeGainM` 来自 GPX，不来自图片。
- `stations[].targetElapsedMin` 来自手动计划或 AI 图片解析。
- `stations[].targetClockTime` 来自手动计划或 AI 图片解析。
- `stations[].cutoffElapsedMin` 来自手动计划或 AI 图片解析。
- `stations[].cutoffClockTime` 来自手动计划或 AI 图片解析。
- `stations[].segmentPlan` 可来自图片，但仅作为参考，不用于“剩距/剩爬”的核心计算。

### 手表端实时数据

手表端运动页读取：

- 运动用时 `elapsedMin`
- 运动累计距离 `workoutDistanceKm`
- 实时配速 `pace`
- 心率 `heartRate`
- 当前 GPS `lat/lon`

GPS 正常时：

1. 使用当前 GPS 找最近 `routePoints`。
2. 最近点距离小于 `maxTrustedDistanceM` 时，认为 GPS 可信。
3. 当前进度使用路线点数据：
   - `routeDistanceKm = nearestRoutePoint.distanceKm`
   - `routeGainM = nearestRoutePoint.gainM`

GPS 不可信时：

1. 状态显示 `偏离`。
2. 如果没有可信 GPS，可使用运动累计距离估算 `routeDistanceKm`。
3. `routeGainM` 可以使用运动累计爬升估算。
4. 状态显示 `估算`。

### 展示字段计算公式

```text
next = first station where station.routeDistanceKm > routeDistanceKm + 0.03

toNextKm = next.routeDistanceKm - routeDistanceKm
climbLeftM = next.routeGainM - routeGainM

targetLeftMin = next.targetElapsedMin - elapsedMin
cutoffLeftMin = next.cutoffElapsedMin - elapsedMin

targetDiffMin = elapsedMin - expectedElapsedAtCurrentProgress
```

初版 `目标差` 可简化为：

```text
targetDiffMin = targetLeftMin
```

但最终建议改为按当前位置在线性插值计算：

```text
prev = previous station before current progress
next = next station after current progress
segmentRatio = (routeDistanceKm - prev.routeDistanceKm) / (next.routeDistanceKm - prev.routeDistanceKm)
expectedElapsedAtCurrentProgress =
  prev.targetElapsedMin + segmentRatio * (next.targetElapsedMin - prev.targetElapsedMin)
targetDiffMin = elapsedMin - expectedElapsedAtCurrentProgress
```

这样 `目标差 +12m` 才表示“当前已经比计划慢 12 分钟”，比直接显示到下一站剩余目标时间更准确。

### 空值规则

任何数据缺失、解析失败、运动 API 未返回、GPS 无效时：

- 数字显示 `-`
- 时间显示 `-`
- 组合文案保留标签，例如：
  - `目标 - / -`
  - `关门 - / -`
  - `关门余 -`
  - `目标差 -`

不能显示：

- `undefined`
- `null`
- `NaN`
- 假数据
- 旧赛事残留数据

## 手表端计算逻辑

手表端每隔固定周期更新：

- 建议 10-15 秒一次。

流程：

1. 获取 GPS。
2. 找到最近路线采样点。
3. 使用前后窗口限制搜索，避免跳点。
4. 得到当前路线进度：
   - `routeDistanceKm`
   - `routeGainM`
5. 找到下一个站点。
6. 计算：
   - `toNextKm = next.routeDistanceKm - routeDistanceKm`
   - `climbLeftM = next.routeGainM - routeGainM`
   - `targetLeftMin = next.targetElapsedMin - elapsedMin`
   - `cutoffLeftMin = next.cutoffElapsedMin - elapsedMin`

GPS 不可信时：

- 如果偏离路线超过阈值，显示偏离状态。
- 可以 fallback 到运动累计距离估算。
- 页面上明确显示状态。

## 同步与存储

建议数据同步方式：

1. Settings App 写入配置。
2. Side Service 生成 `race-package`。
3. Side Service 保存到 `settingsStorage`。
4. Device App 启动或运动页加载时读取最新赛事包。
5. 如 `race-package` 太大，需拆分：
   - `raceMeta`
   - `stations`
   - `routePoints` 分片

需要重点验证：

- `settingsStorage` 容量限制。
- 大量 `routePoints` 同步性能。
- 手表端读取大 JSON 的性能。

如果容量不够：

- 降低采样密度，例如 50m。
- routePoints 使用数组压缩格式。
- 分片存储。

## Settings App 初版页面

建议包含：

- 赛事名称
- 短标题
- 起跑时间
- GPX 输入/导入区
- 解析 GPX 按钮
- CP 列表
- 每个 CP 的目标时间/关门时间编辑
- 生成赛事包按钮
- 同步到手表按钮
- 当前赛事包状态

## 开发阶段

### 阶段 1：新项目骨架

- 新建完整 Zepp 小程序。
- 包含 Device App、Settings App、Side Service。
- 保留一个简单手表页面。
- 确认模拟器可以运行。

### 阶段 2：Settings App 手动配置

- 手机设置页输入赛事名、起跑时间。
- 手动添加 CP。
- 手动填写目标时间和关门时间。
- 保存配置。

### 阶段 3：Side Service 解析 GPX

- 粘贴 GPX 文本。
- 解析路线点和路点。
- 生成 stations 和 routePoints。
- 生成 race-package。

### 阶段 4：同步到手表

- 将 race-package 同步给 Device App。
- 手表端读取并缓存。
- 无数据时显示 `-`。

### 阶段 5：运动数据页展示

- 按“手表运动数据页布局规格”实现页面。
- 接入真实运动数据。
- 接入 GPS 路线投影。
- 模拟器和真机验证。

### 阶段 6：云端 AI 图片解析

- Settings App 输入 API Key。
- Side Service 调云端 AI。
- 图片解析成计划 JSON。
- 自动填入 CP 计划时间。

### 阶段 7：多赛事管理

- 保存多个 race-package。
- 选择当前赛事。
- 删除旧赛事。

## 测试计划

### 模拟器测试

- 项目能构建。
- Settings App 页面能打开。
- 手动输入计划能保存。
- race-package 能生成。
- 手表页面无数据时显示 `-`。
- 手表页面读取模拟 race-package 后显示正确站点。

### 真机测试

- Zepp App 中能看到设置页。
- 设置页能保存赛事配置。
- Side Service 能生成并同步 race-package。
- 手表端运动数据页能读取。
- 运动中无 GPS 时显示 `-` 或估算状态。
- 运动中 GPS 正常时能显示下一站数据。

## 当前旧项目保留策略

旧项目路径：

```text
apps/t-rex3-pro-workout
```

旧项目不继续大改。

可复用内容：

- 运动数据页的部分控件坐标和展示思路，但必须按本文档的布局规格重新校准。
- GPS 路线投影算法。
- race-package 数据结构。
- 空数据展示规则。

不直接复用为主项目，以免历史调试代码、假数据、打包静态 JSON 流程影响新架构。

## 关键结论

新项目应该是完整 Zepp 小程序，而不是单独的数据页。

但是运动中展示仍然通过数据页完成。

手机端负责：

- 数据准备
- GPX 解析
- 计划填写
- 数据确认
- 同步

手表端负责：

- 读取已确认数据
- 运动中实时计算
- 页面展示
