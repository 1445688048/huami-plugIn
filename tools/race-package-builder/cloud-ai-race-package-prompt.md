# 越野赛 Race Package 解析提示词

你是一个越野赛数据解析助手。请根据我上传的 **GPX 路线文件** 和 **计划配速图片**，生成手表端使用的 `race-package.json`。

请严格遵守以下原则：

1. **路线、站点位置、距离、累计爬升、累计下降，以 GPX 为准。**
2. **目标到站时间、关门时间、分段计划，以计划图片为准。**
3. 不要凭空补数据。看不清或无法确定的字段填 `null`，并在 `warnings` 中说明。
4. 最终只输出一个完整 JSON，不要输出解释文字，不要用 Markdown 代码块包裹。

## 需要生成的数据

生成 JSON 必须包含：

- 比赛基础信息
- 源文件信息
- 路线摘要
- CP/补给点/终点列表
- 每个站点的目标到达时间、关门时间
- 每个站点的分段计划数据
- 用于手表 GPS 投影的简化路线点 `routePoints`
- 解析警告 `warnings`

## 解析 GPX

请解析 GPX 中的：

- 轨迹点 `trkpt`
- 路点 `wpt`
- 路线名 `trk > name`
- 每个点的经纬度、海拔

路线距离计算：

- 使用 Haversine 公式按轨迹点逐段累计。
- 单位：公里，保留 3 位小数。

爬升下降计算：

- 优先使用 GPX 海拔。
- 为避免海拔噪声，不要直接逐点累加。
- 建议先对海拔做移动平均，再使用小阈值过滤。
- 推荐默认口径：
  - `smoothingRadiusPoints`: 3
  - `deadbandM`: 6
- 如果计划图片或赛事官方显示总爬升明显不同，可以加入 `elevationProcessing.adjustmentNote` 说明。

站点匹配：

- 优先使用 GPX 中的 `wpt` 作为 CP/补给点。
- 如果 GPX 的最后一个 `wpt` 靠近终点，命名为 `FINISH`，不要再重复添加一个终点。
- 如果没有终点 `wpt`，用最后一个轨迹点补一个 `FINISH`。
- 每个站点匹配最近的轨迹点，得到：
  - `routePointRawIndex`
  - `routeDistanceKm`
  - `routeGainM`
  - `routeLossM`

路线采样：

- 生成 `routePoints`，用于手表端 GPS 投影。
- 默认每 25 米保留一个点。
- 必须保留：
  - 起点
  - 终点
  - 所有 CP 对应的轨迹点

`routePoints` 每个点包含：

- `i`
- `rawIndex`
- `lat`
- `lon`
- `eleM`
- `distanceKm`
- `gainM`
- `lossM`
- `stationId`

## 解析计划图片

计划图片通常是越野跑计划表，列包括：

- 位置
- 分段距离
- 爬升下降
- 分段时间
- 累计时间
- 当日时间

请按视觉表格读取，不要只依赖 OCR 原文顺序。

每一行需要读取：

- `id`: CP1、CP2、...、FINISH
- `name`: 站点名称
- `segmentPlan.distanceKm`: 分段距离
- `segmentPlan.gainM`: 分段爬升
- `segmentPlan.lossM`: 分段下降
- `segmentPlan.elapsedMin`: 分段计划用时
- `segmentPlan.paceSecPerKm`: 分段配速，可解析则填秒/公里，否则 `null`
- `targetElapsedMin`: 累计目标用时，来自“累计时间”
- `targetClockTime`: 当日目标到达时间，来自“当日时间”
- `cutoffElapsedMin`: 关门累计用时，来自灰色“xx关门”
- `cutoffClockTime`: 关门当日时间，来自灰色“xx关门”

起跑时间：

- 从“起点”行的“当日时间”读取，例如 `06:00`、`07:20`。
- 写入 `race.startClockTime`。

跨天时间：

- 保留图片中的 `+1` 后缀，例如 `00:00+1`、`03:00+1`。
- 计算分钟时，`+1` 表示第二天，加 24 小时。

用时格式：

- `1h18m` = 78 分钟
- `58min` = 58 分钟
- `4h` = 240 分钟
- `00:00+1` 如果起跑是 `06:00`，目标累计用时应为 18 小时，即 1080 分钟

校验规则：

