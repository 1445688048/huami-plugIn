# GPX 解析为手表路线定位 JSON 指南

## 一句话目标

把 GPX 解析成一个 `race-package.json`，让手表端可以根据当前 GPS 判断用户在路线上的进度，并计算：

- 距离下一站还有多远
- 到下一站还要爬升多少
- 当前处于路线哪个位置
- 下一站目标时间和关门时间

## 核心原则

1. **距离、站点位置、累计爬升、累计下降以 GPX 为准。**
2. **目标时间、关门时间、计划配速可以来自手动输入或计划图片。**
3. **GPX 只在手机端/网页端解析一次。**
4. **手表端不解析 GPX，只读取解析好的 JSON。**
5. **手表端运动中只做 GPS 投影和轻量计算。**

## 输入文件

需要一个 GPX 文件。

GPX 中主要使用：

- `trkpt`: 轨迹点
- `wpt`: 路点，通常对应 CP、补给点、终点
- `trk > name`: 路线名称

## 最终输出

生成一个 `race-package.json`。

核心字段：

```json
{
  "race": {},
  "route": {},
  "stations": [],
  "routePoints": []
}
```

其中最重要的是：

- `stations`: CP/补给点/终点
- `routePoints`: 给手表端 GPS 投影使用的采样路线点

## 解析流程

### 1. 读取 GPX 轨迹点

读取所有 `trkpt`，保留原始顺序。

每个点至少包含：

```json
{
  "rawIndex": 0,
  "lat": 28.643377,
  "lon": 121.272652,
  "eleM": 13
}
```

字段说明：

- `rawIndex`: 该点在原始 GPX 轨迹点数组中的索引
- `lat`: 纬度
- `lon`: 经度
- `eleM`: 海拔，单位米

## 2. 计算累计距离

按 GPX 轨迹顺序逐点计算距离。

推荐使用 Haversine 公式：

```text
segmentDistance = haversine(previousPoint, currentPoint)
totalDistance += segmentDistance
```

给每个轨迹点增加：

```json
{
  "distanceKm": 6.768
}
```

要求：

- 单位：公里
- 保留 3 位小数
- 不要用图片中的距离覆盖 GPX 距离

## 3. 计算累计爬升和下降

不要直接逐点累加原始海拔。

原因：

- GPX 海拔会有噪声
- 直接累加会把 1-2 米的小抖动也算成爬升
- 最终爬升会明显偏高

推荐算法：

1. 对海拔做移动平均平滑
2. 使用死区过滤小波动

默认参数：

```json
{
  "smoothingRadiusPoints": 3,
  "deadbandM": 6
}
```

伪代码：

```js
smoothedElevation = movingAverage(elevation, radius = 3)

gain = 0
loss = 0
reference = smoothedElevation[0]

for each point:
  delta = smoothedElevation[i] - reference

  if abs(delta) >= 6:
    if delta > 0:
      gain += delta
    else:
      loss += abs(delta)

    reference = smoothedElevation[i]
```

给每个轨迹点增加：

```json
{
  "gainM": 592,
  "lossM": 549
}
```

## 4. 读取 GPX 路点作为站点

读取所有 `wpt`。

路点通常是：

- CP
- 补给点
- 换装点
- 终点

原始路点示例：

```json
{
  "id": "CP1",
  "name": "药山村",
  "lat": 28.6176218,
  "lon": 121.2861484
}
```

如果 GPX 路点名称是 `CP1药山村`，需要拆成：

```json
{
  "id": "CP1",
  "name": "药山村"
}
```

## 5. 将站点匹配到轨迹点

每个 `wpt` 都要找到最近的 `trkpt`。

计算方式：

```text
nearestTrackPoint = min distance(wpt, trkpt)
```

匹配后，站点需要带上路线进度：

```json
{
  "id": "CP1",
  "name": "药山村",
  "kind": "checkpoint",
  "lat": 28.6176218,
  "lon": 121.2861484,
  "routePointRawIndex": 1234,
  "routeDistanceKm": 6.768,
  "routeGainM": 592,
  "routeLossM": 549
}
```

重点：

- `routeDistanceKm` 来自 GPX 轨迹累计距离
- `routeGainM` 来自 GPX 轨迹累计爬升
- 这些不要用计划图片里的分段距离/爬升覆盖

## 6. 处理终点

终点必须有一个站点，id 固定为：

```text
FINISH
```

处理规则：

1. 如果 GPX 中有靠近最后一个轨迹点的 `wpt`，把它归一化为 `FINISH`。
2. 如果 GPX 没有终点 `wpt`，用最后一个 `trkpt` 补一个 `FINISH`。
3. 不要生成两个终点。

判断靠近终点：

```text
abs(wpt.routeDistanceKm - route.totalDistanceKm) <= 0.3km
```

## 7. 生成 routePoints

手表端不能直接保存和搜索全部 GPX 原始点，所以需要采样。

推荐每 25 米保留一个点：

```text
sampleEveryM = 25
```

采样规则：

```js
if currentDistanceM - lastSavedDistanceM >= 25:
  save point
```

必须强制保留：

