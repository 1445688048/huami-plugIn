# 越野赛计划图片 AI 解析流程

## 目标

在 Zepp 小程序的手机端 Settings App / Side Service 中接入云端 AI，用于解析越野赛计划图片。

AI 只负责解析图片中的计划表，不负责解析 GPX。

整体目标：

1. 用户在 Zepp 设置页上传或选择计划图片。
2. Side Service 调用云端 AI 解析图片。
3. AI 返回结构化计划 JSON。
4. Side Service 将计划 JSON 与本地 GPX 解析结果合并。
5. 生成最终 `race-package.json`。
6. 同步给手表端运动数据页使用。

## 推荐模型

优先使用 Gemini 云端视觉模型。

推荐模型：

```text
gemini-2.5-flash
```

原因：

- 支持图片输入。
- 适合表格图片解析。
- 成本较低。
- 有免费额度。
- 对中文、英文、数字混排的计划表比传统 OCR 更稳。

## API Key

当前开发测试使用的 Gemini API Key：

```text
AIzaSyBrfbePgCWI8iaQMAJa3kMbKEG20CLK-uY
```

注意：

- 这个 key 用于开发测试。
- 后续正式版本建议放到用户配置中，不要硬编码到公开仓库。
- 如果要发布给其他人使用，应让用户输入自己的 key。

## 数据职责划分

### AI 负责

AI 只解析计划图片中的内容：

- 起跑时间
- CP/终点名称
- 分段距离
- 分段爬升
- 分段下降
- 分段用时
- 分段配速
- 累计目标用时
- 目标到达时刻
- 关门累计用时
- 关门时刻

### AI 不负责

AI 不解析 GPX。

AI 不生成完整 `routePoints`。

AI 不决定路线距离和路线爬升。

这些由本地 GPX 解析逻辑完成。

### 本地 GPX 解析负责

本地 Side Service 负责：

- 解析 GPX `trkpt`
- 解析 GPX `wpt`
- 计算路线累计距离
- 计算路线累计爬升/下降
- 匹配 CP 到 GPX 路线点
- 生成 `routePoints`
- 生成最终 `race-package`

## 整体流程

```mermaid
flowchart LR
  A["用户导入 GPX"] --> B["Side Service 本地解析 GPX"]
  C["用户上传计划图片"] --> D["Side Service 调 Gemini"]
  D --> E["AI 返回 plan JSON"]
  B --> F["GPX route/stations/routePoints"]
  E --> F
  F --> G["生成 race-package.json"]
  G --> H["同步给手表端"]
```

## Gemini 请求接口

接口地址：

```text
https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=YOUR_API_KEY
```

请求方法：

```text
POST
```

请求头：

```json
{
  "Content-Type": "application/json"
}
```

请求体结构：

```json
{
  "contents": [
    {
      "role": "user",
      "parts": [
        {
          "text": "提示词"
        },
        {
          "inline_data": {
            "mime_type": "image/png",
            "data": "base64 image data"
          }
        }
      ]
    }
  ],
  "generationConfig": {
    "temperature": 0,
    "responseMimeType": "application/json"
  }
}
```

## 图片处理

上传图片后，需要转成 base64。

浏览器端示例：

```js
function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

async function imageFileToInlineData(file) {
  const dataUrl = await fileToDataUrl(file)
  const [meta, data] = dataUrl.split(',')
  const mimeType = meta.match(/^data:(.*?);base64$/)?.[1] || file.type || 'image/png'
  return {
    mime_type: mimeType,
    data
  }
}
```

## 提示词

给 Gemini 的提示词建议固定如下。

其中 `stationList` 由 GPX 解析出的站点列表生成，用于约束 AI 输出顺序。

```js
function buildPrompt(stationList) {
  return `你是越野赛计划图解析助手。请只解析我上传的计划图片，GPX 已经由网页或 Side Service 本地解析，不需要你处理 GPX。

必须按下面站点顺序输出，id 不要改：
${JSON.stringify(stationList, null, 2)}

只输出 JSON，不要 Markdown 代码块，不要解释。

