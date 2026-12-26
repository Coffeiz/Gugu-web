# PRD：历史图片装载与切模型降级

> 状态：✅ 已完成（核心功能、双端接入、共享读取/水合缓存、真实模型多轮与 A/B 缓存对比及 PR #145 审查修复均已完成）
> 创建：2026-12-25
> 最近更新：2026-12-26
> 关联模块：`packages/core/src/agent/context/history/image-replay.ts`、`packages/core/src/agent/attachments/fitted-image-reader.ts`、`packages/core/src/agent/context/assemble.ts`、`packages/core/src/agent/providers/openai/history.ts`、`apps/desktop/src/main/modules/agent/run/runner.ts`、`apps/web-host/src/modules/agent/context/history-images.ts`
> 背景参考：[2026-12-25-历史图片装载与切模型降级方案.md](../../development/2026-12-25-历史图片装载与切模型降级方案.md)

## 0. 实际状态

| 能力 / 结果 | 状态 | 说明 |
| --- | --- | --- |
| 统一图片上限与预算分配（S1） | ✅ 已完成 | `MAX_IMAGES_PER_REQUEST = 20`、模型级覆盖及 Mistral 官方主机上限 `8` 已落地 |
| 历史图片按预算回放与双端接入（S2） | ✅ 已完成 | `HistoryImageReplayPort` / `PreparationPorts.replayImages` 已接入 Core、Desktop 与 Web Host，并共享 `createFittedImageCache` 与 `withHistoryImageReferences` |
| 切模型降级为占位文本与切回恢复（S3） | ✅ 已完成 | `anthropic/history.ts`、`openai/driver.ts`、`openai/responses.ts` 已落地并合并相邻占位符 |
| 稳定前缀确定性历史图片缓存锚点 R3（S4） | ✅ 已完成 | `prepareOpenAiCache` 已支持 `cacheHistoricalImages`（默认 `true`） |
| 单元/集成测试与类型构建验证 | ✅ 已完成 | `image-replay`（10/10）、`openai`、`openai-responses`、`runtime`、`history-images`（2/2）及 `check:shared-ts` 已通过 |
| 真实模型多轮免工具问答与 A/B1/B2 缓存对比 | ✅ 已完成 | `MiniMax-M3.1-Flash`（Anthropic 端点）实测：A 组 0/2 答对且命中率 2.33%；B1 组 2/2 答对、94.16%；B2 组 2/2 答对、94.70%（`+92.37 pp` vs A，`+0.54 pp` vs B1） |
| 方案提交与审查收尾（S5） | ✅ 已完成 | 已提交推送 `60c8a79fc`、`8900a7208`，CodeRabbit 审查有效项已修复并推送 |
| 用户验收与回归复核 | ✅ 已完成 | 2026-12-26 用户确认测试通过。复跑 Core 图片回放 11/11、Web Host 历史图片 2/2 通过 |

## 1. 背景与目标

改造前，用户在 Web / 桌面 / IM 发送图片后，仅**本轮请求**会内联 base64 图片块。下一轮起，历史消息里的图片只剩一行文本提示 `[历史图片附件：attach_id=…，名称=…]`，导致模型必须额外调用 `view_media`（无工具或无权限时只能猜测）。同时，从视觉模型切到纯文本模型时，`anthropic/history.ts`、`openai/driver.ts`、`openai/responses.ts` 会直接抛 `ProviderError('unsupported')` 导致整轮失败。

**本 PRD 目标**：
1. 在**不改变持久层 canonical（不向数据库写入媒体载荷）**的前提下，在请求投影前按 `attach_id` 回放历史图片，让支持视觉的模型无需调用工具即可直接回答历史图片问题。
2. 统一每请求图片总数上限为 `MAX_IMAGES_PER_REQUEST = 20`（当前轮优先，历史从新到旧补足，模型可声明更小上限，Mistral 官方主机默认 8）。
3. 切换至不支持视觉的模型时，在协议投影层优雅降级为文本占位符而非整轮抛错；切回视觉模型时图片自动恢复。
4. 保护前缀缓存命中率：将「确定性的历史回放图片」与「动态尾部当前轮图片」区分开，避免 `prepareOpenAiCache` 在第一张历史图片处截断缓存锚点。

## 2. 审查补充与关键决策

在对照当前代码审查原方案后，确认并固化以下关键细节：

