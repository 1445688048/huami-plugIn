# 黄岩九峰越野大师赛 — Zepp OS 越野赛运动数据小程序

## 项目概述

为华米 Zepp OS 智能手表开发一款越野跑比赛专用运动数据小程序。赛前在手机端 Zepp App 中导入 GPX 路线、配置赛事计划时间，生成并同步"赛事包（race-package）"到手表；赛中手表端实时读取赛事包，结合 GPS 路线投影算法，在运动数据页展示下一 CP 距离、剩余爬升、目标差、关门余量等关键数据。

**核心设计理念：**
- 手机端负责重计算（GPX 解析、AI 图片识别、赛事包生成）。
- 手表端只负责轻量读取和实时展示，不解析 GPX。
- 路线距离、累计爬升/下降以 GPX 为准；目标时间、关门时间以计划图或手动输入为准。

## 项目结构

```text
huami-plugIn/
├── README.md                          # 项目总览（本文件）
├── NOTES.md                           # 注意事项 & 踩坑记录
├── package.json                       # 工作区根配置
├── package-lock.json
│
├── apps/                              # 手表端 Zepp OS 应用
│   └── t-rex3-pro-workout/            # 越野赛运动数据页应用
│       ├── app.js                     # 应用入口
│       ├── app.json                   # 应用配置（appId, 权限, 设备类型等）
│       ├── global.d.ts                # Zepp OS 类型声明引用
│       ├── jsconfig.json              # JS 检查配置
│       ├── .gitignore
│       ├── package.json               # 应用级 npm 配置
│       ├── data-widget/               # 运动数据页 Widget
│       │   └── common/index.js        # 主页面逻辑（GPS投影+数据计算+UI渲染）
│       ├── data/                      # 赛事数据（黄岩九峰30K示例）
│       │   ├── race-plan.json         # 赛事计划完整数据（含目标/关门时间）
│       │   ├── race-package.json      # 合并后的完整赛事包（已内联到 data-widget）
│       │   ├── derived/               # 中间汇总数据
│       │   │   ├── gpx-summary.json
│       │   │   ├── plan-summary.json
│       │   │   └── race-package-summary.json
│       │   ├── source/                # 原始输入文件
│       │   │   ├── 30k.gpx            # 越野赛 GPX 路线（9630 个轨迹点）
│       │   │   ├── plan-pace-card.png # 计划配速卡图片
│       │   │   └── plan.rtfd
│       │   └── race-package.json      # 手表端使用的合并赛事包
│       ├── dist/                      # 编译产物（.zab 安装包）
│       ├── assets/common.r/           # 资源文件（图标等）
│       └── node_modules/
│
├── docs/                              # 设计文档 & 需求文档
│   ├── zepp-trail-race-app-requirements.md  # 完整需求文档（技术架构/数据流/开发阶段）
│   ├── ai-plan-image-parsing-flow.md        # AI 图片解析流程（Gemini API/提示词/校验规则）
│   └── gpx-to-race-package-guide.md         # GPX 解析为 race-package 的技术指南
│
├── tools/                             # 辅助工具
│   ├── race-package-builder/          # 网页版赛事包生成器
│   │   ├── index.html                 # 主页面
│   │   ├── styles.css                 # 样式
│   │   ├── app.js                     # 核心逻辑（GPX解析/OCR/AI/JSON生成）
│   │   ├── apple_vision_ocr.swift     # macOS 本地 OCR（Vision API）
│   │   ├── cloud-ai-race-package-prompt.md  # 云端 AI 提示词模板
│   │   └── README.md
│   └── race-package-python/           # Python 版赛事包生成器（CLI）
│       ├── build_race_package.py      # 纯标准库实现，可打包为独立可执行文件
│       ├── jiufeng-plan.json          # 九峰赛事计划数据
│       ├── jiufeng-race-package.json  # 生成的赛事包
│       └── README.md
│
└── downloads/                         # 下载文件
    └── zepp-os-simulator-2.0.2.dmg    # Zepp OS 模拟器
```

## 编码规范

### 手表端（Zepp OS / JavaScript）

- **模块系统：** CommonJS（`require` / `exports`），不使用 ES Module。
- **语言级别：** ES6，启用 `checkJs` 进行类型检查。
- **Zepp OS API：** 使用 `@zos/*` 命名空间导入（如 `@zos/ui`, `@zos/sensor`, `@zos/app-access`）。
- **UI 框架：** `@zos/ui` 的 `createWidget` / `widget.TEXT` / `widget.SPORT_DATA` 等原生 Widget 体系。
- **屏幕尺寸：** 设计宽度 480px，当前目标设备为 Amazfit T-Rex 3 Pro 48mm 圆形表盘。
- **运行时 API：** 兼容 API 3.6。
- **颜色约定：** 使用十六进制色值常量（`WHITE`, `MUTED`, `ORANGE`, `GREEN`, `RED`），避免魔法数字。
- **空值处理：** 任何数据缺失时显示 `-`，禁止显示 `undefined` / `null` / `NaN`。
- **数据读取：** 运动数据通过 `getSportData` 异步回调获取，使用 Promise 封装统一处理。
- **GPS 投影：** 使用二分窗口搜索 + 全量回退策略，窗口大小由 `PROJECTION_CONFIG` 控制。
- **定时器：** 使用 `setInterval` 定期刷新数据，`onDestroy` 中必须清理。