JSON 结构：
{
  "startClockTime": "HH:mm",
  "stations": [
    {
      "id": "CP1",
      "name": "站点名",
      "targetElapsedMin": 0,
      "targetClockTime": "HH:mm 或 HH:mm+1",
      "cutoffElapsedMin": 0,
      "cutoffClockTime": "HH:mm 或 HH:mm+1",
      "segmentDistanceKm": 0,
      "segmentGainM": 0,
      "segmentLossM": 0,
      "segmentElapsedMin": 0,
      "segmentPaceSecPerKm": 0
    }
  ],
  "warnings": []
}

解析规则：
1. 起点行“当日时间”是 startClockTime。
2. 每个 CP/终点读取“累计时间”为 targetElapsedMin，“当日时间”为 targetClockTime。
3. 灰色“xx关门”分别是 cutoffElapsedMin 和 cutoffClockTime。
4. 分段距离、分段爬升、分段下降、分段用时、分段配速来自图片。
5. 4h=240，58min=58，1h18m=78。
6. 00:00+1 表示第二天，保留 +1。
7. 如果累计时间不清楚，用 targetClockTime - startClockTime 反推 targetElapsedMin。
8. 如果关门累计时间不清楚，用 cutoffClockTime - startClockTime 反推 cutoffElapsedMin。
9. 看不清填 null，并写入 warnings。
10. 输出 stations 数量和上面的站点列表一致。
11. 终点 id 必须是 FINISH。
12. 最终只输出 JSON。`
}
```

## stationList 输入

`stationList` 来自 GPX 解析结果。

只需要传给 AI 站点顺序和基础信息，不要传完整 GPX。

示例：

```json
[
  {
    "id": "CP1",
    "name": "南屏村",
    "routeDistanceKm": 12.696
  },
  {
    "id": "CP2",
    "name": "漳岭山村",
    "routeDistanceKm": 18.812
  },
  {
    "id": "FINISH",
    "name": "起终点-徽州古城",
    "routeDistanceKm": 95.785
  }
]
```

作用：

- 约束 AI 的输出顺序。
- 避免 AI 把 OCR 错误的 `CP10` 识别成 `CP104`。
- 避免 AI 自己猜 CP 数量。

## AI 返回 JSON 结构

AI 必须返回：

```json
{
  "startClockTime": "06:00",
  "stations": [
    {
      "id": "CP1",
      "name": "南屏村",
      "targetElapsedMin": 78,
      "targetClockTime": "07:18",
      "cutoffElapsedMin": 150,
      "cutoffClockTime": "08:30",
      "segmentDistanceKm": 12,
      "segmentGainM": 100,
      "segmentLossM": 100,
      "segmentElapsedMin": 78,
      "segmentPaceSecPerKm": 378
    }
  ],
  "warnings": []
}
```

字段说明：

| 字段 | 说明 |
|---|---|
| `startClockTime` | 起点行当日时间 |
| `stations[].id` | 必须与 GPX 站点 id 一致 |
| `stations[].name` | 图片中的站点名 |
| `targetElapsedMin` | 累计目标用时，单位分钟 |
| `targetClockTime` | 目标到达时刻 |
| `cutoffElapsedMin` | 关门累计用时，单位分钟 |
| `cutoffClockTime` | 关门时刻 |
| `segmentDistanceKm` | 图片分段距离 |
| `segmentGainM` | 图片分段爬升 |
| `segmentLossM` | 图片分段下降 |
| `segmentElapsedMin` | 图片分段用时 |
| `segmentPaceSecPerKm` | 分段配速，秒/公里 |
| `warnings` | 不确定信息 |

## 本地校验规则

收到 AI 返回后，Side Service 必须校验。

### 必须校验

1. `stations` 数量是否与 GPX 站点数量一致。
2. `id` 是否与 GPX 站点顺序一致。
3. `targetElapsedMin` 是否递增。
4. `cutoffElapsedMin` 是否大于或等于 `targetElapsedMin`。
5. `targetClockTime` 是否与 `startClockTime + targetElapsedMin` 基本一致。
6. `cutoffClockTime` 是否与 `startClockTime + cutoffElapsedMin` 基本一致。

### 可容忍

- 图片中的分段距离与 GPX 距离有差异。
- 图片中的分段爬升与 GPX 爬升有差异。
- 这些字段写入 `segmentPlan`，不覆盖 GPX 路线数据。