- 起点
- 终点
- 所有 CP 对应的轨迹点

每个 `routePoint` 结构：

```json
{
  "i": 0,
  "rawIndex": 0,
  "lat": 28.643377,
  "lon": 121.272652,
  "eleM": 13,
  "distanceKm": 0,
  "gainM": 0,
  "lossM": 0,
  "stationId": null
}
```

如果这个采样点对应 CP：

```json
{
  "stationId": "CP1"
}
```

## 8. 绑定 station.routePointIndex

因为 `routePoints` 是采样后的数组，所以每个站点需要知道自己对应哪个采样点。

根据 `routePointRawIndex` 找最近的采样点：

```js
station.routePointIndex = nearestRoutePointByRawIndex(station.routePointRawIndex)
```

最终站点示例：

```json
{
  "id": "CP1",
  "name": "药山村",
  "kind": "checkpoint",
  "lat": 28.6176218,
  "lon": 121.2861484,
  "routePointRawIndex": 1234,
  "routePointIndex": 256,
  "routeDistanceKm": 6.768,
  "routeGainM": 592,
  "routeLossM": 549,
  "targetElapsedMin": 67,
  "targetClockTime": "08:27",
  "cutoffElapsedMin": null,
  "cutoffClockTime": null
}
```

## 9. 推荐输出 JSON 结构

```json
{
  "schemaVersion": 1,
  "packageType": "trail-race-plan-with-route-index",
  "generatedAt": "2026-05-12T00:00:00.000Z",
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
    "name": "路线名称",
    "rawTrackPointCount": 9630,
    "sampledPointCount": 1105,
    "sampleEveryM": 25,
    "totalDistanceKm": 29.326,
    "totalGainM": 2079,
    "totalLossM": 2049,
    "bounds": {
      "minlat": 28.61,
      "maxlat": 28.64,
      "minlon": 121.27,
      "maxlon": 121.31
    },
    "elevationProcessing": {
      "method": "moving_average_with_deadband",
      "smoothingRadiusPoints": 3,
      "deadbandM": 6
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

## 10. 手表端如何使用 routePoints

手表端运动中拿到当前 GPS：

```json
{
  "lat": 28.617,
  "lon": 121.286
}
```

然后在 `routePoints` 中找最近点。

为了省电和避免跳点，不要每次全量搜索。

推荐：

1. 第一次全量搜索。
2. 后续只搜索上次索引附近窗口。
3. 如果附近窗口找不到可信点，再全量搜索。

参数：

```json
{
  "maxTrustedDistanceM": 80,
  "antiJumpBacktrackPoints": 20,
  "antiJumpForwardPoints": 120
}
```

伪代码：

```js
start = lastIndex - antiJumpBacktrackPoints
end = lastIndex + antiJumpForwardPoints
nearest = searchNearest(routePoints[start:end], currentGPS)

if nearest.distanceToRouteM > maxTrustedDistanceM:
  nearest = searchNearest(routePoints, currentGPS)
```

如果最近点距离路线小于阈值：

```js
routeDistanceKm = nearest.distanceKm
routeGainM = nearest.gainM
```

## 11. 计算下一站数据

找到下一个站点：

```js
next = stations.find(station => station.routeDistanceKm > routeDistanceKm + 0.03)
```

计算：

```js
toNextKm = next.routeDistanceKm - routeDistanceKm
climbLeftM = next.routeGainM - routeGainM
```

如果有运动用时：

```js
targetLeftMin = next.targetElapsedMin - elapsedMin
cutoffLeftMin = next.cutoffElapsedMin - elapsedMin
```

## 12. 重点注意事项

### 不要让图片数据覆盖 GPX 路线数据

图片里的距离、爬升适合做计划参考，但路线定位必须使用 GPX。

正确：

```text
routeDistanceKm = GPX 计算结果
routeGainM = GPX 计算结果
```

错误：

```text
routeDistanceKm = 图片中的累计距离
routeGainM = 图片中的累计爬升
```

### 不要在手表端解析 GPX

GPX 文件可能很大，轨迹点很多。

手表端只读取精简后的 `routePoints`。

### 必须保留 CP 点

即使 CP 点之间不足 25 米，也必须保留 CP 对应轨迹点。

否则手表端可能无法准确判断到站进度。

### 终点不能重复

如果 GPX 自带终点路点，就不要再额外添加一个终点。

### 爬升口径需要记录

不同平台对爬升过滤口径不同。

JSON 中必须记录：

```json
{
  "elevationProcessing": {
    "method": "moving_average_with_deadband",
    "smoothingRadiusPoints": 3,
    "deadbandM": 6
  }
}
```

## 13. 最简总结

GPX 解析的本质是：

```text
原始轨迹点 trkpt
  -> 累计距离
  -> 累计爬升/下降
  -> 匹配 CP 路点
  -> 生成采样 routePoints
  -> 输出 race-package.json
```

手表端使用的本质是：

```text
当前 GPS
  -> 投影到 routePoints
  -> 得到当前路线进度
  -> 找下一站
  -> 计算剩距/剩爬/目标/关门
```