### 工具端（Node.js / Python）

- **网页工具（race-package-builder）：** 原生 HTML/CSS/JS，无框架依赖。
- **Python 工具（race-package-python）：** 仅使用标准库，目标为可打包为独立可执行文件。
- **数据格式：** 所有 JSON 输出使用 UTF-8 编码，缩进 2 空格，末尾换行。
- **GPX 解析：** 使用 Haversine 公式计算距离，移动平均+死区过滤计算爬升/下降。

### 数据协议（race-package）

- **Schema 版本：** `schemaVersion: 1`
- **包类型：** `packageType: "trail-race-plan-with-route-index"`
- **数据源策略：** 路线数据（距离/爬升/下降）以 GPX 为准；计划数据（目标时间/关门时间）以计划图或手动输入为准。
- **采样间隔：** 默认每 25 米保留一个路线采样点。
- **最大可信距离：** 80 米（GPS 偏离此阈值视为不可信）。

## 当前开发状态

### ✅ 已完成

| 功能模块 | 状态 | 说明 |
|---------|------|------|
| 手表端数据页原型 | ✅ 完成 | `apps/t-rex3-pro-workout` 可构建、可预览 |
| GPS 路线投影算法 | ✅ 完成 | 二分窗口搜索 + 全量回退 + 跳点防护 |
| 运动数据读取 | ✅ 完成 | 用时/距离/配速/心率通过 `getSportData` 读取 |
| 站点数据展示 | ✅ 完成 | 下一 CP 名称、距离、剩余爬升 |
| 目标差/关门余量 | ✅ 完成 | 基于目标时间和关门时间的实时计算 |
| GPX 解析（网页工具） | ✅ 完成 | `tools/race-package-builder` 支持上传 GPX 并解析 |
| GPX 解析（Python 脚本） | ✅ 完成 | `tools/race-package-python` 命令行工具 |
| 计划图 OCR | ✅ 完成 | 网页工具内置 Tesseract.js 本地 OCR |
| 云端 AI 解析 | ✅ 完成 | 支持 Gemini 云端视觉模型解析计划图 |
| 赛事包生成 | ✅ 完成 | 合并 GPX 数据 + 计划数据 → race-package.json |
| 需求文档 | ✅ 完成 | 完整的技术架构、数据流、开发阶段规划 |
| 示例赛事数据 | ✅ 完成 | 黄岩九峰越野 30K 完整数据（GPX + 计划 + 赛事包） |

### 🚧 进行中 / 待开发

| 功能模块 | 状态 | 说明 |
|---------|------|------|
| 手机端 Settings App | 🔴 未开始 | Zepp 手机端的赛事配置界面（GPX 导入/计划编辑/同步） |
| 手机端 Side Service | 🔴 未开始 | 手机端后台服务（GPX 解析/赛事包生成/同步） |
| 数据同步机制 | 🔴 未开始 | `settingsStorage` 或通信机制实现手机→手表同步 |
| 无数据兜底展示 | 🟡 部分完成 | 手表端空数据显示 `-` 已实现，但需完善所有边界情况 |
| 多赛事管理 | 🔴 未开始 | 保存/切换/删除多个赛事包 |
| 云端 AI 集成到手机端 | 🔴 未开始 | 当前 AI 解析仅在网页工具中可用 |
| 真机测试 | 🔴 未开始 | 需要在 Amazfit T-Rex 3 Pro 真机上验证 |
| 模拟器完整测试 | 🟡 部分完成 | 可预览，但完整测试流程待建立 |

### 总体进度

```
整体完成度：约 40%

已完成：
  ✅ 手表端数据页原型（UI + 计算逻辑）
  ✅ GPX 解析工具链（网页 + Python）
  ✅ AI 图片解析（本地 OCR + 云端 Gemini）
  ✅ 赛事包生成与合并
  ✅ 完整技术文档

待完成：
  🔴 手机端 Settings App
  🔴 手机端 Side Service
  🔴 数据同步机制
  🔴 真机测试
```

## 快速开始

### 环境准备

1. 安装 Zepp OS SDK 和 `zeus-cli`：
   ```bash
   npm install -g @zeppos/zeus-cli
   ```
2. 下载并安装 Zepp OS 模拟器（见 `downloads/` 目录）。

### 常用命令

从工作区根目录：

```bash
npm run zeus              # 运行 zeus CLI
npm run t-rex3:build      # 构建手表应用
npm run t-rex3:dev        # 模拟器开发模式
npm run t-rex3:preview    # 预览构建产物
npm run t-rex3:prune      # 清理构建产物
```

### 生成赛事包

**方式一：网页工具**
```bash
# 在浏览器中打开 tools/race-package-builder/index.html
# 上传 GPX + 计划图片 → OCR/AI 识别 → 生成 JSON → 下载
```

**方式二：Python 命令行**
```bash
python3 tools/race-package-python/build_race_package.py \
  --gpx apps/t-rex3-pro-workout/data/source/30k.gpx \
  --plan tools/race-package-python/jiufeng-plan.json \
  --out race-package.json \
  --sample-every 25
```

## 许可证

ISC