### 不可容忍

- AI 输出站点数量不一致。
- AI 输出 id 错乱。
- 所有 CP 时间都相同。
- 目标时间不递增。
- 缺少起跑时间。

校验失败时：

- 不要覆盖已有计划。
- 显示错误。
- 保留 AI 原始返回，方便用户或开发者排查。

## 合并到 race-package

GPX 解析生成的 station：

```json
{
  "id": "CP1",
  "name": "南屏村",
  "routeDistanceKm": 12.696,
  "routeGainM": 109,
  "routeLossM": 100
}
```

AI 返回的 station：

```json
{
  "id": "CP1",
  "targetElapsedMin": 78,
  "targetClockTime": "07:18",
  "cutoffElapsedMin": 150,
  "cutoffClockTime": "08:30",
  "segmentDistanceKm": 12,
  "segmentGainM": 100,
  "segmentLossM": 100,
  "segmentElapsedMin": 78,
  "segmentPaceSecPerKm": 378
}
```

合并后：

```json
{
  "id": "CP1",
  "name": "南屏村",
  "kind": "checkpoint",
  "lat": 0,
  "lon": 0,
  "routePointIndex": 0,
  "routeDistanceKm": 12.696,
  "routeGainM": 109,
  "routeLossM": 100,
  "targetElapsedMin": 78,
  "targetClockTime": "07:18",
  "cutoffElapsedMin": 150,
  "cutoffClockTime": "08:30",
  "segmentPlan": {
    "distanceKm": 12,
    "gainM": 100,
    "lossM": 100,
    "elapsedMin": 78,
    "paceSecPerKm": 378
  }
}
```

重点：

- `routeDistanceKm` 使用 GPX。
- `routeGainM` 使用 GPX。
- `routeLossM` 使用 GPX。
- `segmentPlan` 使用图片。
- `target/cutoff` 使用图片或 AI 反推。

## 浏览器端调用示例

```js
async function runCloudAiPlan({ apiKey, model, imageFile, stationList }) {
  const imagePart = await imageFileToInlineData(imageFile)
  const prompt = buildPrompt(stationList)

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              { inline_data: imagePart }
            ]
          }
        ],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json'
        }
      })
    }
  )

  if (!response.ok) {
    throw new Error(await response.text())
  }

  const data = await response.json()
  const text = data.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('') || ''
  return JSON.parse(text)
}
```

## Zepp Side Service 里实现时的注意点

Side Service 里要确认是否支持：

- 网络请求
- base64 编码图片
- 从 Settings App 接收图片或图片数据
- 大 JSON 存储和同步

如果 Settings App 不能直接选择本地图片，可以采用替代方案：

1. 用户粘贴图片 URL。
2. 用户粘贴 AI 返回的计划 JSON。
3. 使用外部网页生成计划 JSON，再导入 Zepp。

但最终理想流程是：

```text
Settings App 上传图片
  -> Side Service 调 Gemini
  -> 返回计划 JSON
  -> 合并 GPX
  -> 生成 race-package
  -> 同步手表
```

## 错误处理

需要处理：

- API Key 为空
- 图片为空
- 网络失败
- Gemini 返回非 JSON
- Gemini 返回站点数量错误
- Gemini 返回时间不递增
- Gemini 返回跨天时间格式异常
- 用户取消上传

错误提示要明确：

```text
云端识别失败：API Key 无效
云端识别失败：AI 返回站点数量与 GPX 不一致
云端识别失败：CP5 目标时间早于 CP4
```

## 开发阶段建议

### 阶段 1

只实现：

- 上传图片
- 调 Gemini
- 输出 plan JSON

### 阶段 2

加入：

- GPX stationList 约束
- 校验站点数量和 id
- 导入到 CP 表格

### 阶段 3

加入：

- 合并 GPX
- 生成完整 race-package
- 自动下载或同步

### 阶段 4

迁移到 Zepp Settings App / Side Service。

## 最简总结

AI 图片解析只负责：

```text
计划图片 -> plan JSON
```

本地 GPX 解析负责：

```text
GPX -> route/stations/routePoints
```

最终合并：

```text
route/stations/routePoints + plan JSON -> race-package.json
```