| 审查点 | 原方案假设 | 代码核对与修正决策 |
| --- | --- | --- |
| 回放挂载位置 | 在 `HistoryReaderPort` 上挂 `replay` | 同时支持在 `PreparationPorts` 上挂可选 `replayImages`（`prepareContext` 内部调用）。这样在已知当前轮实际内联图片张数（`currentTurnImageCount`）后再分配剩余预算，无需让 `loadSessionHistory` 耦合当前轮上下文。 |
| 缓存锚点截断（R3） | 担心往 provider 块加私有标记 | 实际上 `prepareOpenAiCache` 只扫描 `0..stableCount-1` 的稳定历史前缀。当前轮图片本身就在 `stableCount` 之后的动态尾部；历史回放图片由不可变 `attach_id` 确定性读取，字节在跨轮间完全稳定。因此只要让 `prepareOpenAiCache` 不因稳定前缀里的确定性图片块而截断 `limit`，即可让历史图片及其之后的文本前缀全部命中缓存，无需在 wire 块中夹带私有标记。 |
| 桌面端图片缓存上限 | 未提及 | `apps/desktop/src/main/modules/agent/run/runner.ts` 的 `fittedImages` 缓存上限目前写死为 `6`，需同步提升至 `MAX_IMAGES_PER_REQUEST`（20），确保回放不重复缩放、字节完全确定。 |
| 历史占位符去重 | 未明确 | 当某张历史图片**已成功回放为 image block** 时，从该消息的 `[历史图片附件：…]` 文本中移除已回放项，避免模型误以为需要再调用 `view_media`。仅在「未回放（超预算 / 不可用）」时保留/替换为显式说明文案。 |
| 切模型降级顺序 | 在 `prepareOpenAiCache` 之前 | `providers/openai/driver.ts`、`providers/openai/responses.ts`、`providers/anthropic/history.ts` 三处均在请求副本上将不支持的图片块替换为文本占位符（连续相同占位符合并），音频/视频维持既有硬失败。 |

## 3. 范围与非目标

### 本期范围
- `packages/core/src/agent/context/history/image-replay.ts`：统一常量、模型级上限解析、历史图片引用提取、按预算回放与占位符生成、请求级图片数裁剪。
- `packages/core/src/agent/ports.ts` & `packages/core/src/agent/index.ts`：新增 `HistoryImageReplayPort` 与 `PreparationPorts.replayImages`。
- `packages/core/src/agent/context/assemble.ts`：在 `prepareContext` 中接入历史图片回放并输出观测统计（`historical_images_replayed`、`historical_images_omitted_budget`、`historical_images_unavailable`）。
- `packages/core/src/agent/providers/anthropic/history.ts`、`openai/driver.ts`、`openai/responses.ts`：不支持视觉时降级为文本占位符。
- `packages/core/src/agent/providers/openai/history.ts`：`prepareOpenAiCache` 支持 R3（稳定前缀内确定性历史图片不截断缓存锚点）。
- `apps/desktop/src/main/modules/agent/run/runner.ts`：复用既有 `imageReferences.readImage` 接入 `replayImages`，`fittedImages` 缓存上限升至 20。
- `packages/core` 单元/集成测试 + 真实模型多轮与 A/B 缓存对比测试。

### 非目标
- 不向数据库或 checkpoint 写入任何 base64 图片载荷。
- 不改变音频 / 视频的既有能力校验与硬失败策略。
- 不改动 `provider_image_content` 遗留可空列的 schema 迁移。

## 4. 数据契约与上限规则

```ts
export const MAX_IMAGES_PER_REQUEST = 20

export interface HistoryImageReplayPort {
  readImage(input: {
    ownerId: string
    sessionId: string
    attachId: string
    expectedBytes?: number
  }, signal?: AbortSignal): Promise<{ bytes: Uint8Array; mime: string } | null>
  /** 可选：单张字节上限，未提供时使用默认限制。 */
  maxInputBytes?: number
}
```

- **上限计算**：`min(MAX_IMAGES_PER_REQUEST, modelDeclared ?? MAX_IMAGES_PER_REQUEST, mistralHostCap ?? MAX_IMAGES_PER_REQUEST)`。
- **预算分配**：当前轮已内联图片优先，剩余配额按历史消息**从新到旧**分配。
- **失败语义**：
  - 附件读取返回 `null` 或非取消异常 → 显式追加 `[图片未能重新载入：attach_id=<id>]` 并计入 `unavailable`；
  - 超过 20 张预算 → 显式追加 `[较早图片未随本次请求发送：本次请求只保留最近 20 张图片。原附件：attach_id=<id>]` 并计入 `omittedBudget`；
  - 目标模型不支持视觉 → 协议投影层替换为 `[图片未随本次请求发送：当前模型不支持图片输入。]`（保留无变化消息的对象同一性）。

