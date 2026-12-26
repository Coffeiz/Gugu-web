# PRD-MEDIA-2 · Agent 生图工具接入火山方舟

> 状态：已完成。火山方舟生图已接入桌面端和 Web Host 主会话，2026-12-19 用户实测通过。
>
> 创建：2026-12-12
>
> 最近更新：2026-12-19
>
> 关联模块：`packages/core/src/agent/providers/volcengine/`、`packages/core/src/agent/tools/media-generation/`、`apps/desktop/src/main/modules/agent/tools/`、`apps/web-host/src/modules/agent/tools/`
>
> 背景参考：[火山方舟生图 API](https://console.volcengine.com/ark/region:cn-beijing/docs/image-generation-api)、[MiniMax 生图 PRD](%5B已完成%5DPRD-MEDIA-1-Agent生图工具与MiniMax接入.md)

## 0. 实际状态

| 能力/结果 | 状态 | 说明 |
| --- | --- | --- |
| 火山方舟生图 | ✅ 已完成 | 已接入 Seedream 5.5、5.0-pro、5.0-flash 和 4.0 的单张生成与参考图编辑，模拟上游与实测均通过 |
| 按 Provider 和模型装配字段 | ✅ 已完成 | MiniMax 与 Seedream Schema 按当前绑定装配，已验证字段隔离 |
| 双端方舟实机验收 | ✅ 已完成 | 2026-12-19 用户实测通过（未附逐项记录） |

## 1. 背景与目标

用户可以在桌面端和 Web Host 主会话选择已配置的方舟生图模型，用文字生成图片，或用会话附件、已授权文件作参考图。对话模型与生图模型独立配置。前端沿用现有生图配置、确认和附件界面。

方舟主会话支持 Seedream 5.5、5.0-pro、5.0-flash 和 4.0 的单张输出。批量组图、流式预览、图层拆解、OCR 及主会话以外的入口留待后续评估。

## 2. 功能需求

### FR-MEDIA2-01：按生图模型公开工具字段

Core 根据 Run 绑定的 Provider 和模型装配 `generate_image`。同一份能力描述用于发布 Schema 和执行校验。MiniMax 保留原有字段。Seedream 根据模型版本公开下表字段，拒绝未声明的参数和不合法的组合。配置在 Run 内失效、变更或撤权时，提交前终止并提示重新发起。

| 工具字段 | 首版行为 |
| --- | --- |
| `prompt` | 必填，填写生成或编辑要求 |
| `reference_images` | 可选，提供时接受最多 10 项已授权的（4.0 为 14 项） `path` 或当前会话 `attach_id`，支持按顺序混用 |
| `size` | 可选，5.5 / 5.0 支持 `1K`、`1.5K`、`2K`，4.0 支持 `1K`、`2K`、`4K`。显式 `宽x高` 校验像素面积和宽高比 |
| `output_format` | 仅 5.5 / 5.0 提供 `png` 和 `jpeg`。5.5 默认 PNG，5.0 默认 JPEG |
| `background` | 仅 5.5 / 5.0 提供。5.5 支持 `auto`、`transparent`、`opaque`。5.0 支持 `transparent`、`opaque`，开启透明输出时需指定 PNG 并提供一张有 Alpha 通道的 PNG 参考图 |
| `watermark` | 可选，布尔值，咕咕默认发送 `false`，显式传 `true` 时添加“AI 生成”可见水印 |

当前接入的 Seedream 模型固定单张输出，Schema 无 `n`、`area` 或 `aspect_ratio`。画幅由显式 `size` 表达。提示词优化模式沿用上游默认行为。 [火山方舟生图 API](https://console.volcengine.com/ark/region:cn-beijing/docs/image-generation-api)

### FR-MEDIA2-02：配置和授权

桌面端在现有生图配置中选择火山方舟并填写 API Key 与受支持的模型或接入点 ID。Web Host 沿用个人绑定和管理员默认预设的现有优先级。个人绑定失效时沿用现有错误流程，禁止静默使用其他计费账户。配置测试只调用方舟模型目录 `GET /api/v3/models` 检查鉴权。使用接入点 ID 时，需在方舟控制台确认该接入点绑定的是 Seedream 5.5。 配置表单允许填写模型 ID，或通过「获取列表」选择。列表按官方商品名和带版本的 ID 展示账号实际查到的生图模型，咕咕已适配的版本可以直接选用。5.0-lite 和 4.5 已于 2026-11-24 关停，若目录仍返回这些版本，仅供查看。 [方舟下线公告](https://console.volcengine.com/ark/region:cn-beijing/docs/model-deprecation-notice)

需要确认时，沿用现有确认流程展示供应商、操作、参考图数量、输出张数和可能计费的信息。拒绝确认、任一参考图越权、授权失效或文件被替换时，整次调用在提交前终止。

### FR-MEDIA2-03：交付与恢复

图片持久化后，在当前会话内以附件交付，支持预览、下载和刷新后再次访问。重复调度复用既有提交记录。提交后超时或断线且结果不明时记录未知状态，禁止自动重发付费请求。

## 3. 技术方案

```text
docs/prds/
└── [已完成]PRD-MEDIA-2-Agent生图工具接入火山方舟.md      【新增】需求与验收
packages/core/
├── src/agent/
│   ├── providers/volcengine/
│   │   ├── README.md                                  【新增】适配边界
│   │   ├── image-generation.ts                        【新增】参数及协议适配
│   │   ├── model-list.ts                              【新增】账号模型目录
│   │   └── models.ts                                  【新增】模型版本及展示名
│   └── tools/media-generation/                         【修改】按 Run 绑定选择适配器
└── tests/agent/tools/image-generation.test.ts          【修改】字段隔离与协议回归
apps/
├── desktop/src/main/modules/agent/tools/image-generation.ts  【修改】装配方舟绑定
├── web-host/src/modules/agent/tools/image-generation.ts 【修改】装配方舟绑定
├── web-host/tests/agent/tools/image-generation.test.ts  【修改】配置和授权回归
└── ui/src/                                             【修改】现有个人生图与 Admin 预设配置入口
```

共享工具保留授权、提交状态和结果契约，将目前直接调用 MiniMax 的请求校验、请求构造与响应解析交给所绑定的适配器。确认摘要和错误提示从同一绑定取得供应商名称及输出张数。方舟适配器将授权后的图片字节按顺序编码为 Base64 Data URI，映射到 `image`，并在请求前校验格式、尺寸和数量。方舟允许单张至多 30 MB，咕咕限制整个编码请求不超过 64 MiB。方舟的顶层 `error.code` 和图片项 `error.code` 映射为脱敏错误，供应商的原始错误消息不返回给模型。模型只能提交已有路径或附件引用。地域入口、API Key、模型或接入点 ID、`response_format`、非流式传输由可信配置或适配器决定。现有 MiniMax 协议和会话附件 UI 沿用原实现。

首版采用 `response_format=url`，方舟链接有效期为 24 小时。宿主及时下载，逐跳校验重定向，限制耗时、字节数和内容类型。仅向模型返回已授权的附件引用。常规日志保留计数、耗时和脱敏状态。提示词、真实文件路径、图片字节、密钥和临时链接仅在完成请求所需的边界内传递。 [火山方舟生图 API](https://console.volcengine.com/ark/region:cn-beijing/docs/image-generation-api)

## 4. 验证与上线

用合成图片和模拟上游验证不同 Provider 的字段隔离、方舟参数映射、错误分支和 MiniMax 回归。桌面端与 Web Host 分别使用测试账户执行单张文生图和混用路径与附件的编辑，记录输出格式、附件刷新后访问和耗时。用模拟上游检查越权、取消、重复调度及确认后配置变更时的请求计数。

方舟仅在用户或管理员明确启用后装配。回滚时停用方舟配置，已生成并落盘的附件仍可访问。记录上游请求数、未知结果数及附件落盘失败数。

## 5. 风险与待确认问题

| 风险 | 影响 | 对策 |
| --- | --- | --- |
| 模型或接入点与预设能力不符 | 工具公开上游无法执行的参数 | 配置时校验绑定，能力按支持的模型版本维护 |
| 多张参考图编码后超限 | 请求失败且引入无效网络开销 | 发送前校验总请求体大小 |
| 超时或附件下载失败 | 上游可能已计费，用户未拿到图片 | 明确区分未知提交与下载失败，禁止重发生图 |

测试所用的 Seedream 模型版本或接入点，以及账户实际权限和配额，在实机验收前确认。

## 6. 唯一实施 TODO

- [x] `MEDIA2-001` 在共享 Core 按 Provider 和模型选择工具 Schema 与适配器。验收：同一 Run 的发布、执行校验一致，切换 Provider 后字段无串漏，MiniMax 原调用可回归。
- [x] `MEDIA2-002` 实现 Seedream 方舟适配。验收：模拟上游收到单张生成请求和原序参考图，非法字段、透明加 JPEG 和超限输入在提交前被拒绝。
- [x] `MEDIA2-003` 接通两端配置、授权和附件交付。验收：个人绑定和 Web Host 默认预设按既有规则生效，拒绝、撤权或配置变更时上游请求为零，重复调度至多提交一次，落盘后可刷新查看。
- [x] `MEDIA2-005` 扩展当前 Seedream 模型选择并接入账号目录。验收：各版本使用对应 Schema，目录返回项可见，已适配版本可选且失败或空结果有反馈。
- [x] `MEDIA2-004` 完成真实方舟双端验收。验收：每端各完成一次文生图和参考图编辑，记录测试结果及停用后的既有附件访问结果。