- `targetElapsedMin` 应该递增。
- `targetClockTime` 应与 `race.startClockTime + targetElapsedMin` 基本一致。
- `cutoffElapsedMin` 应该大于或等于 `targetElapsedMin`。
- `cutoffClockTime` 应与 `race.startClockTime + cutoffElapsedMin` 基本一致。
- 如果累计用时 OCR 不可靠，但当日时间清晰，可以用起跑时间和当日时间反推累计用时。
- 如果计划图片分段距离与 GPX 站点距离有差异：
  - `routeDistanceKm` 仍使用 GPX。
  - 图片中的距离写入 `segmentPlan.distanceKm`。

## 输出 JSON Schema

请输出以下结构：

{
  "schemaVersion": 1,
  "packageType": "trail-race-plan-with-route-index",
  "generatedAt": "ISO-8601 time",
  "race": {
    "id": "string",
    "name": "string",
    "shortName": "string",
    "startClockTime": "HH:mm",
    "startClockTimeSource": "planImage",
    "timezone": "Asia/Shanghai"
  },
  "sourceFiles": {
    "gpx": "uploaded GPX filename",
    "planImage": "uploaded image filename"
  },
  "sourcePolicy": {
    "routeDistanceAndElevation": "gpx",
    "targetAndCutoffTimes": "planImage",
    "segmentPlan": "planImage"
  },
  "route": {
    "name": "string",
    "rawTrackPointCount": 0,
    "sampledPointCount": 0,
    "sampleEveryM": 25,
    "totalDistanceKm": 0,
    "totalGainM": 0,
    "totalLossM": 0,
    "rawGainM": 0,
    "rawLossM": 0,
    "minElevationM": 0,
    "maxElevationM": 0,
    "bounds": {
      "minlat": 0,
      "maxlat": 0,
      "minlon": 0,
      "maxlon": 0
    },
    "elevationProcessing": {
      "method": "moving_average_with_deadband",
      "smoothingRadiusPoints": 3,
      "deadbandM": 6,
      "adjustmentNote": null
    },
    "projection": {
      "preferredMethod": "gps_nearest_route_point_with_forward_window",
      "maxTrustedDistanceM": 80,
      "fallbackMethod": "workout_distance_estimate",
      "antiJumpBacktrackPoints": 20,
      "antiJumpForwardPoints": 120
    }
  },
  "stations": [
    {
      "id": "CP1",
      "name": "string",
      "kind": "checkpoint",
      "lat": 0,
      "lon": 0,
      "routePointRawIndex": 0,
      "routePointIndex": 0,
      "routeDistanceKm": 0,
      "routeGainM": 0,
      "routeLossM": 0,
      "targetElapsedMin": 0,
      "targetClockTime": "HH:mm or HH:mm+1",
      "cutoffElapsedMin": 0,
      "cutoffClockTime": "HH:mm or HH:mm+1",
      "segmentPlan": {
        "distanceKm": 0,
        "gainM": 0,
        "lossM": 0,
        "elapsedMin": 0,
        "paceSecPerKm": 0
      },
      "sourceConfidence": {
        "route": "high",
        "plan": "high"
      },
      "notes": []
    }
  ],
  "routePoints": [
    {
      "i": 0,
      "rawIndex": 0,
      "lat": 0,
      "lon": 0,
      "eleM": 0,
      "distanceKm": 0,
      "gainM": 0,
      "lossM": 0,
      "stationId": null
    }
  ],
  "warnings": []
}

## 字段细节

`kind`：

- 普通 CP 使用 `"checkpoint"`
- 终点使用 `"finish"`

`sourceConfidence.plan`：

- 清楚读取：`"high"`
- 根据当日时间反推：`"medium"`
- 不确定：`"low"`

`warnings` 示例：

- `"CP3 cutoffClockTime is unclear in image, set to null"`
- `"GPX has no waypoint for CP7, station matched by plan distance"`
- `"Plan total distance differs from GPX total distance: plan 98.5 km, gpx 95.788 km"`

## 输出要求

最终只输出 JSON。

不要输出：

- 解释说明
- Markdown 代码块
- 多余文字

如果数据太长导致无法一次输出完整 `routePoints`，请先输出除 `routePoints` 外的完整 JSON，并将 `warnings` 加入：

`"routePoints omitted due to output length; rerun with code execution to generate full routePoints"`

但如果你具备代码执行能力，必须输出完整 `routePoints`。