## 5. 验收标准

1. **多轮直接问答**：第 1 轮发图，第 2/3 轮在不调用 `view_media` 的情况下直接正确回答图中内容。
2. **20 张上限与超限降级**：超过 20 张图时请求不报错，仅保留最近 20 张，较早图片留下占位符提示。
3. **切模型降级与恢复**：切到无视觉模型时请求正常发出并包含占位符；切回视觉模型后图片自动恢复。
4. **缓存命中率对比（A/B）**：真实模型多轮测试中，对比以下三组：
   - A（基线）：无历史图片回放；
   - B1（旧缓存锚点）：有历史图片回放 + `volatile()` 截断缓存锚点；
   - B2（新缓存锚点 R3）：有历史图片回放 + 稳定前缀内历史图片不截断缓存锚点。
   验证 B2 相比 A 无明显缓存命中率塌陷，且明显优于 B1。
5. **持久层边界**：`assertDurableCanonical` 回归测试继续通过，无任何媒体载荷进入数据库或 checkpoint。

## 6. 唯一实施 TODO

### Phase 1：核心实现与双端接入

- [x] `LLM35-001` 新增 `packages/core/src/agent/context/history/image-replay.ts`，统一 `MAX_IMAGES_PER_REQUEST = 20`、`resolveMaxImagesPerRequest`（含 Mistral 官方主机上限 `8`）、`replayHistoricalImages` 与 `limitRequestImages`；验收：预算分配与超限剔除单测通过（`image-replay.test.ts` 8/8）。
- [x] `LLM35-002` 在 `ports.ts` / `index.ts` 定义 `HistoryImageReplayPort` 与 `PreparationPorts.replayImages`，并在 `context/assemble.ts` 按当前轮优先、历史从新到旧回放图片及清理已回放项的冗余占位文本；验收：历史图片进入请求且超预算/不可用时留下显式占位符与观测计数。
- [x] `LLM35-003` 抽出共享缩放读取器 `packages/core/src/agent/attachments/fitted-image-reader.ts`，桌面端 `apps/desktop/src/main/modules/agent/run/runner.ts` 接入 `replayImages` 并将 `fittedImages` 缓存上限提升至 `MAX_IMAGES_PER_REQUEST`；验收：`apps/desktop` `tsc --noEmit` 通过。
- [x] `LLM35-004` Web Host 新增 `apps/web-host/src/modules/agent/context/history-images.ts` 并在 `apps/web-host/src/startup/agent.ts` 接入 `replayImages`；验收：`apps/web-host/tests/agent/context/history-images.test.ts` 已通过（2/2）。
- [x] `LLM35-005` `providers/anthropic/history.ts`、`providers/openai/driver.ts`、`providers/openai/responses.ts` 在目标模型不支持视觉时将图片块降级为占位文本（连续相同占位符合并），音视频保持硬失败；验收：`openai-responses.test.ts`（53/53）、`openai.test.ts`（66/66）、`runtime.test.ts`（85/85）通过。
- [x] `LLM35-006` `providers/openai/history.ts` 的 `prepareOpenAiCache` 支持 `options.cacheHistoricalImages`（默认 `true`），稳定前缀内的确定性历史回放图片不再截断缓存锚点；验收：单测通过且保留 `false` 分支供 A/B 对照。

### Phase 2：实测与收尾

- [x] `LLM35-007` 使用真实视觉模型执行多轮免工具问答（第 1 轮发图、第 2/3 轮直接追问）及 A/B1/B2 三组 `usage.cache_read_tokens` 缓存命中率对照，并将实测数据补录至关联设计文档 §13；验收：B2 相比 A 无明显缓存塌陷且优于 B1。实测提升 0.54 个百分点，用户确认通过。
- [x] `LLM35-008` 整理工作区内 LLM-35 全部代码/测试/文档改动并处理 PR Review 反馈（含 `content_json` 为空时的附件回放与 checkpoint `assertDurableCanonical` 回归核对），确认后提交推送并更新本 PRD 状态为 `[已完成]`；验收：相关单测、类型检查与 `check:shared-ts` 全部通过且工作区干净。
