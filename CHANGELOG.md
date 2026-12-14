# 更新日志 · Changelog

本项目所有显著的更新都会记录在此文件。

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

## [1.7.13] - 2026-12-14

### What's New

#### New Features

- None.

#### Improvements

- One export option now controls project files, library files, and chat and draft attachments.
- Web exports now use the browser download manager so you can track downloads after closing the page.

#### Fixes

- None.

#### Contributors

- Thank you to [@Coffeiz](https://github.com/Coffeiz) for contributing these changes.

#### Feedback & Issue Reporters

- None.

### 更新内容

#### 新功能

- 暂无。

#### 改进

- 导出时可统一选择是否包含项目文件、文件库文件、聊天附件和草稿附件。
- 网页导出的归档交由浏览器下载，可在下载列表查看进度，关闭页面后仍可继续下载。

#### 修复

- 暂无。

#### 贡献者

- 感谢 [@Coffeiz](https://github.com/Coffeiz) 参与这些改动。

#### 反馈与问题报告

- 暂无。

## [1.7.12] - 2026-12-14

### What's New

#### New Features

- None.

#### Improvements

- Show estimated chat attachment size and download progress when saving directly to a file.

#### Fixes

- Count shared chat attachments once in previews and avoid duplicate content within each archive asset stream.

#### Contributors

- Thank you to [@Coffeiz](https://github.com/Coffeiz) for contributing these changes.

#### Feedback & Issue Reporters

- None.

### 更新内容

#### 新功能

- 暂无。

#### 改进

- 单独显示聊天附件预估大小，直接保存文件时显示下载进度。

#### 修复

- 修复聊天附件共享引用被重复计入预览的问题，导出时分别对聊天附件和文件库中的相同内容去重。

#### 贡献者

- 感谢 [@Coffeiz](https://github.com/Coffeiz) 参与这些改动。

#### 反馈与问题报告

- 暂无。

## [1.7.11] - 2026-11-27

### What's New

#### New Features

- None.

#### Improvements

- Reduce memory use while loading QQ quote reference indexes.
- Keep LoopScope conversation history visible across the unified IM source and legacy platform source names.
- Fix Vite development loading for source paths and prebundle Arco Design.
- Watch shared Mermaid renderer sources for Vite development updates and associate LoopScope history with runs only when messages have an explicit run ID.

#### Fixes

- Keep provider model and context budget snapshots consistent for each run after BYOK settings change.
- Preserve database connections after recoverable connection errors and retry QQ gateway reconnects.
- Render slash-command replies directly so successful commands do not show a false missing-reply notice.
- Preserve canonical chat timeline ordering and compatibility with older open clients for slash-command replies.

#### Contributors

- Thank you to [@Coffeiz](https://github.com/Coffeiz) for contributing these changes.

#### Feedback & Issue Reporters

- None.

### 更新内容

#### 新功能

- 暂无。

#### 改进

- 降低 QQ 引用索引加载时的内存占用。
- 兼容 LoopScope 统一后的 IM 来源和旧平台来源名称，保证历史记录继续可见。
- 修复 Vite 开发环境的源码路径加载，并预构建 Arco Design 依赖。
- 监听 Mermaid 共享源码变化以触发 Vite 热更新，并且仅在 LoopScope 消息含明确 Run ID 时关联运行记录。

#### 修复

- BYOK 设置变更后，每轮运行继续使用一致的模型与上下文预算快照。
- 可恢复的数据库连接异常后保留连接池可用，并修复 QQ 网关重连。
- 斜杠命令回复改为直接呈现，避免命令成功后误报未收到回复。
- 补回旧版打开页面可识别的命令回复事件，并保持消息的标准时间线顺序。

#### 贡献者

- 感谢 [@Coffeiz](https://github.com/Coffeiz) 参与这些改动。

#### 反馈与问题报告

- 暂无。

## [1.7.10] - 2026-11-11

### What's New

#### New Features

- None.

#### Improvements

- None.

#### Fixes

- Count daily memory consolidation under compaction in Admin usage so it no longer skews the main chat cache hit rate.

#### Contributors

- Thank you to [@Coffeiz](https://github.com/Coffeiz) for contributing this fix.

#### Feedback & Issue Reporters

- None.

### 更新内容

#### 新功能

- 暂无。

#### 改进

- 暂无。

#### 修复

- 管理后台将每日记忆沉淀的用量归入压缩，避免影响主对话缓存命中率统计。

#### 贡献者

- 感谢 [@Coffeiz](https://github.com/Coffeiz) 参与修复。

#### 反馈与问题报告

- 暂无。

## [1.7.9] - 2026-11-10

### What's New

#### New Features

- Add a monthly active user metric to the Admin data page.

#### Improvements

- Use the configured model Provider for web search by default, removing the need to deploy a separate self-hosted search service while preserving similar-image search.
- Base context compaction and memory maintenance on Provider-reported usage, adapt maintenance batches to smaller model windows, and show a completion status after IM context cleanup.
- Preserve recent image context across runs within explicit message and size limits.

#### Fixes

- Recover oversized chat requests with one bounded retry while preserving the user's original message and attachments; provide actionable guidance when the request still exceeds the model limit.
- Retry Admin memory maintenance with smaller complete-message batches after a Provider reports an input limit, without overwriting existing memory when the retry cannot finish.
- Restore chat history and interaction cards in chronological order when messages arrive during an active run.

#### Contributors

- Thank you to [@Coffeiz](https://github.com/Coffeiz) for PR #113.

#### Feedback & Issue Reporters

- None.

### 更新内容

#### 新功能

- 管理数据页增加月活跃用户统计。

#### 改进

- 默认使用已配置模型服务商提供的网页搜索，无需另行部署自托管搜索服务，同时保留相似图片搜索。
- 上下文整理和记忆维护依据服务商实际用量；记忆维护适配较小的模型上下文，并在 IM 上下文整理完成后反馈状态。
- 在明确的消息数量和大小限制内，跨轮保留近期图片上下文。

#### 修复

- 聊天请求超限时进行一次有界恢复，保留用户原始消息和附件；仍超限时给出可执行的处理建议。
- 服务商报告输入超限后，管理端记忆维护会缩小完整消息批次重试；重试仍失败时不会覆盖已有记忆。
- 活跃回复期间有新消息到达时，聊天历史和交互卡片仍按时间顺序恢复。

#### 贡献者

- 感谢 [@Coffeiz](https://github.com/Coffeiz) 提交 PR #113。

#### 反馈与问题报告

- 暂无。

## [1.7.8] - 2026-11-05

### What's New

#### New Features

- Allow users to cancel background MCP tool tasks while they are running.
- Add a custom reply style preference that remains independent of the user's persona, and let group auto-replies skip conversations that do not need a response.

#### Improvements

- Add a complete selectable color-palette system, with brand colors separated from Glass/Mono material themes and dark-mode variants.
- Delay open group questions until the conversation has been quiet, and recheck the original question against the latest group context before resuming.
- Preserve chronological message order and stable conversation prefixes when group messages arrive during a running reply.
- Propagate run cancellation through in-flight model and tool work, and report a consistent terminal state.
- Batch and cache knowledge retrieval to reduce repeated work during context injection.
- Unify knowledge retrieval and indexing on Python/Cython while preserving existing recall and access-control behavior.
- Use a consistent scrollable card layout across scheduled tasks, skills, and MCP services.
- Improve outbound web request header handling and destination validation.
- Coordinate concurrent background reflection requests that share a provider cache prefix.
- Keep Mermaid preview zoom anchored to the pointer and preserve the view when returning to 100%.
- Clarify in BYOK and admin settings that MiniMax web search requires an M plan.
- Give the note-writing tool clearer operating guidance and preserve strategy terminology in normal replies.
- Batch consecutive private and group IM messages into one run, persist them as they arrive, and apply the least privilege when a batch contains multiple speakers.
- Improve QQ outbound message delivery reliability.
- Ensure QQ outbound connection prewarming is not skipped on processes with a recently started monotonic clock.
- Move current-group attachment ownership checks behind the attachment service boundary.
- Upgrade msgpack and the embedded Cosign dependency to fixed releases for CVE-2026-114613 and CVE-2026-116587.
- Improve reading large Markdown documents and wide tables, expand the document zoom range, and refine the file library scrollbar layout.
- Soften the selected-date range in dark calendar mode and add consistent hover feedback to group-persona cards.
- Retry transient MiniMax web-search failures with a bounded delay.
- Keep a sent user message visible while its run starts, and save file edits against the latest file version.
- Avoid interpreting dollar-denominated prices as inline math when Markdown math is enabled.
- Keep MCP tool and task requests bounded by their configured request timeout.

#### Fixes

- Keep delayed group-question resumes bound to the exact triggering message and original session, preventing stale batch candidates or prior reasoning state from hijacking the resumed run.
- Order IM history by actual message timestamps so replies completed after newer messages no longer appear before them in later runs.
- Render larger Mermaid diagrams in QQ by scaling them within the output pixel budget; avoid whole-diagram failures from reserved Flowchart node IDs.
- Keep curved Mermaid edge labels inside QQ-rendered PNG images and align multi-line database labels correctly.
- Prevent embedded Base64 image data and oversized grep results from overflowing Agent context; show truncation details in search results.
- Identify MiniMax input-context overflow reported with generic error code 2013 and show actionable guidance.
- Stop reporting MiniMax request-size errors as context-window overflow, so the guidance points at the real cause.
- Copy the Mermaid raster-dimension helper into the production images so the diagram worker no longer misses a module it imports.
- Smoke-start the Mermaid diagram worker during image builds so missing modules or fonts fail the build instead of breaking rendering at runtime.
- Deliver the final QQ streamed reply reliably when earlier streaming content was only partially delivered, and report missing stream terminal events as errors.
- Avoid duplicate QQ messages when a terminal reply revises buffered streaming text.
- Ensure production images include both Cython RAG extensions so initial retrieval works without a runtime compiler.
- Keep tool activity synchronized when switching between chat sessions.
- Keep localized cancellation status messages consistent across supported languages.
- Resolve group @mentions to the correct bot name instead of displaying another bot as Gugu.
- Keep the session title in sync after renaming or switching conversations.
- Prevent empty group reflection jobs and worker shutdown from repeatedly failing when no event loop is running.
- Avoid sending a second “remote execution state unknown” notice after an IM cancellation acknowledgement.

#### Contributors

- Thank you to [@Coffeiz](https://github.com/Coffeiz) for PR #109 and PR #112.

#### Feedback & Issue Reporters

- None.

### 更新内容

#### 新功能

- 支持取消正在运行的 MCP 后台工具任务。
- 在人格偏好之外增加独立的自定义回复风格，并让群聊自动回复跳过无需回应的对话。

#### 改进

- 增加完整的可选配色体系，将品牌颜色与 Glass/Mono 材质主题分开，并为暗色模式提供对应配色。
- 群聊开放问题先等待群内静默，再结合最新群聊上下文复核原问题后恢复处理。
- 群聊消息在回复运行期间到达时，保持历史时间顺序和会话前缀稳定。
- 将取消信号传递到运行中的模型和工具任务，并统一反馈任务终态。
- 对知识检索进行批处理和缓存，减少上下文注入时的重复工作。
- 将知识检索与索引统一到 Python/Cython 实现，保持现有召回和访问控制行为。
- 定时任务、技能和 MCP 服务统一使用可滚动卡片布局。
- 改进联网请求头处理与目标地址校验。
- 协调共享 Provider 缓存前缀的并发后台反思请求，减少缓存竞争。
- Mermaid 预览缩放跟随鼠标位置，缩回 100% 时保留当前视图。
- 在 BYOK 和管理设置中说明 MiniMax 联网搜索需要 M 计划。
- 补充笔记工具的操作指引，并在普通回复中保留策略术语。
- 将连续的 IM 私聊和群聊消息合并为一轮处理，并在消息到达时及时入库；一个批次包含多人发言时按最小权限执行。
- 提高 QQ 出站消息发送的可靠性。
- 修复进程单调时钟启动时间较短时 QQ 出站连接预热被误跳过的问题。
- 将当前群附件归属校验移入附件服务，避免 Agent 工具直接查询 ORM。
- 将 msgpack 和内置 Cosign 依赖升级到修复 CVE-2026-114613、CVE-2026-116587 的版本。
- 改进大型 Markdown 文档和宽表格的阅读体验，扩大文档缩放范围并调整文件库滚动布局。
- 减弱暗色日历模式下日期范围中间区域的高亮，并为群聊人格卡片补齐悬停反馈。
- 对 MiniMax 联网搜索的临时故障进行有限间隔重试。
- 修复 Run 启动时用户消息气泡短暂消失的问题，并确保文件编辑使用最新文件版本保存。
- 启用 Markdown 行内公式时，避免将美元金额误识别为公式。
- 为 MCP 工具和任务请求应用配置的请求超时，避免服务端无响应时调用持续等待。

#### 修复

- 延迟群聊问题恢复时固定使用原始触发消息和会话，避免旧批次候选或之前的推理状态干扰新一轮判断。
- 按真实消息时间排列 IM 历史，避免较晚完成的回复在后续 Run 中排到新消息之前。
- QQ 支持渲染更大的 Mermaid 图表，并按输出像素预算缩放；补充流程图节点 ID 避开保留字的规则，减少整图渲染失败。
- 修复 QQ Mermaid 图片中的曲线连线标签裁切及多行数据库标签垂直对齐。
- 省略 grep 结果中的内嵌 Base64 图片数据并限制超长行和结果体积，避免搜索结果撑爆 Agent 上下文，同时标明截断原因。
- 将 MiniMax 以通用错误码 2013 返回的输入上下文超限识别为专用错误，并提供处理建议。
- 不再把 MiniMax 的请求体过大错误说成「上下文超限」，让处理建议指向真实原因。
- 生产镜像补入 Mermaid 栅格尺寸辅助模块，避免图表 Worker 在镜像里缺少它自己 import 的依赖。
- 镜像构建期冒烟启动 Mermaid 图表 Worker，缺模块或缺字体时构建即失败，不再等到线上渲染才暴露。
- 修复 QQ 流式内容部分送达时最终回复可能遗漏的问题；缺少流终态时明确报错。
- 修复 QQ 流式终态修订缓冲内容时阶段文本与最终文本重复发送的问题。
- 修复切换会话后工具活动消息未及时同步的问题。
- 统一各语言中的运行取消状态提示。
- 修复群聊中 @ 其他机器人时错误显示为咕咕的问题。
- 修复重命名或切换会话后标题未及时更新的问题。
- 修复群反思任务遇到空消息范围或 Worker 停止时无事件循环而反复失败的问题。
- IM 任务取消已发送确认后，不再重复提示“远端执行状态未知”。
- 确保生产镜像包含 Cython RAG 的两个扩展，首次检索无需在运行时编译。

#### 贡献者

- 感谢 [@Coffeiz](https://github.com/Coffeiz) 提交 PR #109。

#### 反馈与问题报告

- 暂无。

## [1.7.7] - 2026-10-24

### What's New

#### New Features

- None for this release.

#### Improvements

- Shorten the memory-reflection idle window to three minutes.
- Simplify the names of tool permissions available to IM group members.

#### Fixes

- Restore real-time QQ private-chat Markdown replies and avoid sending the final text twice; retain ordinary-reply fallback when streaming is unavailable or fails.

#### Contributors

- Thank you to [@Coffeiz](https://github.com/Coffeiz) for PR #106.

#### Feedback & Issue Reporters

- None for this release.

### 更新内容

#### 新功能

- 本版本暂无新功能。

#### 改进

- 记忆反思闲置窗口缩短至三分钟。
- 简化 IM 群成员可用工具权限名称。

#### 修复

- 恢复 QQ 私聊 Markdown 回复的实时流式传输，避免流式成功后再次重复发送最终正文；流式不可用或失败时保留普通回复回退。

#### 贡献者

- 感谢 [@Coffeiz](https://github.com/Coffeiz) 提交 PR #106。

#### 反馈与问题报告

- 本版本暂无。

## [1.7.6] - 2026-10-24

### What's New

#### New Features

- Undo Agent deletions of projects, calendar events, files and folders from the originating conversation.
- Add MiniMax ASR, a LoopScope reflection diagnostics view, and a calendar action for adding an event to a selected day.
- Add configurable IM tool-detail display modes and load chat tool details only when opened.

#### Improvements

- Retain up to 2,000 messages per session and improve historical conversation search; keep reflection and compression windows independent.
- Set the default model output limit to 25,600 tokens.
- Preserve Markdown formatting when copying chat messages.
- Set the group-reflection idle window to four minutes, prevent passive messages from extending it, and reuse captured prefixes only when restored Provider history matches.
- Keep chat reading position stable while loading older messages and attach tool results to the correct history page.
- Make project and calendar creation idempotent, and reject stale undo when a later Agent edit changed the resource.
- Improve QQ and Telegram streaming around Mermaid images, tool results and message completion; route Telegram attachment downloads through the configured backend egress proxy.
- Improve file-sync recovery and reconciliation after watcher event loss, and add safer batch handling for missing records.
- Improve LoopScope localization and account display, QQ voice attachment handling, audio playback controls, calendar selection colors and file-preview location details.
- Reuse unchanged transient memory indexes to reduce repeated RAG context preparation work.
- Load conversation history by visible page and reuse cached sessions to make switching and scrolling faster.
- Allow main-model requests to wait up to five minutes for long-running multimodal responses.
- Increase QQ outbound connection capacity with a per-host limit of 64 and no global pool cap.

#### Fixes

- Roll back parent-folder deletion when deleting a nested folder fails.
- Fix QQ streaming duplicate prefixes and missing Markdown rendering, and preserve stable text around Mermaid images.
- Retry eligible transient MiniMax streaming errors and retain failed IM run outcomes in Web chat.
- Prevent English edge labels from overflowing Mermaid flowcharts.
- Correct reflection timing and prevent stale or mismatched history from being appended to a captured prefix.
- Fix chat pagination position, mail-preview style leakage and file-sync recovery edge cases.
- Prevent duplicate chat bubbles when streamed messages are reconciled with persisted history.
- Fall back to proactive QQ delivery when a passive final reply fails or its message ID is unavailable.
- Preserve active-run status when switching sessions and refresh session state when a run finishes.

#### Contributors

- Thank you to [@Coffeiz](https://github.com/Coffeiz) for PR #104.

#### Feedback & Issue Reporters

- None for this release.

### 更新内容

#### 新功能

- 支持在原对话中撤销咕咕删除的项目、日程、文件和文件夹。
- 新增 MiniMax ASR、LoopScope 反思诊断页面，以及为选中日期添加日程的操作。
- IM 支持配置工具详情的展示模式；聊天工具详情改为展开时再读取。

#### 改进

- 每个会话最多保留 2,000 条消息并改进历史对话搜索；反思和压缩的窗口策略保持独立。
- 默认模型输出上限调整为 25,600 tokens。
- 群反思闲置收束窗口缩短为 4 分钟，被动消息不再延长窗口；只有恢复后的 Provider 历史匹配时才复用已捕获前缀。
- 加载更早聊天记录时保持阅读位置，并将工具结果放在对应的历史分页中。
- 项目和日程创建支持幂等；咕咕后续修改对象后，网页撤销会检测冲突并拒绝覆盖。
- 优化 QQ 和 Telegram 中 Mermaid 图片、工具结果与流式收尾的发送顺序；Telegram 附件下载使用配置的后端出站代理。
- 改进文件监听事件丢失后的恢复和对账，并完善缺失记录的批量处理安全性。
- 改进 LoopScope 多语言与账号显示、QQ 语音附件读取、音频播放控件、日历选区颜色和文件预览路径信息。
- 复用内容未变化的瞬态记忆索引，减少多轮上下文准备的重复开销。
- 按可见分页加载会话历史并复用会话缓存，提升切换会话和滚动加载的速度。
- 主模型请求最长可等待五分钟，以完成耗时较长的多模态响应。
- 提升 QQ 出站连接池容量：单主机上限为 64，不再限制连接池总数。

#### 修复

- 删除嵌套文件夹失败时回滚父文件夹删除，避免留下部分删除状态。
- 修复 QQ 流式回复重复发送前缀、Markdown 渲染缺失及 Mermaid 图文衔接问题。
- 对可重试的 MiniMax 暂时性流式错误执行重试，并在 Web 聊天中保留 IM 运行失败状态。
- 修复 Mermaid 流程图英文连线标签溢出。
- 修正反思触发时序；历史前缀不一致时不再追加到已捕获快照。
- 修复聊天历史分页位置、邮件预览样式泄漏及文件同步恢复边界问题。
- 修复流式消息与持久化历史合并时重复显示气泡。
- QQ 被动最终回复发送失败或消息 ID 不可用时，自动改用主动消息投递。
- 修复切换会话后运行中状态丢失，并在 run 结束时刷新会话状态。

#### 贡献者

- 感谢 [@Coffeiz](https://github.com/Coffeiz) 提交 PR #104。

#### 反馈与问题报告

- 暂无。

## [1.7.5] - 2026-10-18

### What's New

#### New Features

- Preview and confirm missing file-library records in batches from the sync conflict list.
- Add Provider-native web search for MiniMax, GLM, Qwen, DeepSeek, MiMo and Ollama Cloud, with per-model switches and billing notices.

#### Improvements

- Use distinct file icons for Markdown, Word, PDF, PowerPoint and Excel files.
- Use muted red and green text with matching backgrounds for diff code blocks.
- Keep cut files and folders visibly consistent between the file library and project editor, with shared card action styling.
- Use compact inline rename and todo fields in the project editor.
- Speed up large file copies by streaming data through storage backends.
- Remember the selected calendar view and document or spreadsheet preview size between visits.
- Show the selected choice on the completed Feishu interaction card without a separate tool-status message.
- Stop sending idle SSE heartbeat frames and reduce idle polling while preserving immediate event delivery and periodic account-status checks.
- Refresh IM connection status in already-open chat windows after a bot is connected, updated, unbound, or removed.
- Open `present_file` results only in the browser that initiated the chat request, avoiding unintended playback or previews in other tabs.
- Recognize M3U/M3U8 playlists as text files and avoid revalidating an unchanged extension during file moves or renames.
- Keep calendar overflow items current after events are edited or deleted, and adapt project status counts to the selected theme.
- Keep popup scrollbars inside their animated surfaces and allow project todo lists to scroll without closing the editor.
- Share group reflection memory prefixes and show cold requests and cache rates excluding cold requests in usage statistics.
- Add Telegram to onboarding, simplify IM platform names and use compact cards in two columns.
- Allow selecting and copying Mermaid source in the fullscreen preview.
- Improve search routing, cross-source verification and fact checking for uncertain names, attributes and references.
- Combine web and image search in XNG Search and hide search tools that have no usable configuration.

### Fixes

- Show selected Web chat answers immediately without requiring a refresh.
- Detect Linux file-watcher queue overflow and reconcile missed deletions when the original directory is still intact.
- Preserve calendar and spreadsheet preferences across frontend updates, along with the DOCX viewing mode.
- Retry project-directory reads when a file changes during an in-flight request, avoiding a stale snapshot.
- Keep OSS copy fingerprints matched to the copied source version when the source changes concurrently.
- Hide email-change controls when system email is unavailable and refresh the capability when account settings open.
- Show a loading state while an HTML preview finishes loading.
- Keep the previous project-folder contents visible while refreshed directory data is loading.
- Allow fresh database bootstrap to skip search indexes for columns no longer present in the current schema.
- Keep the calendar all-day separator aligned across the week view.
- Accept text input when completing sandbox authorization prompts.
- Send QQ file attachments and Mermaid images as proactive messages so media delivery does not consume the inbound message's passive-reply allowance.
- Let QQ passive replies rely on platform responses instead of switching to proactive delivery after a locally hard-coded reply count; render all Mermaid charts in bounded batches.
- Center Mermaid state diagram labels, preserve raster colors, and improve text contrast for dark nodes in rendered diagrams.
- Keep the cache-ratio chart scale within its defined 0–100% range.
- Push trash cleanup progress after each item and apply completion events without periodic polling.
- Keep failed XNG searches from automatically consuming paid research and bound Provider search responses and generated output.
- Refresh Provider-specific web search parameters when switching models in an existing conversation, including switching back to a previously used Provider.
- Stop retrying background memory reflection for deleted conversations and clean up their pending buffers.
- Stop automatically retrying IM memory reflection when the model provider explicitly rejects the input, while preserving retries for temporary failures.

### Contributors

- Thank you to [@Coffeiz](https://github.com/Coffeiz) for PR #103.

### Feedback & Issue Reporters

- None for this release.

### 更新内容

#### 新功能

- 文件同步冲突列表支持预览并分批确认本地缺失记录。
- 新增 MiniMax、GLM、百炼、DeepSeek、MiMo 和 Ollama Cloud 原生联网搜索，支持按模型启用并提示可能产生的费用。

#### 改进

- 文件卡片按 Markdown、Word、PDF、PPT 和 Excel 类型显示对应图标。
- diff 代码块使用低饱和红绿文字和对应底色，便于识别增删内容。
- 统一文件库与项目编辑器中文件和文件夹的剪切状态及卡片操作样式。
- 调整项目编辑器内联重命名和待办输入框高度，使其更紧凑。
- 优化大文件复制，按流处理存储数据，减少应用内存占用。
- 记住用户上次选择的日历视图，以及文档字号和表格缩放比例。
- 飞书交互完成后在原卡片显示已选择的选项，不再额外发送工具状态消息。
- 移除 SSE 空闲心跳并降低空闲轮询频率，同时保留业务事件即时推送和账号状态定期校验。
- IM Bot 绑定、更新、解绑或删除后，已打开的聊天窗口会同步刷新接入状态。
- `present_file` 仅在发起对话的浏览器中打开，避免其他标签页意外播放或展示文件。
- 将 M3U/M3U8 播放列表识别为文本文件；移动或改名但未更改后缀时不再重复校验文件类型。
- 日历“更多”列表会同步活动的最新信息；项目看板数量徽标适配用户主题配色。
- 弹层滚动条随弹层动画显示，项目待办列表滚动时不会关闭编辑器。
- 群组与成员记忆反思复用共同资料前缀；用量场景表新增冷请求次数和排除冷请求后的缓存率。
- 新手引导补充 Telegram 接入，IM 卡片改为两列；引导与个人设置统一显示简洁平台名。
- Mermaid 全屏预览源码支持鼠标选择和复制。
- 优化搜索工具分工与复杂任务混合检索，补充多来源比对和具体实体、属性、引用的真实性核验指引。
- XNG Search 统一网页、图像及混合搜索；未配置的搜索能力不再展示给模型。

### 修复

- Web 聊天选择答案后立即显示选择结果，无需刷新。
- 检测 Linux 文件监听队列溢出，在原目录身份未变化时核对并补偿遗漏的删除。
- 前端更新后保留日历、表格偏好及 DOCX 页面适配模式。
- 文件在项目目录请求期间发生变化时重新读取，避免缓存旧目录内容。
- OSS 源文件并发变化时校验复制版本，确保内容指纹与复制结果一致。
- 系统邮件不可用时隐藏邮箱变更入口，并在打开账号设置时刷新可用状态。
- HTML 预览加载完成前显示加载状态。
- 项目文件目录刷新时保留上次内容，避免加载期间文件区闪成空白。
- 全新数据库初始化时跳过当前 schema 中已不存在字段的搜索索引，避免初始化失败。
- 修正周视图全天区域分隔线的显示。
- 沙盒授权询问支持直接输入文本完成授权。
- QQ 文件和 Mermaid 图片改用主动消息发送，不再消耗触发本轮任务的被动回复次数。
- QQ 被动回复限制交由平台响应处理，不再按本地固定条数提前切换主动发送；Mermaid 图表按有界批次处理且不限制单次总数。
- 居中 Mermaid 状态图节点文字，保留栅格图颜色并提高深色节点的文字对比度。
- 用量统计中的缓存率图表固定在 0–100% 范围内。
- 回收站逐项推送清理进度，及时应用完成事件，不再等待定时补查。
- 免费 XNG 搜索失败不再自动调用付费深度研究；限制 Provider 联网搜索响应体、结果及生成输出大小。
- 修复会话中切换 Provider 后联网搜索参数声明沿用历史版本的问题，支持切回原 Provider。
- 修复文件同步在文件被删除或原子替换时整批重试及记录过期指纹的问题。
- 修复模型上游流式失败被误报为内部错误的问题，统一 Web 与 IM 的错误提示和诊断编号。
- 修复已删除会话的后台记忆反思持续重试问题，并清理对应待处理缓冲。
- 修复 IM 记忆反思在模型明确拒绝输入后仍自动重试的问题，暂时性故障继续正常退避重试。

#### 贡献者

- 感谢 [@Coffeiz](https://github.com/Coffeiz) 提交 PR #103。

#### 反馈与问题报告

- 暂无。

## [1.7.4] - 2026-10-16

### What's New

#### New Features

- **HTML files**: preview uploaded HTML documents in the file viewer, with source editing and interactive page controls.
- **Email delivery**: choose plain text, reusable templates, or custom HTML for different email scenarios.

#### Improvements

- **Email skill**: explain when to use each email format, including ordinary correspondence, scheduled messages, and custom visual content.
- **Session security**: keep user authentication tokens in HttpOnly cookies and revoke previously issued tokens after logout, password change, or password reset.
- **Docker builds**: forward proxy settings to the Cosign toolchain build stage for reliable builds in proxy environments.

#### Fixes

- Keep same-page HTML links within the preview document.
- Preserve numbering when QQ replies mix text and images.
- Correct project file sizes and locate search results in the file library.
- Use the selected local date when editing a note record date across UTC-positive time zones.
- Include credentials when LoopScope sends chat requests to Gugu.

#### Contributors

- Thank you to [@Coffeiz](https://github.com/Coffeiz) for PR #102.

#### Feedback & Issue Reporters

- None for this release.

### 更新内容

#### 新功能

- **HTML 文件**：文件预览器支持预览上传的 HTML 文档、编辑源码和操作页面控件。
- **邮件发送**：可按场景选择纯文本、模板或自定义 HTML 格式。

#### 改进

- **邮件技能**：说明普通沟通、定时发送和自定义图文内容分别适合使用哪种格式。
- **会话安全**：使用 HttpOnly Cookie 保存认证令牌，并在退出登录、修改密码或重置密码后撤销旧令牌。
- **Docker 构建**：向 Cosign 工具链构建阶段传递代理配置，避免代理网络下依赖下载超时。

#### 修复

- HTML 预览中的同页链接继续定位到预览文档。
- QQ 图文混排回复保留正确的序号。
- 修复项目文件大小显示和文件库搜索结果定位。
- 在 UTC 正时区修改笔记日期时使用用户选定的日期。
- LoopScope 向咕咕发送聊天请求时携带会话凭据。

#### 贡献者

- 感谢 [@Coffeiz](https://github.com/Coffeiz) 提交 PR #102。

#### 反馈与问题报告

- 暂无。

## [1.7.3] - 2026-10-13

### What's New

#### New Features

- **Telegram interactions**: respond to Agent prompts with native inline buttons.
- **Telegram streaming**: show responses as they are generated.
- **QQ private chat streaming**: stream private replies with configurable message formatting.
- **Personal skills**: create, edit, and organize user-defined skills.
- **Mermaid charts**: preview, enlarge, and export diagrams as PNG on the web; render them as images in IM replies while preserving their position between surrounding text.
- **Mind notes**: edit a note's record date using date-only precision.

#### Improvements

- **Telegram setup**: connect a BotFather bot directly from chat by entering its token.
- **Agent questions**: show open-ended and custom-answer inputs inside Web prompt cards; IM replies continue to use the chat composer.
- **Telegram replies**: show tool results without duplicate raw JSON, with status text localized to the user's language.
- **Telegram formatting**: preserve list and fenced-code formatting when splitting long replies.
- **Telegram buttons**: arrange inline buttons by label length to keep longer choices readable.
- **IM replies**: apply message formatting and streaming consistently across QQ and Telegram.
- **Mermaid rendering**: align IM output with the web renderer, including fonts, node styles, labels, and arrows.
- **Mermaid previews**: refine chart styling and preview interactions.
- **Workspace names**: make workspace name editing easier to use.
- **Prompt caching**: preserve reusable model context across compaction and reflection requests.
- **Search summaries**: include links to the sources behind key findings.
- **LoopScope session monitor**: fill model and token usage details from model-call spans when run summaries are incomplete.
- **Project cards**: maintain project file counts incrementally for project lists and cards.
- **Canvas navigation**: search the current canvas and center the view on a selected card without changing its saved layout or zoom.
- **Agent tool inputs**: use clearer resource-specific parameter names while retaining compatibility with known older calls.
- **Form controls**: improve scheduled-task channel option wrapping and keep input fill colors stable on focus.
- **Chat recovery**: restore persisted assistant replies and link buttons when a streaming update needs recovery.
- **Canvas navigation**: search the current canvas and center the view on a selected card without changing its saved layout or zoom.
- **Agent tool inputs**: use clearer resource-specific parameter names while retaining compatibility with known older calls.
- **Form controls**: improve scheduled-task channel option wrapping and keep input fill colors stable on focus.

#### Fixes

- Keep Mermaid labels within node boundaries and preserve text and diagram order in mixed IM replies.
- Parse fenced Markdown correctly in Telegram replies.
- Preserve Markdown task checkbox state when entering and canceling edit mode.
- Copy Markdown code blocks in browsers where the Clipboard API is unavailable.
- Avoid reloading a file preview when a local save event reports unchanged content.
- Restore source card controls after cross-surface drag operations.
- Refresh the chat title after unlinking its workspace.
- Show concise IM tool completion status without sending tool inputs or raw results.
- Reconcile legacy file-library quota records before permanently deleting files from the trash.
- Recover malformed MiniMax streaming responses and retry empty replies after successful tool progress.
- Preserve repeated follow-up messages and completed tool outcomes when rebuilding conversation context.
- Prevent the account email from being clipped in the profile panel.
- Keep the selected note record date correct in UTC-positive time zones when editing dates.
- Recover malformed MiniMax streaming responses and retry empty replies after successful tool progress.
- Wait for chat history and virtual-list layout to settle before navigating to a referenced assistant message.
- Match selected time-slot colors in week view to month view, including weekend selections.

#### Contributors

- None listed.

#### Feedback & Issue Reporters

- None listed.

### 更新内容

#### 新功能

- **Telegram 交互**：可通过原生内联按钮回应咕咕的交互提示。
- **Telegram 流式回复**：逐步显示生成中的回复。
- **QQ 私聊流式回复**：支持配置消息格式并逐步显示私聊回复。
- **个人技能**：支持创建、编辑和整理用户自定义技能。
- **Mermaid 图表**：网页支持预览、放大和导出 PNG；IM 回复可将图表渲染为图片，并按原顺序插入上下文文字之间。
- **思维笔记**：支持按日期修改笔记记录日期，不要求填写具体时间。

#### 改进

- **Telegram 连接**：可直接在聊天侧栏输入 Bot Token 绑定机器人。
- **Agent 询问**：网页端在问题卡片内直接显示开放回答和自定义回答输入框；IM 仍通过聊天输入框回复。
- **Telegram 回复**：只展示工具调用结果，不再重复发送原始 JSON；状态文案根据用户语言显示。
- **Telegram 格式**：长回复分段发送时保留列表和围栏代码格式。
- **Telegram 按钮**：根据选项文字长度自适应排列内联按钮，提升长选项的可读性。
- **IM 回复**：统一 QQ 与 Telegram 的消息格式和流式行为。
- **Mermaid 渲染**：统一 IM 与网页的字体、节点样式、标签和箭头表现。
- **Mermaid 预览**：优化图表样式和预览交互。
- **工作区名称**：优化工作区名称编辑体验。
- **提示词缓存**：压缩和反思请求会保留可复用的模型上下文，提升缓存复用。
- **搜索汇总**：为主要结论附上实际参考的信息源链接。
- **LoopScope 会话监视器**：Run 汇总信息不完整时，从模型调用 Span 补全模型与 token 用量。
- **项目卡片**：增量维护项目文件数，供项目列表和卡片读取。
- **画布定位**：搜索当前画布并将视野居中到选中的卡片，不改变已保存的布局或缩放比例。
- **Agent 工具参数**：使用更明确的资源专属参数名，同时兼容已知的旧调用格式。
- **表单控件**：优化定时任务渠道选项的换行布局，并保持输入框聚焦时的填充色稳定。
- **聊天恢复**：流式更新需要恢复时，从已保存的消息中恢复助手回复和链接按钮。
- **画布定位**：搜索当前画布并将视野居中到选中的卡片，不改变已保存的布局或缩放比例。
- **Agent 工具参数**：使用更明确的资源专属参数名，同时兼容已知的旧调用格式。
- **表单控件**：优化定时任务渠道选项的换行布局，并保持输入框聚焦时的填充色稳定。

#### 修复

- 修复 Mermaid 标签超出节点边界，以及 IM 图文混排时文字和图表顺序不正确的问题。
- 修复 Telegram 回复中的 Markdown 围栏解析。
- Markdown 预览进入或取消编辑时保留任务框勾选状态。
- Clipboard API 不可用时仍可复制 Markdown 代码块。
- 本地保存事件确认内容未变时，不重复刷新文件预览。
- 跨视图拖放后恢复源卡片操作按钮。
- 解除工作区绑定后立即刷新会话标题。
- IM 工具交互只展示完成状态，避免发送调用参数和原始结果。
- 清空回收站时先校准旧配额记录，避免文件删除后清理任务失败。
- 修复 MiniMax 异常流式响应恢复，以及成功执行工具后最终答复为空时的重试机会。
- 重建对话上下文时保留重复的继续消息和已完成的工具结果。
- 修复个人信息面板中的邮箱文字被裁切。
- 修复在 UTC 正时区修改笔记记录日期时，显示日期可能偏移一天的问题。
- 修复 MiniMax 异常流式响应恢复，以及成功执行工具后最终答复为空时的重试机会。
- 修复首次打开聊天时点击笔记中的助手消息引用未能跳转到对应消息的问题。
- 修复周视图选中时段与月视图颜色不一致的问题，并统一周末选中色。

#### 贡献者

- 暂无。

#### 反馈与问题报告

- 暂无。

## [1.7.2] - 2026-10-13

### What's New

#### Fixes

- Fix a recursive Vue update loop when reading cached project directories, so opening a project's file area no longer hangs.

#### Contributors

- None listed.

#### Feedback & Issue Reporters

- None listed.

### 更新内容

#### 修复

- 修复读取项目目录缓存时触发 Vue 递归更新的问题，避免打开项目文件区时页面卡死。

#### 贡献者

- 暂无。

#### 反馈与问题报告

- 暂无。

## [1.7.1] - 2026-10-12

### What's New

#### New Features

- **Global search**: search file and folder names across the full library, including pinyin queries.
- **Bounded file browsing**: load large directories and recycle-bin contents in pages, with cached results and folder counts.
- **Secure MCP credential prompts**: complete missing MCP credentials in web and IM conversations; values are encrypted at rest and excluded from chat history and model context.

#### Improvements

- **Search and file navigation**: use database indexes for name search, improve global-search navigation, and load referenced files on demand.
- **Live run visibility**: show cross-worker Agent run updates in LoopScope.
- **Web delivery**: cache SPA entry points and static assets more effectively.
- **Mind and canvas**: improve empty and loading states, canvas reference filtering, note title layout, and drag transitions.
- **Tool feedback**: localize active tool-call labels to match the completed tool cards.
- **Scheduled tasks**: remove the tool-call count ceiling.
- **MCP setup**: load server runtime status asynchronously and provide actionable authentication, configuration, and network diagnostics.
- **Credential form**: align secure-save and cancel actions as equal-width buttons.
- **Markdown previews**: lighten table-row hover highlighting for better readability.

#### Fixes

- Validate SMTP sender display names correctly.
- Keep file-library counts responsive and fix stale navigation and cache behavior during file operations.
- Keep unsupported reference types out of canvas search results.
- Reject invalid MCP HTTP header credentials and report endpoint, authentication, and protocol failures without exposing secret values.
- Apply global-search AND/OR modes consistently to pinyin aliases.
- Keep group-chat messages out of the private MCP credential-input flow.
- Install global-search and file-pagination database objects during fresh PostgreSQL bootstrap.
- Add file-pagination indexes when bootstrapping legacy databases without an Alembic version record.
- Fix a race when switching video sources while a preview URL is being renewed.

#### Contributors

- None listed.

#### Feedback & Issue Reporters

- None listed.

### 更新内容

#### 新功能

- **全局搜索**：支持跨全量文件库搜索文件名和文件夹名，并支持拼音查询。
- **有界文件浏览**：大目录和回收站改为分页加载，并复用缓存、显示文件夹计数。
- **MCP 凭据安全补全**：支持在 Web 和 IM 会话中补全 MCP 凭据；凭据加密保存，不进入聊天记录或模型上下文。

#### 改进

- **搜索与文件导航**：使用数据库索引加速名称搜索，改进全局搜索跳转，并按需加载引用文件。
- **运行状态**：LoopScope 可实时显示跨工作进程的 Agent 运行更新。
- **网页加载**：优化 SPA 入口和静态资源缓存。
- **思维与画布**：优化空状态和加载状态，改进画布引用筛选、便签标题布局及拖动过渡。
- **工具反馈**：调用中的工具名称与完成后的工具卡片保持当前界面语言一致。
- **定时任务**：取消工具调用次数上限。
- **MCP 服务配置**：运行状态改为异步加载，并区分认证、配置和网络错误，提供可执行的排查建议。
- **凭据输入表单**：安全保存与取消按钮并排等宽显示。
- **Markdown 预览**：减轻表格行悬停底色，提升内容可读性。

#### 修复

- 正确校验 SMTP 发件人显示名。
- 提升文件库计数响应速度，并修复文件操作期间的导航与缓存问题。
- 画布搜索结果不再包含不支持的引用类型。
- 拒绝无效的 MCP HTTP Header 凭据，并改进 endpoint、认证和协议错误提示，避免泄漏密钥内容。
- 全局搜索中的拼音别名遵循 AND/OR 查询模式。
- 群聊消息不再进入 MCP 私聊密钥输入流程。
- 全新 PostgreSQL 初始化时安装全局搜索和文件分页数据库对象。
- 无 Alembic 版本记录的旧数据库初始化时补齐文件分页索引。
- 修复视频预览地址续签期间切换来源时的竞态。

#### 贡献者

- 暂无。

#### 反馈与问题报告

- 暂无。

## [1.7.0] - 2026-10-10

### What's New

#### New Features

- **Telegram integration**: connect a personal bot for private and group chats; channels are not supported yet.
- **IM platform controls and delivery**: administrators can enable or disable supported IM platforms; configure private/group destinations for Feishu and Telegram, with Telegram scheduled notifications and weekly schedules honoring the user's week-start preference.
- **Manual file reconciliation**: inspect file-sync changes and queue an asynchronous reconciliation with visible progress.
- **Project summaries and file context**: maintain a concise project summary and include project file overviews in Agent context.
- **Local storage quotas**: apply a consistent persistent-storage quota to Local users.
- **Feishu group controls**: configure group permissions and invoke the Agent with @ mentions.
- **Reusable Skills**: let the Assistant manage reusable skills in addition to user-created skills.

#### Improvements

- **File synchronization**: improve watcher reliability, provide reconciliation status in the admin panel, and add periodic full checks alongside incremental updates.
- **File library performance**: load the current directory on demand, reuse cached data, and avoid downloading the full file index for ordinary Markdown previews.
- **Project board performance**: defer archived/deleted lists and collapsed completed cards until requested, and use aggregated project file counts.
- **Tool feedback**: record tool-call duration in conversation history so it remains visible after reopening a session.
- **Agent context and file tools**: prepare RAG and MCP tools in parallel, prioritize recent long-term memory, remove automatic file-content RAG indexing, and use consistent logical paths across file tools.
- **Model diagnostics and multimodal history**: improve provider capability handling and preserve multimodal tool results in conversation history; clarify context-preparation and cache diagnostics in LoopScope.
- **Terminal and conversation resilience**: improve cross-worker terminal cancellation, output delivery, and recovery of live IM conversations in the web client.
- **File and interface details**: improve thumbnail clarity, support extensionless file names safely, and refine note interactions, calendar styling, and checkbox hit areas.
- **Mind and preview experience**: improve the notes layout, Mermaid diagrams, floating previews, and on-demand loading of referenced files.
- **Canvas file-card dragging**: keep unchanged cards stable during z-order updates to avoid rerendering heavy previews, including images, while dragging.
- **Deployment updates**: provide a safer update entry point for split Compose deployments.

#### Fixes

- Exclude deleted notes' titles and bodies from data exports.
- Allow Agent runs to be cancelled while context compression is in progress.
- Refresh file previews for the affected resource and run recycle-bin emptying in the background.
- Improve storage reconciliation and cleanup of orphaned file records.
- Preserve file identity when creating extensionless files and constrain storage keys.
- Improve terminal stop handling and ensure output consumers receive a completion signal when buffers fill.
- Prevent concurrent model preset edits from overwriting each other and retain visible settings guidance while editing.
- Avoid stale IM connection state when the active platform configuration changes.
- Avoid unnecessary full-storage scans on upload, archive, and Shell hot paths while retaining explicit reconciliation for quota accuracy.
- Preserve pending terminal output on normal exit and improve file-view refresh and export-state reporting.

#### Contributors

- None listed.

#### Feedback & Issue Reporters

- None listed.

### 更新内容

#### 新功能

- **Telegram 接入**：支持连接个人 Bot，在私聊和群聊中与咕咕对话；暂不支持频道。
- **IM 平台管理与消息投递**：管理员可启停支持的 IM 平台；支持配置飞书、Telegram 的私聊/群聊投递目标，Telegram 定时通知按用户的一周起始日排列周计划。
- **手动文件对账**：查看文件同步变更，并发起可查看进度的异步对账。
- **项目摘要与文件上下文**：维护简短项目摘要，并将项目文件概览加入 Agent 上下文。
- **Local 存储配额**：为 Local 用户统一持久化空间配额。
- **飞书群聊控制**：配置群权限，并通过 @ 提及调用 Agent。
- **可复用技能**：除用户创建的技能外，支持咕咕维护常用技能。

#### 改进

- **文件同步**：提升实时监听可靠性，在管理端显示对账状态，并增加定期完整核验与日常增量更新。
- **文件库性能**：按需加载当前目录、复用缓存；普通 Markdown 预览不再拉取全量文件索引。
- **项目看板性能**：归档/删除列表和折叠的已完成项目按需加载，项目文件数改用聚合计数。
- **工具反馈**：将工具调用耗时保存到会话记录，重新打开会话后仍可查看。
- **Agent 上下文与文件工具**：并行准备 RAG 与 MCP 工具、优先注入较新的长期记忆、停止自动索引文件内容，并统一文件工具的逻辑路径映射。
- **模型诊断与多模态历史**：完善 Provider 能力处理和多模态工具结果的历史保存，并细化 LoopScope 的上下文准备与缓存诊断。
- **终端与会话韧性**：改进跨工作进程的终端中断与输出交付，并增强 IM 会话在网页端的实时续接。
- **文件与界面细节**：提升缩略图清晰度，安全支持无扩展名文件，并改进笔记交互、日历样式和复选框点击区域。
- **思维导图与预览体验**：优化笔记布局、Mermaid 图表、浮动预览以及引用文件的按需加载。
- **画布文件卡拖动**：卡片层级变化时复用未变化的卡片，避免图片等重型预览随拖动重复渲染，提升拖动响应。
- **部署更新**：为分体 Compose 部署提供更安全的更新入口。

#### 修复

- 数据导出不再包含已删除笔记的标题和正文。
- 上下文压缩期间可以取消 Agent 运行。
- 文件预览只因对应资源变化而刷新；清空回收站改为后台执行。
- 改进存储对账并清理孤儿文件记录。
- 创建无扩展名文件时保留正确文件身份，并约束存储键。
- 改进终端停止流程；输出队列已满时仍能通知消费者结束。
- 避免并发编辑模型预设时相互覆盖，并在编辑期间保持设置提示可见。
- IM 平台配置变化后及时更新连接状态，避免继续显示失效入口。
- 避免上传、归档和 Shell 热路径执行不必要的全存储扫描，同时保留显式对账以维护配额准确性。
- 正常退出时保留待发送的终端输出，并改进文件视图刷新和导出状态展示。

#### 贡献者

- 暂无。

#### 反馈与问题报告

- 暂无。

## [1.6.0] - 2026-10-05

### What's New

#### New Features

- **Email-verified registration and account recovery**: when system SMTP is available, new accounts must verify a one-time email code; administrators can control this requirement, and password recovery accepts a username or email and shows a masked destination address (#77).
- **Optional action follow-through guard**: users can enable a guard that nudges the Agent only when an explicit action request is declined without execution.

#### Improvements

- **Shell and workspace consistency**: unify Shell execution and authorized workspace mounts, show users their own workspaces in user-created terminals without requiring Agent sandbox authorization, and safely migrate existing local-storage layouts.
- **Faster Skills page**: load the tool catalog on demand instead of blocking the initial page view.
- **Scheduled task replies**: deliver the Agent's final response directly, avoiding an extra summary round.
- **File naming support**: upload dotfiles and rename files while editing their extensions.
- **Media and theme details**: remember video volume, align file selection overlays and marquee frames with the active theme, and use consistent compact progress bars.
- **Interface details**: align checkbox styling and input sizing, tighten memory settings spacing, and match inline note-title editing to its display size.
- **Deployment safety**: stop application and external sandbox writers before workspace migration, create paired database/storage backups, and keep failed migrations in a recoverable stopped state.

#### Fixes

- Preserve run outcomes and completed execution history through interrupted streams; improve retry budgets and context-compaction boundaries.
- Correct reflection history projection, clear stale interaction cards when starting a new session, and keep action-confirmation instructions waiting for the user's response.
- Bind dangerous Shell confirmation to the exact command and execution context, consume it once, and prevent Shell permission setup from following symlinks.
- Prevent renaming text files as binary files or binary files as text files without converting their contents.
- Fix archive-import mapping and conflict detection, including restoring session-bound pending queues under the imported session's ID and keeping drafts recoverable when conversations are excluded; valid preflight jobs can be resumed, and failed or unexecuted jobs and their staged data can be cleaned up.
- Fix export cancellation and concurrent lease-finalization races; skip unnecessary backup and migration when the unified deployment already has the new workspace layout or an empty database.
- Correct Compose deployment guidance for the unified and split sandbox architectures.
- Keep skill-form labels from unexpectedly focusing inputs, and prevent long tool names and descriptions from overflowing their cards.
- Stabilize floating video preview sizing/loading and fix Mind preview/timeline updates.
- Refine the video playback control overlay for a more consistent appearance.

#### Contributors

- None listed.

#### Feedback & Issue Reporters

- Thank you to [@Coffeiz](https://github.com/Coffeiz) for reporting [#77](https://github.com/Coffeiz/Gugu-web/issues/77).

### 更新内容

#### 新功能

- **邮箱验证注册与账号找回**：系统 SMTP 可用时，新账号必须完成一次性邮箱验证码验证，管理员可单独控制此要求；密码找回支持用户名或邮箱，并显示脱敏后的收件地址（#77）。
- **可选的行动跟进守卫**：用户可开启守卫；仅当明确要求执行而 Agent 未执行并选择推脱时，才提醒它继续处理。

#### 改进

- **统一 Shell 与工作区行为**：统一 Shell 执行和授权工作区挂载；用户创建的终端可查看本人工作区，不需要 Agent 沙盒授权；已有本地工作区可通过安全迁移切换到规范目录布局。
- **加快技能页载入**：工具目录改为按需加载，不再阻塞技能页首次显示。
- **定时任务回复**：直接投递 Agent 的最终回复，省去额外总结轮次。
- **文件命名支持**：支持上传点文件，并可在重命名时编辑扩展名。
- **媒体与主题细节**：记住视频播放器音量；文件选中覆盖层和框选框适配当前主题；统一紧凑进度条样式。
- **界面细节**：统一复选框样式和输入框高度，收紧记忆设置卡片间距，并让思维导图待办预览及时响应状态变化。
- **部署安全**：工作区迁移前停止应用与外部沙盒写入方并成对备份数据库和文件；迁移失败时保持停服，支持一致恢复。

#### 修复

- 中断流时保留运行终态和已完成的执行历史；改进重试预算与上下文压缩边界。
- 修正反思历史投影；新建会话时清除旧交互卡片；操作确认指令会等待用户答复。
- 危险 Shell 确认绑定到精确命令和执行上下文，且仅消费一次；修复 Shell 权限配置跟随符号链接的问题。
- 阻止文本文件与二进制文件在未转换内容时互相改名为对方格式。
- 修复归档导入映射与冲突识别：会话待发队列会绑定到导入后的会话 ID；未导入会话时草稿仍可恢复。支持恢复仍有效的预检任务，并清理失败或未执行任务及其暂存数据。
- 修复归档导出取消与任务租约并发收尾竞态；一体化部署已完成工作区迁移或数据库为空时，会跳过不必要的备份和迁移。
- 校准一体化与分体沙盒架构对应的 Compose 部署说明。
- 技能表单字段标题不再意外聚焦输入框，过长的工具名称和说明不会溢出卡片。
- 修复浮动视频预览尺寸/加载状态不稳定，以及思维导图预览和时间轴更新问题。
- 调整视频播放控制按钮的遮罩显示效果。

#### 贡献者

- 暂无。

#### 反馈与问题报告

- 感谢 [@Coffeiz](https://github.com/Coffeiz) 通过 [#77](https://github.com/Coffeiz/Gugu-web/issues/77) 提供反馈。

## [1.5.0] - 2026-10-03

### What's New

#### New Features

- **User data portability**: export encrypted archives, preview imports, incrementally import or replace portable account data, and undo a replacement within seven days.
- **Calendar reminders**: configure delivery channels and QQ direct-message or group targets when creating or editing events.
- **GuguChat audio playlist**: play audio continuously, switch tracks, choose repeat or shuffle, and view playback progress in the mini player.
- **Parallel tool execution**: run independent tools concurrently within one model round, with bounded concurrency, a configurable safe-tool set, and visible queued/running status.
- **Secure outbound proxy**: configure an explicit proxy for web retrieval and external file downloads while keeping URL/SSRF checks and TLS validation in place.
- **Single-container sandbox support**: manage the embedded Shell sandbox and its offline runtime bundle in supported single-container deployments.
- **Notifications and group memory controls**: clear notifications and authorize owner personal-memory access per group.

#### Improvements

- **Provider configuration**: configure API format and reasoning depth per Provider, support MiniMax Responses API, and route non-chat calls through the selected protocol.
- **Multimodal capability controls**: align image, audio, and video capability configuration across model settings and runtime requests.
- **Agent context and run lifecycle**: improve history search timestamps, cache-prefix reuse and long-conversation compression; preserve completed tool history on interruption and make run cancellation/finalization more consistent.
- **Tool contracts and feedback**: improve parameter correction guidance and project, calendar, and canvas tool behavior so validation failures and ambiguous targets are easier to resolve.
- **File operations**: improve archive download, compression and extraction interactions across project files and the file library.
- **Shell scope and deployment**: clarify execution scope and sandbox requirements, and improve single-container update state and sandbox permission handling.
- **Import storage scalability**: paginate private object-storage prefix scans for migration tasks.
- **Knowledge and deployment guidance**: improve knowledge timestamps and search, and document complete Compose/NAS deployment paths.

#### Fixes

- Fixed concurrent Shell terminal events receiving conflicting sequence numbers.
- Fixed stale progress after emptying the recycle bin and restored its confirmation gate in automatic mode.
- Fixed data-portability import/replace recovery, duplicate migration tables and migration-head conflicts; archive downloads now stay on the current site instead of navigating to a backend localhost URL.
- Fixed duplicate file-sync folder projections, false success feedback when copying chat content, and project/calendar/canvas tool contract edge cases.
- Fixed IM attachment echoes and multimodal request assembly, and corrected Admin multimodal-probe event naming.
- Improved MiniMax error classification and voice feedback; fixed safe switching between official API protocols from the same provider.
- Fixed Responses and Anthropic reasoning/tool-call history restoration, non-chat protocol selection, and Provider request diagnostics using the active request configuration.
- Fixed invalid tool calls disrupting safe parallel batches, and improved actionable parameter-type correction hints.
- Fixed interrupted runs losing completed execution history, Provider finalization inconsistencies, Shell quota accounting, and sandbox proxy/offline bundle setup.
- Added password confirmation during registration to catch mistyped passwords.
- Fixed cursor placement when clicking the upper or lower area of single-line inputs.

#### Contributors

- None listed.

#### Feedback & Issue Reporters

- None listed.

### 更新内容

#### 新功能

- **用户数据可移植**：支持生成加密归档、导入预检、增量导入或替换可移植账号数据，并可在七天内撤销替换。
- **日历活动提醒**：创建或编辑活动时可配置提醒渠道及 QQ 私聊/群聊目标。
- **GuguChat 音频播放列表**：支持连续播放、切换曲目、循环或随机播放，并在迷你播放器中查看播放进度。
- **并行工具执行**：单个模型轮次内并发执行相互独立的工具，支持有界并发、可配置的安全工具范围和排队/运行状态显示。
- **安全出站代理**：为网页读取和外部文件下载配置显式代理，同时保留 URL/SSRF 校验和 TLS 验证。
- **单容器沙盒支持**：在受支持的单容器部署中管理内置 Shell 沙盒及离线运行镜像包。
- **通知与群聊记忆控制**：支持清空通知，并可按群授权读取 owner 个人记忆。

#### 改进

- **Provider 配置**：按 Provider 配置 API 格式和思考强度，支持 MiniMax Responses API，并让非聊天请求遵循所选协议。
- **多模态能力控制**：统一模型设置与运行请求中的图片、音频和视频能力配置。
- **Agent 上下文与运行生命周期**：改进历史检索时间、缓存前缀复用和长对话压缩；中断时保留已完成的工具历史，并统一 run 取消与收尾行为。
- **工具契约与反馈**：改进参数纠正提示及项目、日历、画布工具行为，让校验失败和定位歧义更容易处理。
- **文件操作**：改进项目文件和文件库的压缩包下载、压缩与解压交互。
- **Shell 范围与部署**：明确执行范围和沙盒要求，并改进单容器更新状态及沙盒权限处理。
- **迁移存储扩展性**：对象存储私有前缀扫描支持分页处理。
- **Knowledge 与部署说明**：改进 Knowledge 时间与检索，并补充完整 Compose/NAS 部署路径。

#### 修复

- 修复并发 Shell 终端事件序号冲突。
- 修复清空回收站后的进度残留，并恢复自动模式下清空操作的确认门。
- 修复数据可移植导入/替换恢复、迁移重复建表及多个 migration head；归档下载不再跳转到后端 localhost 地址。
- 修复文件同步重复投影文件夹、聊天复制失败却提示成功，以及项目/日历/画布工具契约边界问题。
- 修复 IM 附件回声和多模态请求组装问题，并校正 Admin 多模态探测事件名。
- 完善 MiniMax 错误分类和语音反馈；修复同一厂商官方 API 协议之间安全切换的问题。
- 修复 Responses 与 Anthropic 推理/工具调用历史恢复、非聊天协议选择，以及上下文诊断未沿用实际 Provider 请求配置的问题。
- 修复无效工具调用打断安全并行批次的问题，并改进参数类型错误的可执行纠正提示。
- 修复中断运行丢失已完成执行历史、Provider 收尾不一致、Shell 配额核算及沙盒代理/离线镜像包配置问题。
- 注册时增加确认密码输入，避免因密码输错而无法登录。
- 修复点击单行输入框文字上下区域时光标跳到首尾的问题。

#### 贡献者

- 暂无。

#### 反馈与问题报告

- 暂无。

## [1.4.0] - 2026-09-25

### 新功能

- **Admin Docker 多部署模式更新**：更新页识别一体化 Compose、分体 Compose 和纯 Docker 单容器部署；受支持的部署可按对应安全边界执行在线更新，不支持或无法识别的配置会显示原因与手动更新指引。
- **通用自动模式**：GuguChat 可切换自动模式，自动通过操作确认；权限授予、访问范围扩大和澄清问题仍需用户确认。
- **Worker 消息准入背压**：限制进程内尚未确认的消息数量，超出部分留在 Redis 队列；运行中的 Agent 并发上限调整后可即时生效。
- **Admin 调试日志检索**：支持按条件搜索并分页查看调试日志。
- **可配置默认问候语**：管理员可控制新会话是否显示默认问候。
- **画布便签搜索与聊天引用**：支持全局搜索便签、按标题引用，并可将便签拖入 GuguChat。
- **当前时间工具**：需要实时日期、星期和时间时，Gugu 可通过独立工具获取当前时间。

### 改进

- **统一多媒体读取**：`read_file` 支持批量读取文件库图片、历史附件、音频和视频；优先使用当前模型的多模态能力，网络读取仅限图片。
- **大附件流式接收**：IM 单条消息附件总量上限提升至 512 MiB，并以流式方式暂存，减少大文件接收时的内存占用。
- 文件全量校验时分块提示内核回收已读取的大文件缓存，降低同步扫描造成的可回收内存占用。
- **沙盒 Compose 与离线分发简化**：默认 Compose 提供沙盒运行环境；收敛重复服务配置，支持离线镜像包部署。一体化应用镜像不再内嵌沙盒执行镜像。
- **Agent 自动化边界统一**：普通交互不再受产品级工具调用次数限制；定时任务保留独立执行预算。工具循环与确认策略统一，保留 destructive 运行时保护。
- **上下文缓存与反思诊断增强**：统一反思触发阈值，空闲收束缩短至 3 分钟；改进压缩缓存复用、缓存命中变化诊断及反思失败关联，并修正重复注入与缓存率统计。
- **闲置压缩缓存复用**：压缩请求复用主会话快照前缀，减少重复上下文并提升缓存命中稳定性。
- **消息时间注入**：批量消息保留原始发送时间，实时当前时间改由独立工具提供，减少动态尾部变化。
- **文件与工作区工具优化**：统一个人、项目和工作区目录操作，限制过深目录遍历、降低 grep 读取开销，并按用户时区显示文件日期。
- **部署与运行状态更清晰**：改进多部署模式在线更新、镜像构建缓存命中和 Admin 沙盒状态识别。
- **界面细节统一**：统一弹窗关闭按钮样式与文件大小显示；优化 Markdown 任务列表、模型列表弹层和用量面板标识。
- **文件预览扩展**：支持 CSV 表格预览与原文切换，字幕和播放列表文件按文本只读预览；未知扩展名会先探测内容，避免把二进制文件误当正文。

### 修复

- 修复记忆反思在上下文未达到模型实际 90% 用量时提前压缩、压缩请求无法复用主对话缓存前缀的问题。
- 修复 Anthropic 兼容接口跨轮重复恢复旧工具调用，导致 MiniMax 等服务返回 400 的问题。
- 修复交互终端大量输出时 FitAddon 未计入终端内边距、导致底部内容被裁切的问题；面板尺寸变化时会重新适配终端行列。
- 修复停止或中止 run 时的流状态竞态及执行历史未完整持久化。
- 修复 Responses 分支请求协议及 system instructions 不匹配，确保压缩等分支调用使用对应 API 格式。
- 修复内置 PostgreSQL / Redis 就绪检查竞态，以及会话消息持久化同步问题。
- 修复旧默认 Compose 切换到内置 PostgreSQL/Redis 时可能丢失数据或队列的问题；迁移备份缺失会拒绝启动，并提供受控导入流程。
- 修复默认 Compose 在线更新错误要求独立 PostgreSQL/Redis 服务的问题；Docker Socket 改由受限 updater 服务持有。
- 修复用户技能与 MCP 工具关联、反思内容重复注入、QQ 手动压缩用量统计及用量面板模型行标识问题。
- 修复 Admin 将应用容器 Docker 状态误报为 Shell Rootless 执行器状态。
- 修复 Markdown 任务列表行内代码布局、文件创建日期时区显示及新手引导模型列表弹层交互。
- 修复生成流心跳短暂丢失时被误回收，刷新页面后才能看到工具调用和回复的问题。

## [1.3.2] - 2026-09-19

### 新功能

- **@ 引用与全局搜索支持技能 / MCP / 定时任务**：聊天 @ 补全、便签引用和顶栏全局搜索现在都能搜到技能、MCP 服务和定时任务；@ 技能咕咕可直接装载其内容，@ MCP 服务可调用其工具（凭据与端点不进上下文），@ 定时任务可查看或调整它；聊天里点击这三类引用 chip 直接跳转对应管理页。
- **定时任务投递目标与周期选择**：Web 侧定时任务可投递到 QQ 群或私聊（当前会话目标自动兼容 QQ 渠道）；周期表单把工作日/周末合并为「每周」并支持勾选周几。
- **文件重命名可同时修改后缀**：文件库、项目文件区和最近文件面板支持分段编辑名称与后缀；只修改文件名和存储路径，不转换文件内容。

### 改进

- **记忆反思闲置收束**：owner 记忆在固定轮数阈值外，连续 15 分钟无新对话也会自动反思；owner 与群/群友反思共用闲置策略和追加分支执行入口。
- **反思复用主会话分支**：知识反思、记忆反思和群反思统一追加到原会话分支执行，复用已有上下文前缀；反思任务只追加规则和处理边界，不再重复发送整段目标消息，进一步降低输入量并提升跨轮缓存命中率；清理旧的独立反思和实验性缓存实现。
- **反思触发统一按 admin 阈值**：记忆反思严格按管理后台设置的轮数阈值触发，工具回合不再提前立即反思，与普通回合同一口径计数。
- **长流程上下文滚动压缩**：工具调用持续过程中滚动摘要较早历史，保留当前请求和最近完整执行轮，降低长对话上下文溢出风险。
- **LLM 调用失败自动重试全链路统一**：各 provider 链路统一重试节奏（上游过载/超时自动重试），重试过程对用户可见，错误提示带脱敏后的上游标签；修复 OpenAI 兼容链路缺重试的问题。
- **文件空间语义统一**：文件夹工具统一支持个人、项目和工作区三类空间，创建、浏览、移动等操作返回明确的空间与路径信息。
- **循环诊断可观测性**：为工具轮次、provider 重试、重复调用熔断和轮次上限增加脱敏结构化诊断记录，便于定位偶发空转问题。
- **TextViewer 相对图片直接显示**：Markdown 预览里的相对路径图片自动定位到文件库同库文件显示；图片链接改索引化查找，多图文件打开不再卡顿。
- **QQ 群 @ 成员识别白名单**：多机器人同群场景下，@ 已登记群成员的消息按群记忆转换识别，不再漏认或全员误响应。

### 修复

- **取消工具调用后的强制自动复查**：工具执行结果直接交给模型继续收束，不再无条件追加读取或复查轮次；保留重复调用、工具预算和绝对轮次守卫，避免任务无限循环。
- **文件搜索与工具状态实时更新**：全局搜索排除已删除文件夹并显示所属位置；工具事件按稳定消息标识更新，修复完成状态、结果气泡需要刷新后才显示的问题。
- **web_download 事务清理**：网络下载前结束文件夹读取事务，连接失效时安全清理，避免后端连接关闭后再次 rollback 导致 `Transaction.rollback` 异常。
- **大文件分片传输**：移除文件发送、文件库上传和 `web_download` 的单文件大小门槛，统一按分块流式传输，并改用文件库/聊天暂存总容量限制；文件播放支持 HTTP Range，降低大音频传输压力。
- **文件流式下载边界**：下载接口补齐文件存在性、删除态和真实大小校验；空文件返回正确的零长度响应，大文件下载改走浏览器直下不占内存，失败给出提示。
- **Responses 工具链与历史兼容**：stale-chain 改走无状态历史时仍使用统一瞬时重试；跨轮工具调用及旧历史出站时补齐 Responses item ID，失败轮次的空 assistant 行不再污染后续上下文。
- **Responses 回退用量统计**：兼容回退成功后仍将本轮 usage/cache 记录到 LoopScope，避免请求成功但后台统计显示为 0。
- **定时任务与反思迁移边界**：只修改任务其他字段或渠道时保留已有 QQ 群目标；升级时将旧版 owner 私聊反思缓冲按 session 拆分迁移。
- **Sandbox 运行状态检查**：由 sandboxd 检查其实际管理的 Rootless runtime，不再误探测 Backend/Worker 的 Docker daemon；修正 sandboxd 和一次性容器继承的 HTTP 健康检查配置。
- **取消/失败的 run 保留已生成内容**：run 被取消或失败时，已产生的展示产物照常落库，不再整场消失。
- **MCP 动态工具确认循环**：动态工具确认门桥接统一确认按钮，修复确认后再次弹确认的死循环。
- **LLM 流式解析崩溃兜底**：anthropic 兼容端点流式解析越界时自动降级非流式重试，不再整次请求报错。
- **send_file 报 NameError**：分块流式改造遗留的变量引用修正，本地路径文件发送恢复正常。
- **文件气泡 hover 过渡**：亮暗两色的悬停阴影淡入淡出恢复正常（transition 清单补回 box-shadow）。
- **工具事件时间线错序**：失败或取消后按落库时间排序会造成工具事件乱序；改为按真实执行顺序持久化，IM/定时任务会话刷新后工具气泡不再整体跳到对话前面。
- **Markdown 与定时规则解析**：正文中的 Markdown 分隔线不再误删表格内容；修正标准 cron 周字段编号偏移。
- **工具参数约束与纠错提示**：工具目录补充可识别的模式互斥条件，并增强文件编辑、思维笔记结构错误时给模型的调用提示。
- **会话历史交互卡片堆积**：选择卡/确认卡现在随会话消息裁切一起清理（仅已完结的），不再永久累积挤占会话历史；引用分组标签的键名外露修正。

## [1.3.1] - 2026-09-17

### 改进

- **Knowledge 写入边界与 Markdown 输出规范**：只有用户明确要求记住、保存或修改 Knowledge 时才允许写入；普通聊天和自动反思不再视为保存授权，同时按回复复杂度统一标题、粗体、代码块、列表、表格和分隔线的使用规则，并区分持续有效与一次性格式要求，减少格式异常。

- **技能与 MCP 图标统一**：技能使用书本图标，MCP 使用连接器图标，侧边导航与空状态页面保持一致。
- **web_download 连接清理**：修复下载超时后因 PostgreSQL 连接已关闭导致 `Transaction.rollback` 二次报错的问题；下载前结束文件夹校验事务，失效连接会被安全清理。
- **OpenAI 接口格式可显式选择**：OpenAI、Qwen、GLM、DeepSeek、MiMo、Ollama 兼容模式和本地兼容服务支持在模型配置中选择 Chat Completions 或 Responses；Ollama 原生与 MiMo Anthropic 兼容模式继续保留。
- **Responses API 驱动与兼容回退**：Responses 模式改用 OpenAI SDK 的 Responses 流式接口，支持工具调用和 response chain；第三方兼容服务不支持完整 Responses 协议时自动回退 Chat Completions，修复最小探测成功但实际 Agent 请求失败的问题（[#73](https://github.com/Coffeiz/Gugu-web/issues/73)）。
- **Admin Agent 用量视图**：新增排除开发者、包含 BYOK 过滤，以及日/周/月视图；日视图按小时展示，周/月按自然周期展示，并统一统计时区与当前周期边界。

### 修复

- **Responses 前缀缓存统计与跨 run 复用**：正确记录 Responses 返回的缓存命中量，并为固定 instructions 与工具 Schema 使用稳定的缓存路由键；LoopScope 现在能区分固定前缀、历史增长和真实 cache 命中，修复 Responses 模式长期显示 `0 cache` 的问题（[#73](https://github.com/Coffeiz/Gugu-web/issues/73)）。
- **思考内容泄漏防护**：仅识别并清理明确的思考块标记，不再把普通文案中的 `thinking`、`think` 等词误判为隐藏思考内容；模型服务错误与内部异常提示也分开处理，避免把后端细节直接展示给用户。
- **工具能力摘要注入**：统一工具字段签名和能力目录注入路径，减少重复 Schema 与无效上下文，MCP 动态工具在摘要模式下仍能保持可调用信息。
- **推理状态与周期导航**：模型池或路由切换到 `off` 时会清理旧 continuation state；管理员修改模型运行配置后同步失效旧状态；修复用量月视图日期溢出及当前周期“下一页”按钮状态不准确的问题。

## [1.3.0] - 2026-09-17

### 新功能

- **MCP 服务接入（PRD-MCP-1）**：新增独立的「MCP」页面（侧栏独立入口，`/skills/mcp` 旧链接自动重定向），可接入 Streamable HTTP 与 stdio 两类外部 MCP 服务，工具按用户动态加载进咕咕的工具集（stdio 经沙盒运行，容器内隔离）；凭据采用槽位制——在服务配置里声明 header/query 槽位，凭据值只在服务端加密保存、按当前用户注入请求，不进日志与模型上下文；支持每服务工具白名单、超时与调用确认门（全部确认/自动调用）；服务数与单服务工具数有上限，超限整服务拒绝加载并给出明确提示。
- **MCP 凭据编辑明文可见**：编辑 MCP 服务时已保存的凭据值直接回显在槽位里，可查看、修改后保存（只在传输与落库加密）；旧版 headers/query_params 配置在编辑视图自动转换成槽位，保存即迁移。
- **聊天 @ 引用带上文件 id 与目录**：引用文件时咕咕直接拿到文件 id、所在目录路径与目录 id，「把这些图片移到同目录的插画参考」类指令不再需要按文件名搜索定位。
- **@ 引用支持文件夹**：聊天与笔记的 @ 补全能搜到并选择文件夹；引用文件夹时咕咕拿到目录 id、完整路径与内含文件清单，「把这个目录里的图片归类」类指令直接以目录为操作范围。
- **拖文件进聊天直接变 @ 引用**：从文件库或项目编辑卡把文件/文件夹卡片拖到聊天窗口任意位置松手，即转成 @ 引用 chip（不产生附件拷贝）；悬停有「松开，添加为引用」提示，重复拖同一对象自动去重。

### 改进

- **恢复一体化镜像内置 PostgreSQL/Redis（单容器一键部署）**：`docker run` / NAS 面板单容器部署重新开箱即用（内置库 supervisord 托管、只监听 127.0.0.1）；持久化守卫要求 `/data` 绑定宿主机目录，匿名卷默认拒绝启动（`GUGU_ALLOW_ANONYMOUS_DATA=1` 可临时放行），完全未挂卷一律拒绝，并兼容 NAS 面板严格权限的映射目录；Compose 部署不受影响。
- **聊天链接按钮（PRD-LLM-24）**：新增 `send_link_buttons` 工具，咕咕可在回复下方渲染可点击的链接按钮组；QQ/飞书走原生卡片按钮，微信与不支持的场景自动降级为文本链接；网页端气泡下方渲染安全锚点按钮（新标签打开 + noopener）；出站层对 URL 做二次校验（https、凭据/内网/端口拒绝、部署级域名白名单），不信任上游原始链接。
- **知识清单截断如实提示**：知识条目超过清单容量时明确标注剩余条数并引导先列举拿 id 再直读，旧知识不再对模型「隐形」。
- **镜像与运行时瘦身**：罗马音词典换 sudachidict small 档（venv 约 -190MB）、清理未使用的前端字体资源（约 -124MB）。
- **MCP 凭据槽位输入框默认加高**，JSON 槽位一眼可见更多。
- **咕咕文件浏览工具统一为 list_dir**：单入口按路径逐级定位目录（如「素材/2024/插画」），文件夹带文件数，结果截断如实标注并支持确定性分页——大目录不再被当作全量、找不到目录时报错会列出同级可用目录。
- **文件信息弹窗暗色适配**：操作按钮与关闭按钮在暗色主题下使用暗色表面，不再白底突兀。

### 修复

- **登录态处理**：修复用户与管理员登录态失效时的处理；退出登录后重新登录会回到退出前的页面（如 MCP 页），不再跳回首页。
- **Admin 切换 MCP 开关后全局 500**：配置热更新缺 `mcp` 段合并分支，开关一次后 MCP 状态接口持续报「服务器内部错误」且无法恢复；现配置解析保持强类型，开关即关即用。
- **MCP 稳定性复审修复**：空闲会话回收与外呼的竞态、凭据「未修改」被误判为变更等问题修正。
- v1.2.3 单容器部署等待 `postgres:5432` 超时失败的问题随内置库回归一并解决。

## [1.2.3] - 2026-09-15

### 新功能

- **管理员一键重建 RAG 索引**：管理后台新增按用户重建全部 RAG 来源索引的入口，后台执行并显示进度；只更新派生索引，不修改原始文件、对话或业务数据。
- **文件库压缩与解压**：文件库支持把文件/文件夹压缩为压缩包、解压到指定目录；解压时展示进行中反馈，重复的顶层目录自动去除。

### 改进

- **RAG 索引目录统一**：Memory 与统一来源索引统一收纳到用户存储目录的 `.agent/rag/` 下；新版本直接重建，不读取或迁移旧索引目录。
- **文件来源索引收敛为文件名**：文件 RAG 不再读取和切分文件正文，索引体积更小，正文继续通过文件读取和预览链路按需获取。
- **Office 预览交互优化**：改进 DOCX 页面缩放、视图模式记忆、缩放锚点和预览窗口尺寸适配；工具栏比例显示支持小数缩放。
- **预览窗口交互优化**：标题栏支持双击最大化；宽表格和 Office 文档按内容尺寸打开，减少首次打开时窗口尺寸跳变。
- **主题与项目归档布局优化**：亮色模式下内容分割线更清晰，归档/已删除项目收起时不再保留多余底部空间。
- **QQ 键盘按钮按标签宽度自适应换行**：选项多、标签长时不再全部挤一行被截断；按钮按估算宽度贪心排列（行预算常量可按真机校准），长标签独占一行，超出键盘 5 行容量自动退回文本序号兜底。
- **RAG 检索支持按月查询**：数字日期、中文月名和英文月名统一映射为规范月份词项，「三月的记录」「September 的文件」类按月查询不再漏召回。
- **记忆注入更诚实也更宽裕**：明确告知模型「注入的记忆是有限快照，没出现不代表没发生过」，涉及过往事实先检索再回答；注入预算从 2000 提升到 3000 字符，对话压缩摘要目标约 2000 字。
- **Responses 推理续接自动适配**：对 OpenAI 兼容接口按需探测 Responses 能力，成功时启用续接，不支持时自动保留 Chat Completions；临时网络错误不会长期阻塞后续探测。
- 默认 Compose 统一使用前后端应用镜像，PostgreSQL 和 Redis 由 Compose 服务管理；移除镜像内置数据库启动路径。
- **单容器部署迁移脚本**：镜像不再内置数据库后，v1.2.x 及更早的单容器部署（`docker run` / NAS 面板，数据在匿名卷或映射目录里、含内嵌数据库）升级前必须先运行 `scripts/migrate-single-container-to-compose.sh`，自动完成数据库导出恢复、用户文件与凭据迁移；旧容器与旧卷保留不删除，支持 `--dry-run` 预演。该脚本只需在首次迁移到 Compose 时执行，已经使用 Compose 持久化卷的部署后续升级无需重复执行。详见部署文档「从单容器版本迁移」。
- **拆分 backend/frontend 镜像同步发布到 Docker Hub**：业务服务器可直接按语义版本拉取；不发布 Git SHA 镜像标签。
- **镜像签名与更新验签（OCI referrers）**：发布流程对四个镜像做 Cosign keyless 签名，签名以 OCI 1.1 referrers artifact 挂在镜像 digest 下，不再生成 `sha256-<digest>.sig` 普通镜像标签；一键更新前用固定 digest 的官方 Cosign verifier 校验发布签名（锚定 GitHub Actions 发布工作流身份），验签失败即阻断更新。主镜像不内置 Cosign，不增加体积与 CVE 面；灾难恢复可用宿主机 env `GUGU_UPDATER_SKIP_COSIGN=on` 显式跳过（会体现在预检与更新历史中）。

### 修复

- **RAG 冷启动与索引增量更新稳定性**：并发恢复时避免重复启动 worker，冷启动探活使用构建级超时；索引缓存可在统一目录下正确复用和增量更新。
- **XLSX 预览稳定性与安全边界**：限制超大压缩包、XML、图片和表格解析范围；图片按需加载并缓存，超限预览返回明确错误，不再以 500 失败。
- **文档与测试契约同步**：同步 Python 与 TypeScript 文件适配器行为、索引目录结构和构建产物，避免文件正文重新进入 RAG 索引。
- **RAG worker 响应契约**：修复 TypeScript worker 与 Python 调用方之间的响应类型不一致，避免索引任务结果解析异常。
- **上下文缓存稳定性**：清理工具名中的不安全字符，避免工具调用名称污染模型上下文缓存。
- **文件同步配额读取崩溃**：绑定目录对账时配额信息缺失不再抛 `TypeError` 中断同步。（#60）
- **LLM 上下文溢出识别与配置校验**：上下文超限错误能被正确识别并给出可读提示；管理后台保存模型配置时校验「最大输出不得超过上下文窗口」，避免误配导致每次调用必报错。（#60）
- **项目阶段进度卡片**：进度刷新不再滞后；阶段悬停展示增强。
- **笔记时间轴**：拖拽中断后惯性动画不再失控。

### 运维

- **一键更新并入应用容器**：取消独立 updater sidecar，更新执行器并入 app 进程，Docker socket 默认挂载（`GUGU_SELF_UPDATE=off` 可关闭）；未挂载 socket 的部署更新页显示「未启用一键更新」。移除 manifest 签名校验，保留官方镜像 digest 白名单、预检与一键回滚；发布产物不再包含独立 updater 镜像。
- **一键更新生命周期与 rootless 兼容修复**：更新 helper 绕过应用启动入口并继承数据库配置，避免等待数据库后超时；自更新重启后可恢复任务状态，并正确使用宿主机实际 Docker socket 挂载。
- **Office 预览与内容提取去 LibreOffice 化**：docx/xlsx/pptx 预览改为浏览器端直接渲染（懒加载，主包零增加），咕咕读取文档内容改用纯 Python 解析库；镜像瘦身约 700MB，旧式 .doc/.ppt 不再支持服务端提取（预览提示转存）。
- Redis 入站队列启用 AOF 持久化，重启不再丢排队消息。

## [1.2.2] - 2026-09-14

### 改进

- **RAG 检索稳定性与速度大幅提升**：长对话首轮检索不再超时——构建超时放宽到 120 秒、增量同步自动跳过内容未变的文档、冷启动从 15 秒以上超时降到 4 秒左右；自动召回超时窗口放宽到 10 秒，大索引快照落盘不再阻塞当次搜索。
- **Docker Compose 自动更新使用 Docker Hub 一体化应用镜像**：清单固定 `gugu-web` 镜像 digest；拆分 backend/frontend 镜像留在 GHCR 业务发布链路中。
- **镜像发布改为版本号标签**：停止发布 Git SHA 镜像标签，稳定版继续维护 `latest` 别名。
- **自动召回切向量融合策略**：未配置 embedding 时不再被误判为禁用，检索按混合策略正常回退。
- **send_file 标题全来源通用**：修复 `file_id` + `title` 组合被误拒，标题参数对所有来源生效。

### 修复

- **RAG 注入内容不再重复**：记忆类记录的摘要原是正文截断拷贝，导致每条注入内容出现两遍；现自动去重，存量数据无需迁移。
- **文件卡误点击系列**：重命名拖选松手到别的卡片上不再误开预览或进目录；在卡片内输入框中点击不再被当成卡片点击；按下的目标被移出 DOM 时不再误触发。
- **确认门授权原子消费**：一次性授权在并发下不会重复使用。
- **当前时间提醒边界明确**：避免把仅供时间参考的系统提醒原文带入回复。
- **egress 引导服务启动脚本权限兼容修复**；聊天输入框文字下沿不再被裁切。

## [1.2.1] - 2026-09-13

### 改进

- **敏感操作确认范围统一**：画布、项目、日历、客户和回收站等批量删除可一次确认完整目标集合；定时任务创建/修改也统一接入确认，沙盒权限支持批量授权或撤销，但仍逐任务隔离，不会扩展到未选任务。
- **句末冒号自动续写**：回复以冒号结束时会自动尝试补全，减少半句话结束，也避免把普通说明误判成工具操作承诺。

### 修复

- **批量操作确认边界修复**：回收站仅有文件或文件夹时也能正常发起清空确认；批量沙箱授权确认执行后即失效，撤销后重新授权需要再次确认；画布批量删除缺少便签 ID 时返回参数错误。
- **定时任务附件投递**：文件库文件与暂存附件统一走 IM 附件发送器，修复文件库产物因 `file_id` / `attach_id` 格式不同而漏发，并校验文件归属。
- **项目阶段模板显示与重命名**：已保存的内置模板会随界面语言正确显示；阶段预览不再裁掉字形下伸部分，重命名输入框不再被挤窄，确认和删除按钮保持在行尾。

## [1.2.0] - 2026-09-13

### 新功能

- **会话待发消息队列**：网页聊天里排队发送的消息现在保存到服务端——关闭页面、刷新或换浏览器都能恢复队列并自动继续发送；多个标签页同时打开时通过租约自动防重复派发；排队消息改为输入框上方的气泡卡展示，不再混进对话流。
- **IM「显示中间回复」开关**：个人资料的 IM 面板新增开关（默认开启）。关闭后飞书/QQ 只发送最终回复，不再推送工具调用过程中的中间草稿。
- **Markdown frontmatter 预览**：文件查看器打开 .md 文件时识别并表格化展示 YAML frontmatter 元数据；正文任务勾选按头部偏移映射原始行，不再写错行。
- **新增 list_skills 技能清单工具**：咕咕被问「你有哪些技能」时能按需列出内置与自定义技能的名称、用途与状态，不必加载技能正文。
- **Knowledge 条目触发式描述**：知识条目支持单行 description，进入 RAG 索引文本参与召回，并计入文档版本戳驱动增量重建。

### 改进

- **RAG 检索大幅提速，长对话不再超时**：索引改为增量同步、检索服务抽成常驻进程并加大缓存预算——长对话每轮之后的第一查从 5-10 秒全量重建降到几十毫秒，2 秒以上的检索卡顿不再出现；文件等大来源索引重建持续失败的问题一并修复。
- **界面主题：常驻内容面去磨砂**：常驻内容面板默认去掉背景模糊，只保留半透明底色与描边；模糊效果保留给弹窗、菜单等临时浮层；卡片取消整卡 hover 变色，反馈集中在内部控件。整体更清爽，滚动与渲染开销更低。
- **上传上限统一提到 512MB**：聊天附件与文件库上传上限（原 10MB / 200MB）统一提到 512MB，超限提示按新上限计算；上传改为分块流式处理，大文件不再一次性占用整块内存。超过 64MB 的覆盖上传不再支持网页端撤销（避免为撤销留存双份大文件）；语音录音超过 64MB 会被拒绝，超大音频附件按原格式暂存、不再做进程内转码。
- **画布与定时任务写入接入确认门**：画布批量操作、定时任务创建与修改现在会弹出确认卡，与其它敏感操作同一套确认体验。
- **沙盒出网代理开箱即用**：非 Compose 部署新增 `gugu-sandbox-egress` 引导服务，自动拉起 Squid 代理容器；出网档位按管理后台配置生效。
- **时间提醒不再打断前缀缓存**：当前时间从对话历史移到每请求动态注入，跨天等时间变化不再导致模型前缀缓存整段失效。
- **咕咕删除项目改为软删除**：与网页端同口径，删除的项目不再直接消失。
- **镜像基础包安全补丁完整化**：生产分离部署与一体化镜像改为直接从 Debian security pool 做整段安全升级，消除镜像源同步滞后残留的 gzip/glib/mbedtls/pcre2/sqlite3/libssh2/perl 等 HIGH/CRITICAL 漏洞。

### 修复

- **ask_user 无选项提问网页端无法回答**：不带选项的提问此前在网页端没有任何回答入口，现提供自由输入的兜底回答。
- **压缩后上下文重复拼接**：摘要水位竞态导致「新摘要 + 旧基线」重复拼进上下文；工具调用参数跨轮次字节保真，修复旧会话工具历史导致 DeepSeek 请求失败的问题。
- **QQ 回复顺序错乱**：ask_user 选择卡先于说明文字到达——现在交互卡发出前先冲刷本轮已生成的正文。
- **沙盒 `curl -o /dev/null` 误报越界**：路径守卫放行容器内 `/dev` 标准设备路径。
- **视觉能力判定过严**：自定义模型名或未点「检测」的新预设显式开启视觉后，不再被静态能力表反向否决。
- **杂项**：对象卡链接内加粗文字不跟随 hover 变色、日历侧栏事件描述长文本溢出、项目颜色传语义色名被规范化为 None、Admin「记忆压缩」页签读错模板文件导致恒为空。

## [1.1.4] - 2026-09-11

### 改进

- **Knowledge 检索不再偶发报内部异常**：TS RAG worker 与缓存的索引 revision 不一致时，旧版本会带着内部异常类名回执给模型；现在 RAG 层会先作废缓存并按当前 revision 全量重建一次再重试，模型和用户都看不到这条故障，只在 gugu-diag.log 留诊断。

### 修复

- **工具回执不再透传内部异常类名**：把已知内部异常注册成对人话（索引重建中请稍后重试），工具报错只给一句话；类名与原始消息仍按规范只进受限诊断出口，模型不再据此误判服务挂了。新增同类型异常只需在注册表里登记一行。
- **磁盘旧版本 RAG 索引自动清理**：RAG 用户索引目录多了按制品版本戳清理，不一致且严格更旧的索引不再等 30 天 TTL、升级 / 重建完直接回收；取不到版本或解析不了时一律按未知处理、不删数据。

## [1.1.3] - 2026-09-10

### 新功能

- **Shell 支持复合命令**：沙盒里的普通 Shell 现在可以跑 `&&`、`||`、`;`、管道与重定向，整条命令交给容器内 `sh -c` 解释，语义与终端一致；开启「直跑运行时」后不再误拦引号里的元字符。风险分类、确认门与路径校验边界保持不变。
- **知识库工具补全**：新增 `update_knowledge` 显式修正/更新已有条目（改名、纠错不再误存新条，也不会复活已删除条目）；`save_knowledge` 支持 keywords 检索别名，并在保存前引导先查重合并。

### 改进

- **文件同步更快更省**：同步改为按精确事件单点投影，内容指纹复用 stat 缓存（大小和修改时间没变就不重复哈希），全量补偿扫描从每分钟一次降为每天一次，只给最近 7 天活跃用户的绑定挂监听；列表刷新与空闲时的资源占用明显下降。
- **文件同步不再误报冲突**：咕咕重新生成同名文件、旧整根绑定与工作区分绑定重叠等场景不再被报成待处理冲突，路径也不会被冻结在对账之外；「取消冲突」点击后冲突会真正从列表消失。
- **工作区目录进入文件库**：修复工作区下由 Shell 写入的文件夹整树被拒的问题，`_tools/` 之类的产物现在会正常出现在文件库里，同名目录按工作区隔离。
- **沙盒读写权限自动补齐**：按需为工作区与个人/项目文件根补齐 rootless 身份 ACL（含目录默认 ACL 继承），修复沙盒读不到文件库文件、`edit_file` 改完文件库侧后沙盒侧写入失败的问题；环境不支持 setfacl 时仍退回权限兜底。
- **卡死会话可回收**：重启或崩溃遗留的生成状态会按心跳判活并回收，终止按钮改为直接取消本进程的生成任务（跨进程回退取消标记），会话长期停在「生成中」或基线整理中的情况明显减少，重启打断的整理也不会再永久挡住后续消息。
- **长对话上下文整理**：run 内溢出压缩统一走追加式路径，复用主会话的消息序列与缓存锚点，整理更快、缓存命中更稳。
- **矢量图预览**：SVG 打开即按视口适配（不再以 100% 小图出现），浮窗开窗比例按内容纵横比计算，宽幅 SVG 不再开成竖长窗口、也不再只占屏幕中间一小块。
- **确认门只确认一次**：确认破坏性操作后由服务端按原参数直接完成，不再让模型重新调用一次工具——回复里不会再出现「用户已确认，重新调用…」，工具卡片从「等待回复」直接转为完成，也不会重复弹出确认。
- **上下文整理可见**：run 结束后的基线整理阶段会显示「正在整理上下文」，期间发送的消息明确提示排队；手动执行 `/compact` 时同样显示整理状态而不是无意义的转圈；刷新页面或切回会话也能看到该状态，不再像卡死。
- **暗色模式玻璃 hover 恢复**：普通玻璃面板在暗色下恢复 hover 高亮（幅度按暗色标定），顶栏、日历、文件工具栏的仿玻璃 hover 带淡入淡出；终端页与技能页统一为同一套标准玻璃面板样式（面板本身不带 hover）。
- **工作区文件重命名**：`rename_file` 支持 Workspace 空间的目标文件夹（此前 workspace 目录下改名会误报「目标文件夹不存在」）。
- **Admin 面板**：用量场景统计支持「今日 / 最近 7 天」时段切换；文件同步绑定列表默认只显示有异常或冲突的绑定并显示计数，可一键切回全量列表。
- **技能列表改为卡片**：技能页换成与定时任务同款的悬浮卡片（投影、悬浮高亮、右上角启停开关），停用的技能整卡变淡；原有双列瀑布排布保留。
- **卡片页脚按钮 hover 统一**：定时任务的「试运行/编辑/删除」和技能卡的「编辑/删除」现在共用同一套 hover 表现——文字变亮并浮出一层药丸底色，删除键取红色底；此前两边各写一套，悬停效果不一致。
- **无语言代码块自动高亮**：代码围栏没写语言名时自动探测语言并高亮，不再一律按纯文本显示。

### 修复

- **取消确认后没有下文**：在确认卡上点「取消」，工具气泡会立即显示「已取消」而不是永远停在「等待回复」（刷新后同样正确），收尾回复也作为底部的新消息出现，不再并进工具调用前那条气泡。
- **取消后多余的自我解释**：修复取消收尾被误判为「模型续轮中断」而额外发起一次模型请求的问题，回复不再多出一条解释性内容。
- **确认结果的落库**：确认门重投的真实执行结果现在会写入会话历史，此前刷新或重放可能读到「等待确认」占位。
- **模型转述内部机制**：工具回执不再携带「授权 N 分钟内有效」这类服务端机制说明，咕咕不会再把「系统判定」「没走确认门」这类话讲给用户听。
- **对话里 Ctrl+Z 误伤其它输入框**：聊天输入框历史栈为空时不再把按键放给浏览器文档级撤销，项目、文件库等其他输入框的编辑不会被一并回退；同时修复在文件库点空白处后聊天框「假失焦」导致页面撤销无响应。
- **edit_file 两处故障**：模型把行号传成 JSON 数字时不再被拒绝（string 字段数字归一化），沙盒创建的文件回写时属主变更失败不再中断写入。
- **BYOK 停用后配额接口报 500**：停用 BYOK 凭据后 `/auth/quota` 因缺少 `cache_write` 键直接 500，已修复。
- **图片改后缀成文本**：把图片等非文本文件改成文本后缀（如 png 改成 .py）不再放行，避免产出坏文件；二进制拦截从 docx/pdf/xlsx 扩展到所有非文本源后缀。
- **技能深链刷新重弹**：从聊天里的技能链接打开编辑窗后，地址栏的 `skill=` 参数会被清理，刷新页面不再重新弹出该窗口。
- **Admin 部分文案显示成键名**：模型列表无匹配、感知异常项和配额编辑标题等处不再把 `llmExtraUi.noModelsMatch` 这类翻译键直接显示给用户（语言包分块被重复赋值导致三个语种同时丢键）。
- **聊天气泡引用卡片换行**：气泡里 @ 引用的文件卡片不再被挤成两行，图标固定尺寸、标签单行省略。
- **定时任务清除时间范围**：清除键的「×」不再偏高，悬停时也不再直接跳变；符号换成与其它关闭键同一套的居中图标，底与字色的变化带淡入。
- **技能卡悬停没有高亮**：技能卡的悬浮提亮此前只写在组件内，暗色主题下没有任何可感知变化；现在与定时任务卡共用主题层的同一条 hover 规则，两种主题下提亮表现完全一致。
- **点「停止」不再变成报错**：终止正在进行的生成时正确显示已取消状态，不再弹出「咕咕开小差了」的通用错误。
- **SVG 预览窗口跟随缩放**：拖动浏览器窗口大小后矢量图预览抽屉宽度自动重算；方形图标等无尺寸 SVG 开窗不再被拉成宽条。
- **聊天代码块贴错主题**：消息里的代码块此前只有一套浅色配色，暗色下注释发灰、部分内容甚至隐形；现在语法配色跟随主题切换，用户气泡里的代码块与咕咕气泡使用同一套面板样式，两种主题下都清晰可读。
- **工具参数畸形包装**：模型把数组或整次调用参数包成单键对象时不再执行失败，归一化兜底扩展到两种新的畸形形态。
- **终端残留与输出膨胀**：删除会话后遗留的咕咕终端会被保留策略自动清理（删除会话也会同步关闭其终端），终端输出超过 50 万字符后自动滚动丢弃最旧内容，不再无限占用内存。

## [1.1.2] - 2026-09-08

### 新功能

- **邮件附件**：交互式邮件和定时邮件支持附加文件库文件，也能附带本轮生成的文件；服务端校验文件归属、数量和大小，确认内容包含附件摘要。
- **文件工具整理**：文件工具按领域拆分，`read_file` 支持按行读取，新增跨个人、项目和工作区文件的 `grep` 搜索，文件发送与编辑职责更加明确。
- **用户级无限工具模式**：支持通过 `/unlimited` 解除当前运行的普通工具调用轮次限制，同时保留停止、上下文预算和服务超时保护。

### 改进

- **Docker 一键部署**：未设置 `SECRET_KEY` 时首次启动自动生成并持久化，`/data` 与 `/config` 自动创建或使用 Docker 卷；发布稳定版本时自动同步快速部署文档到 Docker Hub Overview。
- **IM 慢工具进度声明**：保留为可选能力，默认关闭，避免与每轮 draft 重复；需要时可在 Admin 中手动开启。
- **系统能力与用户技能**：系统工具能力按当前运行条件统一注入，用户技能继续按需检索和管理，不再依赖额外 Profile 门控；行为规则不向模型暴露模式标签。
- **确认门交互**：Web、QQ 和其他 IM 在等待工具确认时明确显示“任务已暂停”，确认成功后由服务端恢复原任务并返回真实结果，避免前端提前显示已完成或重复确认。
- **上下文与 IM 稳定性**：收敛压缩、会话基线和批处理时序，改善 IM 多消息、过期交互和文件投递的状态一致性。
- **Workspace 文件落点**：未显式绑定工作区的文件操作统一落到默认 Workspace，路径解析、文件夹移动和 Agent 可见声明保持一致。
- **RAG 与 Knowledge 索引**：来源文档改由索引更新事件构建，召回阶段复用持久化索引；文件读取增加并发上限、Conversation 改为批量查询，并补充文档数量与缓存未命中原因诊断。
- **RAG 召回质量**：召回评分升级 confidence-v4（非线性 IDF 词法归一 × 来源质量 × query match，弱相关召回收紧），Knowledge 语义向量接入混合融合，知识库里语义相关的内容更容易被召回入选。
- **QQ/IM 出站稳定性**：优化多消息发送、群文件过期降级和过期交互提示投递位置，减少消息顺序错乱和提示丢失。
- **文件同步**：存储对账清理已失效的历史冲突，保留仍需要人工决策的单边变化，避免状态页被旧冲突污染。
- **Shell 直跑运行时开关**：Admin 新增 `shell_direct_runtime_enabled`，开启后沙盒内普通 Shell 可直接执行 python/node 解释器命令（默认关闭）；危险命令确认门与 run_script 授权边界不变。

### 修复

- **邮件附件校验**：附件大小校验改为使用实际文件内容大小，避免元数据与实际大小不一致时错误放行或拒绝。
- **反思与会话基线**：修复会话基线竞态和反思批处理边界，避免连续消息期间重复压缩或遗漏待处理内容。
- **运行状态回收**：worker 退出后回收遗留的会话执行状态，避免旧 run 持续显示为生成中并阻塞后续消息。
- **撤销/重做并发**：撤销与重做应用操作改用行级锁认领，串行化状态转换，并发场景同一操作不再重复执行。
- **RAG 权限复核**：统一查询二次权限复核的可见范围过滤改为整条候选一起判断，拒绝候选后不再错位取行。
- **文件工具工作区权限**：文件夹删除/重命名等操作的空间判断漏掉 workspace 导致误判无权限；`move_items` / `copy_file` 显式支持以当前绑定工作区为目标，全家工具补齐 workspace 空间校验。
- **create_file 落点与 SVG**：显式 `space=workspace` 与绑定语义对齐（此前 schema 枚举拒收业务面已支持的工作区）；咕咕创建的 svg 正确标记 `image/svg+xml` 并回填存量，缩略图与预览恢复正常。
- **工具名容错全局化**：模型把 XML 片段拼进工具名时，截断前缀匹配兜底从单点提升到主循环全局生效，事件记录、熔断计数与历史回放一并救活。
- **图片预览平移**：放大后的平移钳制改为随缩放的溢出量并放宽余量，修复放大后图片右侧内容拖不到的问题。
- **界面细节**：主色按钮 hover 恢复可感知的明暗变化并补齐玻璃系顶部 1px 高光（原 hover 透明度恰好抵消渐变变化，肉眼不可见）；统一玻璃主题卡片/按钮悬浮动画与过渡；文件重命名输入框泛光不再被裁切；亮色主题与文件夹图标视觉优化。

## [1.1.1] - 2026-09-08

### 改进

- **部署入口端口统一 9595**：一体化镜像内 Nginx 监听端口从 8000 改为 9595（EXPOSE、健康检查跟随），镜像默认映射、Compose 宿主侧默认、`PUBLIC_APP_URL` 默认值三处一致——部署后只有 9595 一个入口，fnOS 等面板的默认映射不再与文档分叉，且避开 8000 这类易冲突端口；已部署用户显式设置过 `GUGU_HTTP_PORT`/`GUGU_PUBLIC_APP_URL` 的不受影响。
- **一键部署镜像**：一体化镜像与后端分离镜像均声明数据库/Redis 等业务环境变量默认值，fnOS 等面板部署时可直接看到并填写，不再只露出 Python 自带变量；数据库等待超时改为明确报错并给出排查提示，不再静默继续后抛一长串连接栈。

## [1.1.0] - 2026-09-08

### 新功能

- **BYOK 用户 Embedding 凭据（PRD-SEC-2）**：用户可以在 BYOK 里配置自己的 Embedding 凭据，知识库向量能力与官方预设同构接入；凭据解析、run 级绑定与 Admin 侧逐用户重建向量全链路打通，Embedding 卡片支持测试连接与用户侧重建向量，provider 列表收窄到有 embedding 端点的厂商。
- **核实轮上限弹窗**：核实轮数触顶时弹出与目标模式同款的询问弹窗，用户点解除后原 run 直接续跑，不再静默卡住。
- **顶层 Workspace 文件库空间**：文件库新增与个人文件、项目文件平级的 Workspace 目录，可创建、重命名、删除并从网页直接进入浏览；目录同步生成 Agent 可见的工作区声明，Shell 会话与定时任务可绑定 Workspace。物理目录采用不可变的 `workspace-<id>` 命名，重命名不影响已存文件；并修复与系统目录重名可导致误删、覆盖校验漏比较 Workspace 等数据安全问题。
- **Shell 沙盒工具链**：Shell 沙盒镜像内置 git、Node.js、Python3、ffmpeg 与中文字体，支持在工作区内直接 clone 与版本管理；镜像配方（`backend/Dockerfile.sandbox`）入库，配套构建、trivy 预扫与固定 digest 的更新流程。沙盒支持 workspace 路径与宿主机绝对路径的受限放行，并收紧了脚本执行、备份与权限边界。
- **Skill 全局搜索**：新增 Skill 全局搜索与按需管理工具，Agent 可以按需检索并调用技能。
- **长期记忆整理**：新增长期记忆整理调度，自动整理与压缩历史记忆；修复记忆提取、维护预算与并发初始化问题。
- **RAG 主动召回增强**：完善 Knowledge 向量缓存与主动召回，新增基于真实数据的 RAG 诊断脚本；新增搜索事实时效核验规则。
- **定时任务增强**：定时任务支持执行时间窗口与 Workspace 绑定，修复网页通知投递、咕咕编辑任务后的实时刷新等问题。
- **跨 Provider 推理状态**：推理状态跨 Provider 持久化，切换模型不再丢失运行状态。
- **IM 引用文件回读**：历史附件引用扩展到非图片文件，引用条以文件 chip 渲染，咕咕可回读被引用的文件内容。

### 改进

- **待办工具收敛**：add_todo / remove_todo / update_todo 收敛为 `update_stage` 统一入口——只传 stage 即切换当前阶段，传 add/todos 即批量增、删、改、移、勾待办（一次可整阶段勾完）。
- **用户消息 Markdown**：用户发出的消息气泡支持 Markdown 渲染（粗体、行内代码、列表、代码块等），输入框保持字面文本不自动转换；粘贴富文本嵌套内容不再丢失。
- **输入草稿**：聊天输入框草稿按会话保留并本地持久化，切换会话、刷新或重开浏览器后都能接续。
- **工具参数自纠**：模型按旧参数形状多传的字段不再被静默忽略，成功回执会带上被忽略字段清单并提示查询最新 schema，一轮自纠。
- **长内容排版规范**：人格提示词补充条件式排版规范，长回复自动分节并用分割线隔开，短对话不上格式。
- **BYOK 草稿直测**：编辑配置时可直接用草稿内容「测试」与获取模型列表，不必先保存；切换 Provider 或 Endpoint 后会提示重新填写 Key。
- **Admin 模型下拉**：模型选择弹层对齐 BYOK 体验——支持预填过滤、弹出动效、点外立即关闭。
- **Agent 生命周期**：重构 Agent 生命周期与工具确认边界，统一能力目录、交互通知链路与 Shell 权限策略；授权状态与命令交互补齐多语言。
- **Agent 执行稳定性**：主循环新增连续相同工具调用熔断（按 repeat_safe 白名单累积），防止核实阶段同参重读死循环；Session Snapshot 命中改为滑动 TTL，长时间连续对话不再每 30 分钟强制重建上下文。
- **工具调用容错**：自动归一化模型侧「数组拍平」参数形态，脚本工具补齐超时与输出上限的单位说明，减少参数校验往返失败。
- **文件同步与存储对账**：完善文件同步边界、快照与存储对账流程，统一对账操作按钮组件；修复同步竞态与权限边界。
- **IM 流式交互**：IM 会话运行镜像接入 Web genstream，改善流式回复体验。
- **用量统计**：Admin 用量统计口径统一并排除 BYOK 流量，避免混算。
- **LoopScope**：统一指标格式、增强系统提示词展示，修复换行内容与追踪输出。
- **部署**：更新 Docker 构建与发布流水线，Compose 补充数据目录自动创建与迁移说明；修复数据库会话清理 idle in transaction 连接。

### 修复

- **分割线可见度**：Markdown 分割线与标题下划线在亮/暗色下重新定档，从正文色派生，清晰可辨且不喧宾夺主。
- **BYOK Embedding**：修复凭据解析漏 await 导致无凭据用户每轮误报解密/绑定失败的问题。
- **项目卡 hover 高光**：恢复亮色渐变与淡入淡出过渡，暗色模式同样有克制的微光。
- **弹层滚动**：修复弹出菜单内容超长时撑出屏幕且无法滚动的问题。
- **BYOK 界面**：模型名下降字母（g/y/p）不再被卡片裁掉；编辑 Embedding 配置不再把已存向量维度悄悄清零。
- **Admin 预设卡**：补 glm 厂商圆点颜色。
- **登录输入框**：修复认证页输入框聚焦泛光瞬间出现、没有淡入过渡的问题。
- **图片预览**：修复图片预览首帧缩放动画跳变的问题。
- **视觉文件判定**：`vision_ready` 按本轮实际运行模型判定，不再误判。
- **会话与历史**：修复历史对话会话 ID 映射、并行工具确认的历史边界、Anthropic 历史归一化边界与回复出口误触发身份兜底。
- **文件粘贴**：修复工作区内粘贴文件掉回个人根目录的问题。
- **界面细节**：清空回收站按钮 hover 保持危险色、暗色模式 IM 分组悬停反馈、新建文件夹输入交互、聊天侧栏高度回归等修复。

### 安全

- **BYOK 凭据防跨服务商泄漏**：测试连接、获取模型列表与能力检测不再把已存 Key 带往其他 Provider 或 Endpoint——切换 Provider 或 Base URL（含清空后落到官方默认端点）都必须重新填写 Key；保存已有凭据同样强制目的地绑定，目的地变更而未重输 Key 一律拒绝且不留任何改动；运行时解析（Embedding / 语音识别 / 主模型）也不再从平台配置继承 Base URL 拼用户 Key，目的地不明的凭据宁可回落平台配置；无鉴权的自托管 Embedding（本地 Ollama / llama.cpp 等）允许空 Key 保存与测试。

## [1.0.6] - 2026-09-05

### 改进

- **一键部署**：默认 Compose 使用包含前端、Nginx、Uvicorn、worker 和 IM gateway 的一体化应用镜像，PostgreSQL、Redis 与搜索服务仍由独立服务运行。
- **部署配置**：清理不再使用的 Preview Compose 入口，保留默认一键部署、Dev 和 Prod 三条路径；默认 Compose 支持沙盒 egress 网络自定义和持久化运行数据。
- **运行时依赖**：刷新自有镜像基础依赖，统一使用较新的运行时依赖，并将 LoopScope 的 `better-sqlite3` 更新到兼容 Node 22+ 的 13.0.3；补齐 RAG worker 运行依赖并保护稳定版 `latest` 镜像。
- **文件预览**：咕咕可以将文件直接推送到当前网页预览，`gugu://` 文件链接直接打开预览；图片、PDF 和文本预览复用会话级缓存，减少重复下载。
- **用量统计**：统一 Web、IM、定时任务和反思流程的 LLM 用量记账口径，缓存命中与 BYOK 用量沿用同一套统计边界。
- **交互一致性**：统一弹层拖选关闭保护、画布项目分组箭头和项目模板多语言文案，改善暗色模式下 IM 分组悬停反馈。

### 修复

- **静态资源访问**：修复默认 Compose 一体化应用镜像中 logo、字体等构建产物权限过严导致 Nginx 返回 403 的问题。
- **文本编辑预览**：修复文本或 Markdown 保存后预览缓存仍显示旧内容的问题，关闭后重新打开也会保持最新版本，避免旧内容覆盖已保存修改。
- **确认门协议**：统一工具、网页和 IM 的确认结果格式，修复确认状态在不同交互链路中重复确认或无法继续执行的问题。
- **Shell 自动模式**：开启管理员和用户两级自动模式后，危险命令及临时 egress 不再重复弹出确认；沙盒、代理、配额、超时和审计边界仍然生效。
- **提醒与 Agent 边界**：修复定时提醒查询越过用户服务边界及重复提醒问题，补齐 Agent、IM 流式交互和反思流程的运行边界。
- **RAG 与镜像构建**：修复 RAG 运行时依赖、索引 timing 覆盖和默认镜像扫描误报，确保发布镜像可正常运行。

## [1.0.5] - 2026-09-04

### 修复

- **工具确认门**：重构为服务端授权——用户确认一次后，同能力范围内的后续操作在有效期内直接放行，不再出现「每条命令都重新确认」的循环；确认凭证不再经由模型中转，且阻断模型伪造确认、修复终端确认后的执行死路，并将授权绑定到具体资源，安全性更高。
- **活动表单提醒下拉**：点击编辑弹窗卡片内的其他区域时，提前量下拉列表能正常关闭了。
- **BYOK 主密钥提示**：保存主密钥后提示立即消失，不再需要手动刷新页面。

### 改进

- **BYOK 部署**：主密钥文件写入持久卷，重启容器后不再丢失。
- **文件多选**：勾选图形增加淡入淡出与回弹动画，勾选/取消方向不同时过渡更自然。

## [1.0.4] - 2026-09-03

### 修复

- **日历提醒表单**：提前量选择改用统一的列表弹窗与开合箭头，文字居中显示；备注输入框随内容自动增高（有上限）；点击弹窗内的选项不再连带关闭整个浮层。
- **对象卡跳转**：在定时任务/便签/画布页点击聊天里的对象卡片，已在当前页时也能正确打开对应内容；关闭弹窗后刷新页面不再重复弹出。
- **IM 与问候语**：修复飞书语音入口调用错误导致无法处理语音的问题，并在问候语配置或生成失败时正确返回前端兜底内容。
- **暗色模式 hover**：日历项目条/日程块在暗色模式下悬停有反馈了。
- **按钮 hover 动画**：主色按钮悬停颜色过渡恢复平滑淡入淡出，不再瞬间跳变。

### 改进

- **工具调用兼容**：模型把单值参数包成 `{"item": …}` 时（如发送渠道只选一个）也能正确解析，不再调用失败。
- **箭头方向统一**：全站收起/展开箭头统一为「收起朝右、展开朝下」的默认方向，由公共组件保证，不会再出现个别位置方向相反。
- **控制台横幅**：DevTools 控制台的版本横幅改为单次打印、跟随主题配色变化，并与实际运行的 Runtime 版本保持一致。
- **接口文档**：`/docs` 的 Swagger UI 资源版本固定，不再因上游更新出现图标错乱；反代到子路径时 Authorize 流程也能正常工作。
- **定时任务与模型路由**：定时任务及后台 LLM 调用支持用户 BYOK 配置，任务完成汇报会根据任务复杂度说明实际完成事项。

## [1.0.3] - 2026-09-03

### 修复

- **BYOK 用量统计**：修复用户自带 API Key（BYOK）聊天后「今日/本月 token」恒为 0 的问题——BYOK 标记在落库环节丢失，导致用量被误记成平台用量；同时 BYOK 流量不再错误消耗平台 6h/周配额。
- **BYOK 缓存命中率**：修复命中率可能超过 100% 的问题——分母漏加了缓存命中的输入 token，现在按「命中 /（新增输入 + 命中）」正确计算。
- **BYOK 用量口径**：用户面板「今日/本月 Token」改为展示总消耗量（新增输入 + 缓存命中 + 输出），不再只显示计费部分；缓存命中率标签明确为本月统计。
- **BYOK 用量趋势图**：个人面板 Token 区块改为近 30 天趋势曲线，悬停显示当日总共/输入（含命中缓存）/输出，右上角汇总近 30 天总量（K/M 缩略）、日均、今日与缓存命中率。
- **长期记忆压缩**：压缩生成不再限制输出 token 预算，长对话压缩结果更完整，不再因预算截断导致记忆条目缺失。
- **Shell 确认交互**：Shell 工具补上 `destructive` 标记，危险命令确认改为网页/聊天内的确认按钮（点击后服务端自动注入凭证），不再依赖模型原样复述长确认 token——此前 token 复制坏一个字符就会陷入「重签 token」死循环。
- **终端沙盒（Docker 部署）**：修复生产 Docker 部署下终端无法启动的问题——沙盒容器由 backend 通过 docker.sock 作为兄弟容器启动，用户数据改用宿主机 `/data` 目录承接（compose 可用 `GUGU_DATA_HOST_DIR` 调整），保证宿主机与容器内路径一致；沙盒根目录创建时统一放开写权限，兼容 rootless Docker。新增 `sandbox-bootstrap` 一次性引导服务，自动在沙盒实际运行的 daemon（rootless）上准备 egress 网络与代理，自部署开箱即用。
- **提示词缓存**：修复多轮对话缓存前缀被历史回放形状变化打断的问题（上一轮注入的检索知识/上下文在下一轮被合并进用户消息），缓存命中从几乎全失恢复到正常，响应更快、token 消耗更低；Anthropic 缓存写入 token 现已计入总用量与趋势图，建缓存当天不再少算。
- **模型工具调用**：修复部分模型（如 MiniMax）把数组参数包成 `{"item":[…]}` 导致笔记更新等工具连续调用失败的问题，入参归一化自动解包。
- **项目弹窗实时刷新**：项目编辑弹窗打开时，咕咕在聊天/IM 里修改的阶段、待办、名称等会实时同步进弹窗（自己正在编辑的字段不会被覆盖）；修复点击右侧文件区空白退不出阶段/待办重命名的问题。
- **文件库**：修复咕咕操作回收站后网页不实时刷新的问题；修复文件重命名时点击空白处不退出的问题。
- **文本/代码编辑器**：txt 文件并入 CodeMirror 路径，获得行号、撤销栈与自动保存；修复暗色模式下选中文字不可见、光标隐形、行号槽白底的问题；语法配色、折叠箭头与占位符、光标/选区样式全部改为随主题令牌适配；Markdown 编辑器与代码编辑器共用同一套样式。
- **多选交互**：修复退出多选时勾选框结尾闪烁的问题；退出多选的勾选框与选中遮罩过渡收紧为 0.15s，与进入多选保持一致。
- **界面细节**：修复上传文件弹窗暗色模式失去渐变背景的问题；项目弹窗阶段区收展按钮改为实体按钮；画布卡片悬浮操作按钮与文件库统一为同一套样式。

## [1.0.2] - 2026-09-03

### 修复

- **弹窗动画**：弹窗打开不再先闪出现实心底色块，改为整个弹窗（底色与内容）一体淡入；关闭淡出动画保持不变。
- **模型请求**：彻底下线 temperature 参数，修复 Anthropic SDK 升级后每次对话请求报错、用户收到「咕咕开小差」的问题；后台 LLM 预设不再提供 temperature 配置项。
- **文档预览**：生产镜像默认安装 LibreOffice，修复 Docker 部署下 Office 文档预览失败的问题。
- **终端沙盒**：修复 Docker 部署下终端请求被 sandboxd 拒绝（「请求进程无效」）的问题。
- **全局搜索**：修复搜索面板滚动条超出容器、遮挡毛玻璃圆角边框的问题。
- **Admin 界面**：修复 LLM 预设编辑器界面文案缺失（直接显示翻译键名）的问题，Token 上限与上下文预算输入框改为并排布局。

## [1.0.1] - 2026-09-02

### 改进

- **镜像发布**：正式版本同时发布到 GHCR 和 Docker Hub，并补充双仓库部署说明。
- **生产部署**：补充 Rootless Docker 沙盒运行配置、前后端反代与独立 404 页面；Docker 部署的 Web、Worker 和网关日志可在服务器侧持久化查看。
- **Admin 维护工具**：记忆维护支持分批执行和按作用域预览，降低大批量刷新对服务和用户数据的影响。
- **配置模板**：拆分 Compose 编排配置与后端应用配置模板，管理员、模型和存储配置的位置更加明确。

### 修复

- **画布交互**：修复连接点被便签边框缩放热区遮挡，无法开始关系拖拽的问题。
- **邮件编辑**：修复邮件发布页输入框的焦点和调整尺寸样式不一致问题。
- **模型兼容**：修复 Anthropic 兼容接口与 MiniMax 参数传递不匹配导致的请求失败。
- **IM 记忆预览**：修复记忆预览对任务类型作用域识别不完整的问题。
- **生产镜像安全**：升级生产镜像中的 Python 依赖和 Debian 安全包，修复发布扫描发现的已知漏洞。

## [1.0.0] - 2026-09-02

### 新增

- **追加式事件记忆**：长期记忆支持一次记录多个独立事件，按章节追加并保留时间、经过、感受、结果和未解决事项；RAG 可按事件章节检索，避免持续重写整份记忆。
- **邮件订阅与受控 HTML**：新增用户邮件订阅状态和后台管理能力；邮件工具支持受严格白名单约束的 HTML 内容，并保留纯文本降级。
- **新用户配置引导**：新增可重新触发的配置引导弹窗，支持语言选择实时生效、功能演示、主题选择、模型配置和 IM 连接设置；演示素材与引导窗口比例、淡出布局统一。
- **QQ 私聊流式回复**：恢复 QQ 私聊流式回复开关、按 round 完成发送和个人设置入口；飞书 CardKit 流式回复链路同步恢复。
- **测试治理工具链**：新增测试分层、边界扫描、元数据校验、域名审计、快速测试和维护报告脚本，补充测试清单与 skip 策略文档。
- **知识与画布能力**：补充画布关系作用域迁移、便签日期解析、知识/便签工具输入规范和日期字段共用解析能力。

- **TS RAG 稳定构建物**：新增 TypeScript RAG worker、协议契约、词法检索测试与 `backend/bin/gugu-rag-ts-worker.mjs` 部署产物；运行环境直接消费稳定构建物，不再要求业务侧现场构建。
- **Rootless Docker Shell 沙盒**：新增用户级沙盒执行链、Rootless Docker/sandboxd 接入、配额账本、持久空间管理、网络策略与 Admin 沙盒配置入口。
- **能力与上下文诊断**：补充工具/Skill 能力目录、上下文组装拆分、缓存前缀诊断、压缩基线生命周期和 LoopScope 输入变化定位能力。
- **上下文缓存与会话快照**：为 Web/IM Agent 引入稳定的会话上下文、增量历史、压缩与 TTL 刷新策略，拆分静态前缀和动态消息区域，显著提升多轮对话的 Prompt Cache 命中率；补充跨模型缓存能力识别、回归脚本与实测报告。
- **LoopScope 可观测性**：升级并启用 LoopScope 0.2，展示真实的 Agent run、LLM 轮次、工具调用、上下文来源和 token/cache 用量，方便定位长任务与缓存问题。
- **画布 Agent 工具**：增加画布、节点、关系的查询与操作能力，支持通过对话创建和删除画布，并补齐工具 schema、权限边界和回归测试。
- **相似图搜索与视觉核对**：接入百度相似图搜索结果，支持把候选图片交给视觉读取工具进行对比，并在 Admin 中提供独立的相似图搜索配置区域。

### 改进

- **聊天窗口布局**：统一聊天大窗、小窗、顶部栏和底部输入区的尺寸与间距，减少不同窗口模式下的高度跳变。
- **前端交互与国际化**：统一刷新、反馈、确认和上传控件的公共样式；补齐管理页及开发工具页面的多语言文案，改善日文按钮布局和缺失翻译提示。
- **画布与文件交互**：统一 Interaction Runtime 的拖拽、同步和跨标签页刷新行为，优化便签编辑、文件卡片和画布关系操作的反馈。
- **聊天资源卡片**：项目、活动、画布、笔记、定时任务和用户 Skill 支持统一卡片展示；Skill 使用独立链接协议并可从聊天直接定位到技能编辑入口。
- **Agent 会话上下文**：拆分稳定 system prompt 与动态 session snapshot，用户 persona 保持原有替换逻辑，并支持 system 配置在下一轮立即生效。
- **隐私与注册体验**：更新隐私政策内容，移除注册页中的测试数据提示，避免将开发环境信息展示给用户。
- **IM 连接与消息可靠性**：补充 QQ 绑定状态轮询、解绑确认、流式回复配置和消息格式设置；改善 IM 会话上下文、进度消息和多平台回复状态。
- **工具 Schema 与错误恢复**：统一工具参数校验、Schema 错误结构、增量更新约束和错误脱敏；模型工具不再填写数据库版本字段，减少因参数形状错误导致的重复失败。
- **模型与上下文配置**：统一输入上下文预算 `128000`、输出预算 `8000` 的默认值，完善模型能力注入、简介/全量模式、提供商配置和模型上下文显示。
- **文件、项目与 Mind 交互**：统一删除确认、文件批量操作、项目文件动作、画布节点/关系操作和跨标签页刷新；修复若干拖拽、抽屉、焦点和实时事件竞态。
- **交互同步与 Runtime**：收敛项目、文件、画布等页面的乐观更新与服务端最终收敛逻辑，由 InteractionSync 统一协调本地 mutation、服务端响应和跨标签页事件；补充 client-id 回声抑制，减少发起页重复刷新。
- **国际化与文案**：补齐文件库、项目、日历、Skills、个人设置、模型配置和工具交互的 i18n；统一中文 Provider 文案为“提供商”，压缩个人设置与模型配置英文标题，避免不必要换行。
- **主题与输入控件**：收口输入框、弹窗滚动条、关闭按钮、日期选择器和悬停/聚焦过渡样式，减少重复边框、底色覆盖和焦点外发光不一致。
- **部署与运维文档**：补充 Admin/Docker 更新说明、轻量单机部署 PRD、部署操作文档和开发日志索引。
- **运行时依赖与构建**：整理 npm Runtime、RAG 固定构建物、前端 Vite 配置和部署清单，删除无效诊断脚本及重复测试用例。

- **RAG 索引与检索链路**：统一 TS worker、快照复用、索引缓存、分词契约和检索诊断，支持按文档变化进行增量更新并保留 Python/旧实现迁移边界。
- **Shell 权限与资源治理**：统一用户持久空间、下载/构建/Shell 配额账本和审计字段；危险操作支持确认与 TTL 授权，沙盒关闭时不回退到宿主机执行。
- **工具与 Skill 注册**：统一能力目录、简介、Schema 声明、按需注入和错误反馈规范，减少每轮全量注入并保持工具历史可恢复。
- **工具 Schema 与配置**：完善工具 Schema 规范文档和运行时配置热更新，统一工具能力目录、注入策略和配置变更边界。
- **LoopScope 诊断体验**：支持 Run 多选导出、round 索引、输入最早变化点标记、相邻 round 及跨 Run Input 对比和一键定位。
- **上下文压缩与会话稳定性**：Web、IM 和定时任务统一按 provider usage/overflow 管理 ContextBudget；长会话压缩只处理旧历史并保留当前工具轮，baseline 更新后继续增量运行，减少重复压缩和并发生成造成的上下文抖动

- **上下文预算收口**：统一 provider usage 驱动的 ContextBudget 压缩、baseline 提交与 session gate，避免同一会话并行生成和重复压缩。
- **上下文旧逻辑清理**：删除未再使用的历史窗口兼容 API 和 token_budget 字符裁剪路径，Web/IM/定时任务统一走 baseline 后增量历史读取。
- **Agent 运行链路**：统一 Web、IM 与 LoopScope 的 runner 入口，保留消息时间和附件上下文，补齐群聊上下文、消息脱敏、数据库迁移与多 worker 配置刷新支持。
- **图片分析工具链**：扩展网络图片来源解析，支持相似图结果的 `image_url`/`img_src`/`url` 字段，并将每轮网络图片读取预算调整为最多 3 次。
- **画布与项目交互**：持续收口 Interaction Runtime 的拖拽、landing、FLIP、连接线、摄像机和抽屉生命周期；优化画布平移与跨 Surface 落地性能，减少释放和落地过程中的布局工作。
- **项目、文件与日历体验**：完成文件库、项目编辑区、抽屉和日历状态的 Runtime 接入与布局收口，统一列表、分组、滚动条、箭头和拖拽代理行为。
- **主题与界面一致性**：统一 Light/Dark、Mono/V2、Glass 的 token ownership，整理聊天、设置、文件工具栏、画布浮层、项目卡和媒体控件的重复样式与 hover/边框竞态。
- **主题与品牌资源**：整理 Aero/Mono 与配色主题的职责边界，统一认证页、导航栏和悬浮入口的 Logo 资源与显示方式，改善非 Aero 亮色背景层次。
- **文件与终端交互**：统一项目文件面板和 Debug 日志操作图标，优化终端卡片、弹层和交互式 PTY 的操作反馈。
- **Agent 工具与权限配置**：完善能力开放配置、越权检测和快速封禁流程，补充工具 Schema 错误边界与运行时配置热更新。
- **IM 与消息上下文**：修复按 round 即时发送、群聊独立 @ 消息和跨日时间注入边界，减少消息分段与会话上下文错位。
- **性能与用量统计**：修正 Provider 缓存命中率和输入/上下文 token 的统计边界，补充连续会话下的 Schema 注入测试与报告。

### 修复

- **画布同步与拖拽**：修复画布来源切换、乐观认领、连接布局和拖拽取消过程中的状态竞态；修复 Safari 拖拽和框选时误选文字的问题。
- **邮件与认证页面**：修复邮件模板预览、发件订阅管理和密码找回页面的多语言缺失、通用按钮高度不一致及输入文字裁切问题。
- **主题样式**：恢复主题按钮渐变，修复统一控件收口后部分顶栏、上传入口和反馈控件的颜色与交互状态异常。
- **流式连接清理**：修复 Web 语音、对话恢复流和终端事件流复用长生命周期数据库会话的问题，客户端断开时确保连接安全归还连接池。
- **流式/非流式一致性**：统一 Agent preparation 的 IM snapshot 记忆、群聊主动消息前导和音频转写判断，修复 QQ 私聊 restricted 成员的流式上下文与非流式不一致。
- **流式会话生命周期**：修复流式 runner 复用已退出作用域的数据库会话、飞书收到 final 提前结束迭代，以及 QQ 传输失败后半截回复被误记成功的问题；补充自然结束和 baseline gate 回归测试。
- **部署安全**：移除普通 Compose 和应用配置中的公开管理员默认密码，要求显式设置 `GUGU_ADMIN_PASSWORD`，并同步更新部署文档。
- **画布关系迁移**：将无法安全恢复全局唯一约束的 downgrade 明确标记为不可逆，避免回滚时因跨画布重复关系失败。
- **流式链路误删**：修复 QQ/飞书流式传输被移除的问题，保留本轮完成后发送、工具 round 继续执行和普通回复降级行为。
- **Mind/画布数据一致性**：修复画布关系跨画布污染、节点删除后列表不刷新、拖拽二次悬停和抽屉删除动画抖动。
- **工具调用异常**：修复工具参数缺少 `type`、空 `arguments`、便签更新版本冲突和 Schema 深度投影导致的无效输入问题，并补充结构化错误提示。
- **前端运行时告警**：修复多个 Vue render warning、i18n 缺失 key、组件状态竞态和部分错误提示未脱敏问题。
- **测试与 CI 稳定性**：清理失效的旧测试和诊断脚本，补充 provider、工具 Schema、错误脱敏、偏好缓存、QQ 绑定和 Mind API 回归覆盖。

- **Agent 可靠性**：修复创建画布后空回复、核实阶段文本丢失、工具历史 `content_json` 丢失、会话切换/新会话生成状态竞态，以及 IM runner/LoopScope 包装器参数和无活动 run 下的异常。
- **画布同步**：修复删除画布后抽屉不刷新、跨标签页画布列表不同步、摄像机状态重置、landing 期间平移抖动和 Runtime 连接生命周期残留。
- **缓存与数据兼容**：补充 session snapshot 数据表和移除旧平台绑定的迁移，修复模型缓存能力配置、消息时间格式化和流式输出脱敏边界。
- **工具调用可靠性**：拦截模型只输出“正在查询”等进度占位话术却没有实际工具调用的情况，自动要求模型完成工具调用，避免将进度提示误当成成功回复。
- **交互式终端提示符**：修复终端反复停止/开启后旧 WebSocket 未及时解绑、提示符重复绘制的问题；开启操作改用播放图标，终端重启时正确重置显示状态。
- **人格偏好切换反馈**：修复切换人格偏好时状态提示短暂消失，并让成功提示在短暂展示后自动清除；上传和编辑按钮补充操作色 hover 背景。
- **聊天与主题材质**：修复聊天小窗工作区提示、暗色咕咕悬浮球、聊天与弹窗高光边界，以及非 Aero 亮色背景层次问题。
- **项目与笔记交互**：优化笔记时间轴拖动惯性、更多面板活动编辑切换和项目文件面板操作反馈，保持现有 Runtime 生命周期。

### 测试

- 前端聊天 Markdown 卡片测试 8 passed，前端生产构建通过。
- 后端全量测试 `1777 passed`；Ownership 守卫、Confirm gate 守卫和 Python 编译检查通过。
- 前端 `npm run typecheck` 通过；Shell 相关回归测试 `40 passed`。
- 补充 ContextBudget、压缩重试、baseline 生命周期、session pending gate 与 provider usage 阈值回归测试；上下文专项测试 64 passed，devserver 专项测试 67 passed。
- 补充上下文快照、压缩后前缀一致性、Provider cache capability、LoopScope usage、IM identity、流式脱敏和 Agent loop 的回归测试，并保留缓存调优实测报告：[`2026-08-21-OPT-CACHE-TUNING.md`](docs/reports/2026-08-21-OPT-CACHE-TUNING.md)。
- 补充相似图 `image_url` 解析、网络图片读取次数限制、工具意图守卫和纯进度回复重试回归测试。

## [0.22.0] - 2026-08-17

### 新增

- **LoopScope 0.1 / 0.2 初版落地**：新增独立 `loopscope/` 前后端目录、Docker 配置、Trace/Session 监控、Playground、Settings 与设计令牌展示页；咕咕侧补齐 LoopScope trace 上报、上下文/用量 provenance 与配套 PRD，为 AgentLoop 可观测和模拟调试建立独立工具边界。
- **思维画布 Agent 工具体系**：新增画布相关 skill、工具与 service 层，支持画布/节点/关系的查询和操作，并补齐 Runtime 连接身份、关系端点和业务对象引用的生命周期约定。
- **设计令牌与主题体系**：建立 foundation → family theme → semantic → component 的令牌分层，补齐 Glass Light/Dark、Mono/V2 Light/Dark 主题值与 `/design` 验证页面。

### 改进

- **主题 CSS ownership 收口**：DatePicker / DateSpanPicker、文件工具栏、图片浏览器、Mind 浮层、聊天/播放器等组件逐步移除重复的组件内 theme paint，统一由 semantic/component token 与 adoption 层解析；同时清理多处 scoped/global、高特异度 hover/open/in-range 竞态。
- **Mono/V2 视觉适配**：项目、文件、文件夹、画布便签/时间流卡片补齐明确描边；侧栏、Mind 顶部胶囊、画布抽屉、底部工具栏、对象选择器和音乐播放器统一到 Mono 浮动 chrome 毛玻璃契约。
- **文件工具栏视觉统一**：按钮高度、图标尺寸、字号、前景色、hover/active 语义统一，删除粘贴、多选、回收站等子组件的重复视觉 CSS。
- **思维画布 / Interaction Runtime 继续收口**：补充 Runtime Vue/Canvas glue、关系几何与连接生命周期回归，修复画布浮层、landing、连接清理和层级相关问题。
- **后端 service / ORM 边界规范化**：projects、files、folders、trash、mind、calendar、clients、search、scheduled tasks 等调用逐步下沉 service 层，增加 ORM boundary 检查脚本、调用方清单与阶段基线文档。

### 修复

- **LoopScope 用量监控显示真实消耗**：修复 LLM 轮次实际 token 用量（Input / Output / Cache read / Fresh input / Total）一直显示为 0 的问题，改用实测 usage 展示；中途取消的轮次会立即标记为 cancelled，不再悬挂为 running。
- **暗色主题组件适配**：修复图片浏览器底部工具栏、笔记日期按钮与弹层、浮动笔记编辑工具栏、音乐播放器播放按钮等在暗色模式下仍使用亮色 paint 的问题，并保持既有亮色视觉基线不变。
- **Mono 画布浮层毛玻璃竞态**：修复 `.canvas-drawer` / `.canvas-toolbar` 只重映射 `.glass-card` 变量、最终 surface 又被通用规则覆盖的问题；Mono chrome 现在直接拥有最终 background/border/shadow/blur，hover 不再回退为内容卡材质。
- **日期控件状态叠加**：DateSpan 区间内部不再重复叠加普通 hover 背景；日期弹层统一使用共享毛玻璃 surface；日历年月选择器修正 border-box 几何后与 period 按钮真正居中。
- **Runtime 文件代理层级**：文件/文件夹 grabbing 与 landing 代理统一使用窗口系统顶层 z-index，避免在项目弹窗等窗口下方被遮挡。

### 测试

- **主题 CSS 契约回归**：新增静态回归测试，覆盖 DateSpan in-range hover、ImageViewer 暗色 token ownership、文件工具栏单一尺寸/前景契约、Mono 画布 chrome 毛玻璃以及 Mono/暗色音乐播放器播放按钮，防止亮色硬编码和重复 paint 回流。
- **Mono 画布 computed-style 回归**：Playwright 在 Mono Light / Dark 两种模式下读取画布工具栏、抽屉与顶部胶囊的最终样式，验证 background/border/backdrop-filter 存在且 hover 前后不被通用 `.glass-card` 规则重置。
- 补充 Mind API / Mind Canvas tools、LoopScope usage、工具 schema、文件/文件夹 parity、关系几何与 Runtime 生命周期等回归覆盖。

## [0.21.0] - 2026-08-15

### 清理

- **旧版卡片拖拽实现下线**：删除页面级 `useCardDrag`、`usePhysicsDrag` 和旧 `interaction/drag` 视觉链路，画布、文件库和抽屉卡片统一由 Interaction Runtime 接管；布局 FLIP 保留在 `interaction/layout/flipCoordinator.ts`。
- **开发工具与旧回归用例同步清理**：移除旧拖拽物理演示页、失效路由、旧 CSS 选择器和不再覆盖当前契约的拖拽测试，避免新旧两套实现并存。

### 改进

- **画布 Runtime 交互稳定性**：同步画布卡片、抽屉和连接关系的 Runtime 生命周期修复，覆盖连接状态清理、连接点描边、landing 首帧、摄像机缩放释放和抽屉高度更新等场景。
- **设计令牌迁移边界明确**：补充主应用与 Admin 暗色主题的分层方案，明确共享基础尺度、独立语义颜色和 `/design` 页面验证范围。
- **画布卡片视觉层收口**：项目卡的渐变/毛玻璃视觉与 Runtime landing 生命周期分离，保持代理运动与业务卡片视觉结构的边界。
- **许可证清单工具链补齐**：增加前端/后端第三方依赖清单生成与策略检查命令，并提供前端读取的许可证数据文件。
- **画布附加交互方案完成**：统一卡片颜色、编辑、删除、连接点等附加交互的注册字段、生命周期限制和回归验证约定。
- **工具调用可靠性提升**：补充工具输入校验、联网搜索错误边界和真实模型冒烟验证，减少参数不完整或搜索引擎异常时的误调用。
- **QQ 消息格式兼容**：统一 QQ 消息格式策略与兼容解析，覆盖正则导入、消息格式判定和回归测试。
- **日历与笔记交互优化**：修复滚动后日期同步和旧动画覆盖日历跳转的问题，并降低笔记时间轴加载与预览开销。
- **定时任务页面模块化**：拆分任务卡片与表单职责，补充页面自动化验证，降低任务编辑页面的维护成本。
- **百炼文本模型适配**：补充百炼文本模型接入方案和配置边界。
- **回收站目录查询修复**：修复回收站文件夹查询不能正确返回目录内容的问题。

### 测试

- 补充画布拖拽、摄像机变化、regrab、抽屉布局和连接生命周期回归覆盖。

## [0.20.4] - 2026-08-15

### 新增

- **存储监控面板**：Admin 运维区域新增存储用量概览、分类趋势和本地磁盘空间指标，帮助及时发现附件与视频缓存的增长情况。
- **视频缓存复用**：重复读取文件库视频时复用已完成的转码结果，减少等待时间和重复的服务器转码开销。

### 改进

- **文件拖拽统一由 Interaction Runtime 编排**：文件库与项目文件区移除旧卡片拖拽适配器，单卡、多选和落地 Action 统一走 Runtime，业务侧继续负责选择、权限、文件 API 与失败回滚。
- **文件系统 Runtime Vue 接入收口**：文件库网格/列表、文件夹、面包屑和项目文件区统一使用 Vue Runtime API，保留现有拖拽视觉与业务行为，减少页面级拖拽胶水代码。
- **文件库列表与空状态体验修复**：修复空文件夹列表视图的多余占位，统一上传入口、工具栏尺寸和列表卡片抓取时的列宽/布局过渡。
- **画布与预览窗口稳定性修复**：修复切换画布时的相机跳变和背景闪黑，并改善图片预览窗口的交互与显示切换。
- **聊天音频播放错误处理**：浏览器阻止自动播放时不再产生未捕获的 Promise 异常，等待用户交互后仍可正常播放。
- **记忆压缩更及时**：daily 记忆累计达到 100 条时即可进入压缩沉淀流程，加快内容归档到长期记忆。
- **日历模块化收口**：月视图、周视图和活动编辑边界进一步拆分，日历编辑活动统一使用全局弹窗，补充日历视图切换的自动化验证。
- **聊天附件生命周期管理**：附件所有权改由数据库统一记录，会话删除、消息裁剪和草稿清理按引用安全回收物理文件，避免历史附件或共享附件被误删。
- **视频与附件清理任务**：新增草稿附件、安全网和视频缓存清理机制，Redis 数据丢失时也能依靠数据库或物理存储状态恢复处理。

## [0.20.3] - 2026-08-08

### 改进

- **群聊支持按发言人查历史**（`backend/agent/tools/group_context.py`、`backend/agent/memory/im_reflection.py`）：`group_context_search` 新增按发言人过滤，可以传群成员的名字、曾用名或群友称呼定位到具体人，找不到唯一对应人时会列出候选交模型/用户澄清；群成员名单随反思任务持续沉淀，改名或长期不发言也不会丢失曾用名和称呼记录。
- **文件库读取视频改为真正的视频理解**（`backend/agent/tools/file_readers.py`、`backend/app/core/chat_attach.py`）：`read_file` 读取文件库里的视频不再受旧的体积限制直接拒绝，改为复用聊天附件已有的视频理解能力——必要时自动压缩，让模型直接看视频内容本身（目前限 MiniMax M3 模型）。

### 修复

- **IM 取消偶发不生效**（`backend/agent/im/loop.py`、`backend/agent/runtime_state.py`）：修复几处竞态和参数遗漏，之前个别情况下发送「取消」会收到确认回复但任务其实还在继续跑。
- **外部链接下载安全加固**（`backend/app/core/url_security.py`、`backend/agent/tools/files.py`）：修复图片/文件下载功能里的几个 SSRF 相关漏洞（DNS 重绑定、内网地址段遗漏、IPv6 链接处理）。

## [0.20.2] - 2026-08-07

### 改进

- **群定时任务解锁群上下文 + 群记忆注入**（`backend/app/scheduled_tasks.py`）：群定时任务到点触发时，`_run_agent` 命中群目标后 `set_im(chat_type='group')` 并注入群长期记忆，让 execution 阶段能正常用 `group_context_search` 等群工具、看到群记忆，与「任务要发到 X 群」的语义一致；私聊/Web 任务零行为变化。
- **定时任务报告阶段改造**（`backend/app/scheduled_tasks.py`、`backend/agent/runner.py`）：定时任务执行阶段直接要求模型最后一轮输出结构化 report schema（`summary`/`context`/`status`），投递正文由纯代码渲染（`status` 决定「部分完成/执行失败」title 后缀），移除独立的报告 LLM 阶段与 `scheduled_report.py` 模块，减少一次额外模型调用、缩短任务耗时。
- **IM 取消链路补脱敏诊断日志**（`backend/agent/im/loop.py`、`backend/agent/core.py`）：取消链路此前只在异常路径（Redis 故障）留日志，正常路径完全无痕，遇到「发取消没中断 loop」无法定位断点；现在在三个关键决策点补 `diag_log_raw` 受限诊断日志——`router.decide` 判定为 cancel（记录 platform/puid 指纹/state/awaiting）、取消标志写入 Redis 成功、core 侧取消标志命中掐断 loop，puid 一律用 `fingerprint()` 脱敏，便于排查取消未生效是「busy=False 没短路」还是「标志没写入」还是「没掐断」。
- **IM 取消权限隔离 + 无权取消提示**（`backend/agent/runtime_state.py`、`backend/agent/im/loop.py`、`backend/agent/router.py`、`backend/agent/gateway/qq.py`）：新增「活跃 loop 集合」（`agentactive:{platform}:{bot_id}:{scope_id}`，群聊按 chat_id、私聊按 sender.id 隔离），loop 启动时记录发起者 puid、结束时移除。用户发「取消」时，若当前会话有活跃 loop 但当前用户不是发起者（咕咕在跑别人的任务），回「这个不是你的任务哦，咕咕还在忙～」提示无权取消，不写取消标志、不入队；发起者本人取消则正常中断。并发多 loop 时集合含多个 puid，各自只能取消自己的任务。
- **群成员开放图片搜索 + 发网络图片权限**（`backend/agent/im/permissions.py`、`backend/agent/im/actor.py`、`backend/app/services/im_identity.py`、`backend/app/models/__init__.py`、`backend/app/api/v1/user_bots.py`、`backend/agent/tools/files.py`、`frontend/src/components/common/ProfileModal/ProfileImPane.vue`）：群成员工具白名单默认从 `web_search` 扩展为 `web_search` + `image_search` + `send_file`（图片搜索走自建 SearXNG images 分类，免费无配额、只读安全）；前端「群成员可用工具」把「网页搜索」「图片搜索」「发网络图片」**合并为一个「联网搜索 + 搜图发图」选项**（勾选即同时开放三个工具，避免漏配导致搜到图发不出去），`group_context_search` 保持独立。`send_file` 对群成员开放但**只允许 url 分支**（发网络图片，如搜图结果），`file`/`file_id`/`attach_id` 分支仍禁止——后两者会读取 Bot 所属账号的私有文件库/暂存附件，存在越权风险。

### 修复

- **定时任务 status 前缀并入顶部 title**（`backend/app/scheduled_tasks.py`）：`status` 的「（部分完成）/（执行失败）」提示从正文开头移到顶部 title（`⏰ 任务名（部分完成）`），正文保持干净，避免与已有的任务 title 重复。
- **群定时任务误发慢工具进度声明**（`backend/agent/tools/base.py`）：群定时任务为取群 memory 也会 `set_im`（但 `message_id=None`），导致工具执行前的「我去找张图。」这类进度声明被误发到群里；现在仅对「用户主动发起的 IM 消息」（`message_id` 非空）发进度声明，定时任务无具体触发消息则跳过，过渡话术统一收进最终报告。
- **取消后仍发工具进度声明**（`backend/agent/tools/base.py`）：`image_search` 等工具的 `start_message`（「我搜搜看有没有合适的图。」）在工具执行前发送，此前不检查取消标志，用户取消后仍会看到这句过渡话术，误以为取消没生效；现在发送前检查 `agentcancel` 标志，已取消则不再发。
- **「取消」带前缀长消息漏判**（`backend/agent/router.py`）：取消意图原只在 `len(t) <= 12` 的短消息上判，用户发「@咕咕 取消」这类带前缀的长消息（>12 字）会被当成普通消息入队，取消永远不生效；现在「取消」无条件识别（只要消息包含「取消」即判 CANCEL），不再受长度限制。
- **空闲时发「取消」误触发 ACK**（`backend/agent/router.py`）：「取消」原无条件返回 cancel，咕咕空闲时发「取消」也会收到「好的，那这个先不继续啦～」的确认（没有任务可取消，体验很怪）；现在「取消」只在真在忙时取消任务，空闲时交主模型、不触发 ACK。
- **残留取消标志误取消下一个 loop**（`backend/agent/im/loop.py`）：「取消」无条件写 `agentcancel` 标志（即使空闲也会写），残留标志会误取消下一个 loop；现在 `start_im_activity` 启动新 loop 时先 `clear_cancel` 清掉残留标志。
- **侧栏会话标题区域可点击切换**（`frontend/src/components/common/gugu-chat/SessionTitleEdit.vue`）：侧栏会话标题的 `@click.stop` 阻断了会话切换，改为仅编辑态拦截点击，非编辑态点击标题区域可正常切换会话。
- **定时任务 schema 解析失败重跑可能重复写操作**（`backend/app/scheduled_tasks.py`）：execution 成功但 report schema 解析失败时，原来无条件重跑整个 execution，若上一轮已产生写副作用（`mutated=True`，如 create_project/update_file）会重复执行业务操作；现在 `mutated` 时绝不重跑，直接 fallback 到 execution 原文，且 execution 成功即按 `success` 处理（不再误标 `failed`）。
- **定时任务 imctx 生命周期泄漏**（`backend/app/scheduled_tasks.py`）：群定时任务 `_run_agent` 命中群目标后 `set_im` 但从未 `clear()`，跨任务残留群上下文；现在用 `try/finally` 在任务结束时 `imctx.clear()`。
- **畸形群目标缺 platform 触发 KeyError**（`backend/app/scheduled_tasks.py`）：`_detect_group_target` 只校验 `chat_type`/`chat_id`，命中后 `set_im(platform=group["platform"])` 对缺 `platform` 的旧数据/畸形数据直接 KeyError；现在缺省时回退用 map key 作为 platform。
- **群聊搜索工具缺 channel_id 时误报可用**（`backend/agent/tools/group_context.py`）：`group_context_search` 只校验 `chat_type`/`chat_id`，缺 `channel_id` 时仍提示可用但实际查不到（`bot_id IS NULL` 查询落空），给模型错误信心；现在可用性校验补上 `channel_id`，缺省时明确返回「当前不在群聊上下文中」。
- **E2E 会话切换用例依赖会话数量假设**（`frontend/e2e/chat.spec.ts`、`frontend/src/components/common/gugu-chat/GuguChatSidebar.vue`）：原用例用 `toHaveCount(2)`/`nth(1)` 假设恰好两个会话，共享测试用户状态下不稳定；改为通过 `page.request` 记录真实会话 id，侧栏会话项加 `data-session-id` 属性精确点击目标会话。

---

## [0.20.1] - 2026-08-06

### 改进

- **IM 会话按 peer 复用 + 消息窗口统一裁剪**（`backend/agent/im/session.py`、`backend/agent/runner.py`）：私聊按 `(source, bot_id, platform_user_id)`、群聊按 `(source, bot_id, chat_id)` 命中已有会话复用，不再每次新对话都新建；消息窗口统一按 600 条阈值裁剪（超过才裁到 500），私聊/群聊/被动记录/定时任务推送统一触发。
- **会话标题支持重命名**（`frontend/src/components/common/gugu-chat/SessionTitleEdit.vue`、`backend/app/api/v1/agent.py`）：侧栏用铅笔按钮进入编辑（与文件重命名同款交互），顶部标题栏单击进入编辑；后端新增 `PATCH /sessions/{id}` 重命名接口。
- **定时任务投递附件同步落库**（`backend/agent/tools/scheduled_tasks.py`）：投递到 IM 的附件同步写入会话历史，web 端打开对应会话也能看到图片，避免「群里收到图但 web 历史里只有文字」的不一致。

### 修复

- **私聊对话被并入群消息**（`backend/agent/im/session.py`）：群聊 session 新建时把 `platform_user_id` 写成了群成员 puid，导致群成员私聊时误匹配到群聊 session；现在群聊 session 的 `platform_user_id` 置 None（群聊用 chat_id 隔离），私聊复用查找显式排除群聊 session。
- **私聊推送路由 / fail closed / 标题竞态**（`backend/agent/im/session.py`、`backend/agent/runner.py`、`backend/app/scheduled_tasks.py`）：私聊推送改走 owner_session key 不再误用群聊 key；私聊缺 `platform_user_id` 时 fail closed 禁止串会话；手动改名写 `title_locked` 防止被异步自动标题覆盖，并用数据库原子条件 UPDATE 彻底消除 TOCTOU 竞态。
- **定时任务附件失败仍被判定成功**（`backend/app/scheduled_tasks.py`）：`_deliver_im_files` 原来发完就扔不返回结果，附件全挂时任务仍被标「已发送」，一次性任务被静默删除；现在返回成功/总张数，附件失败时降级为「文字已发送，附件发送失败（x/y）」，`@once` 任务不会被提前删掉。
- **排队消息没有绑定会话可能串会话**（`frontend/src/components/common/gugu-chat/composables/useChatStream.ts`）：pendingQueue 从 `string[]` 改成携带 `{ text, attachments, sessionId, viewGeneration }` 的对象数组，切换会话时清理旧队列，消费前核对身份，避免排队消息被发进另一段对话。
- **全新会话首轮排队消息被静默丢弃**（`frontend/src/components/common/gugu-chat/composables/useChatStream.ts`）：新对话首条消息时 `sessionId` 仍为 `null`，期间发送的第二条进入 pending 队列后按 `sessionId` 严格比对被误判为已离开会话而丢弃，用户气泡已渲染但刷新后消失；现在 `session_id` 事件到达时回填真实 id，消费队列放宽比对条件。
- **文件卡下载图标无独立点击区域**（`frontend/src/components/common/gugu-chat/`）：整张文件卡只有一个 `openFile` 点击事件，可预览文件点下载图标也会打开预览；现在下载图标单独触发下载并补上 hover 反馈。
- **迷你播放器拖拽进度条报错**（`frontend/src/components/common/gugu-chat/`）：`mousemove/mouseup` 在 `window` 上触发时取不到进度条 `rect`，改为 `mousedown` 时量好复用。
- **上传附件按钮点击无反应**（`frontend/src/components/common/gugu-chat/`）：`<input type="file">` 移入 Composer 后按钮仍指向另一个从未绑定真实 DOM 的 `fileInput` ref，改为直接点击 Composer 持有的输入框。
- **新建会话残留思考气泡**（`frontend/src/components/common/gugu-chat/`）：`newSession()` 补上 `clearStatus`，避免切换会话后旧思考气泡残留。
- **群聊定时任务投递必现失败**（`backend/agent/tools/scheduled_tasks.py`）：绑定当前群的定时任务 `delivery_targets` 漏存 `platform` 字段导致投递必然失败，现在优先用调用方传入的平台并补上该字段。
- **Admin 联网搜索配置刷新后被重置**（`frontend/src/views/Admin/Agent/index.vue`）：`fetchConfig()` 异步拉取晚于 `searchDraft` 默认值初始化，刷新页面后 SearXNG 地址、返回结果数等被清空，补上拉取后的重新同步。
- **飞书连接任务 429 限流友好提示**（`backend/app/api/v1/`）：单独捕获 `httpx.HTTPStatusError`，遇到 429 返回「飞书接口限流了，过一会儿再试～」而不是被泛化成 502。
- **画布卡片悬停重绘闪烁**（`frontend/src/views/Mind/`）：`.hover-card-fx` 加 `will-change: transform` 走 GPU 合成层；修复 RelationLayer 悬停心跳 300ms 截断导致连接线瞬间掉回静止公式、与仍抬起的卡片错位闪烁。

---

## [0.20.0] - 2026-08-05

### 新增

- **MiniMax M3 大视频 mm_file 传输**（`backend/app/core/chat_attach.py`）：视频分辨率 >1080p 或码率 >16Mbps 时自动压缩成 1080p 5M h264；压缩后 >45MB 的视频上传 Files API 用 `mm_file://` 引用，突破 base64 36MB 限制，可处理到约 90MB 视频。

- **定时任务完整 AgentLoop 执行**（`backend/app/scheduled_tasks.py`、`backend/agent/scheduled_report.py`）：定时任务执行阶段统一使用完整 AgentLoop，按需对有工具调用的结果生成报告，并支持明确的执行/报告重试边界。
- **LLM 预设模型选择**（`frontend/src/views/Admin/Agent/`）：Admin 支持管理和选择模型预设，减少切换模型时手动修改连接参数的成本。

- **项目看板 Runtime 接入**（`views/Projects/`、`interaction/runtime/`）：项目卡、Surface、组展开收起和完成列生命周期统一通过 Runtime API 编排，业务页移除旧拖拽事务入口。
- **可选的抓取视觉配置**（`interaction/runtime/setup.ts`）：支持配置卡片抓取对齐方式和毛玻璃视觉效果，默认行为保持原有样式。
- **QQ 群聊消息记录**（`backend/agent/adapters/qq.py`、`ProfileImPane.vue`）：可保存未 @ 咕咕的普通群消息供后续上下文读取，同时保留 @ 消息的正常回复。
- **站内多关键词搜索**（`backend/app/search/`、`agent/tools/{global_search,files,conversations}.py`）：支持组合搜索项目、文件、笔记、会话和群上下文，并保留拼音回退、结果排序与请求取消能力。
- **群组与成员记忆系统**（`backend/agent/memory/`、`agent/im/`）：为 IM 成员和群组增加独立的资料、行为模式、日常记录与摘要存储，支持按范围触发反思、压缩和生命周期清理。
- **画像结构规范化**（`backend/agent/memory/`、`agent/tools/`）：统一 owner、平台用户和群组画像的类型化字段，并让 `remember` 按统一结构写入 profile 与 pattern，减少不同记忆范围之间的格式漂移。
- **DashScope 语音模型产品线适配**（`backend/agent/voice.py`、`frontend/src/views/Admin/Agent/`）：支持按百炼产品线选择语音识别模型，并提供配置与连通性测试入口。

### 改进

- **定时任务试运行与投递稳定性**（`backend/app/api/v1/scheduled_tasks.py`、`backend/app/scheduled_tasks.py`）：试运行超时后不再取消后台执行，任务仍可完成并投递结果；执行、报告和重试职责分离，避免重复调用和数据库事务占用。
- **QQ 平台字段迁移**（`backend/alembic/versions/`、`backend/scripts/`）：将运行时、定时任务和活动投递配置中的 `qqbot` 统一迁移为 `qq`，并提供幂等迁移脚本。
- **安全审查回归覆盖**（`backend/tests/`、`backend/app/services/files/`）：补齐直传配额、媒体下载、文件归属和错误边界的回归测试，确保安全修复在后续重构中持续生效。
- **画布与媒体读取安全边界**（`views/Mind/`、`backend/agent/tools/file_readers.py`）：画布切换改为成功后原子提交，重命名增加保存闸门，音视频读取改用物理对象大小校验，避免重复写入、失败状态残留和历史大小字段绕过内存上限。
- **音视频转码资源上限**（`backend/agent/tools/file_readers.py`）：限制音频时长、ffmpeg 输出字节数和视频帧宽度，超限时终止子进程，避免媒体解码膨胀造成内存峰值。
- **路径迁移对账安全边界**（`backend/app/api/v1/config.py`）：按文件 identity 聚合数据库记录与物理孤儿对象，歧义项不再自动修复，并拒绝跨空间/跨项目迁移，原子更新完整归属字段。
- **完成列动画统一**（`views/Projects/components/done/`）：最近完成、年月分组和新建项目按钮接入统一的 collection presence、容器高度和 FLIP 调度，减少业务侧重复动画逻辑。
- **Runtime 接入基线与 CI**（`interaction/runtime/`、`.github/workflows/`）：固定 Runtime 源码 commit，补充同级源码目录布局的集成校验，避免联调时引用漂移版本。
- **路径与媒体资源边界**（`interaction/runtime/`、`views/Projects/`）：收紧路径迁移、媒体读取和动画资源的边界，避免无效资源或过期入口继续参与业务事务。
- **文件对账与 CI 可复现性**（`backend/app/api/v1/config.py`、`.github/workflows/`）：路径迁移对不存在的文件明确报错，存储对账补齐错位截断提示，前端与 Runtime CI 改用锁文件安装；媒体读取统一返回结构化结果并保留受限诊断上下文。
- **项目页对象更新稳定性**（`views/Projects/index.vue`）：保持项目对象引用并处理 Store 原地更新，避免拖拽落地期间卡片不必要地重挂载。
- **项目页 Owner 更新收口**（`views/Projects/components/`）：将 Runtime 接管状态的响应式更新从页面级收敛到列/列表范围，降低拖拽释放时的 Vue 更新量。
- **项目看板 Runtime 性能基线**（`views/Projects/`）：保留 7.2 的对象引用稳定、Owner 订阅收口和 Runtime 布局测量优化；经过 4× CPU 降速 trace 对比，pointerup 平均处理时间较优化前减少约 42ms，端到端 EventTiming 平均减少约 31ms。
- **CI 依赖安装可复现**（`frontend/package.json`、`frontend/package-lock.json`）：补齐 Vite/Vitest 所需的 esbuild 0.28.1 及平台包，使严格的 `npm ci` 能完成安装。
- **文件 API service 边界收口**（`backend/app/api/v1/files.py`、`backend/app/services/files/`）：将文件查询、媒体预览、上传校验、下载和响应组装迁入 service 层，路由保留鉴权、事务和 HTTP 响应协调。
- **文件库入口职责收口**（`frontend/src/views/Files/index.vue`、`frontend/src/composables/files/`）：将存储统计、文件夹展示与动作、单文件下载/删除移入独立 composable，入口继续保留拖拽、回收站和菜单等页面适配协调。
- **IM 会话与上下文隔离**（`backend/agent/im/`、`agent/runner.py`）：将平台身份、私聊/群聊会话和上下文组装收敛到独立 IM Loop，群消息按发言人保留身份信息，owner 与普通成员使用不同的记忆和工具权限边界。
- **群聊历史与记忆触发策略**（`backend/agent/im/`、`backend/agent/memory/`）：群消息保存上限提高到 500 条，上下文默认只拼接最近 50 条，并按连续活跃、空闲和恢复聊天场景整理记忆。
- **定时任务投递目标**（`backend/agent/tools/scheduled_tasks.py`、`backend/app/scheduled_tasks.py`）：支持在当前私聊或群聊上下文中选择投递方式，网页创建的任务继续默认发送到私聊。
- **记忆维护与召回**（`backend/agent/memory/`）：优化 pattern 的水位触发、合并和输出预算，并稳定群上下文搜索结果顺序。
- **记忆反思触发节奏**（`backend/agent/memory/`、`agent/im/`）：群内普通消息累计 30 条、进入 Agent 的回合累计 5 条，工具调用立即反思，owner/member 共用节奏但保持记忆作用域隔离。
- **QQ 群消息与媒体链路**（`backend/agent/gateway/qq.py`、`agent/im/`）：统一群聊消息解析、身份映射、表情/引用媒体和本地附件发送路径，减少群聊与私聊的行为差异。
- **IM 媒体下载安全边界**（`backend/app/core/url_security.py`、`agent/im/media_ingress.py`）：统一外部 URL 的 SSRF 校验，并对重定向逐跳校验，避免附件下载绕过网络边界。
- **直传与 IM 故障安全边界**（`backend/app/services/files/upload.py`、`agent/im/loop.py`、`agent/im/media_ingress.py`）：直传确认改用对象真实元数据并在新建/覆盖两条路径重新校验配额，Redis shortcut 故障不再丢消息，媒体下载增加流式大小限制。
- **IM 网关与解析层职责收口**（`agent/gateway/`、`agent/im/`）：移除临时运行探针，让网关、协议解析、媒体暂存和业务编排保持独立边界。
- **数据库空库初始化兼容**（`backend/alembic/env.py`）：空 PostgreSQL 可直接升级到当前 head，已有业务库仍沿用正常迁移链。
- **RAG 召回评估工具**（`backend/scripts/bench_rag_virtual.py`、`docs/product/PRD/report/`）：增加 BM25、真实 Embedding 缓存和 DeepSeek/MiniMax LLM 重排的离线压测，记录召回质量、排序耗时和上下文注入成本；当前结论是 BM25 作为默认路径，LLM 重排按需启用。

### 修复

- **空库迁移与旧定时任务字段清理**（`backend/alembic/`、`backend/app/models/`）：修复空数据库升级链路，并移除已停用的定时任务上下文配置字段。
- **直传新建文件配额校验**（`backend/app/services/files/upload.py`）：修复新建文件路径未执行完整配额校验的问题，统一新建与覆盖上传的资源限制。
- **项目编辑卡添加待办按钮动画**（`views/Projects/components/ProjectTodosPanel.vue`）：将添加按钮移出待办 FLIP 过渡组，避免新增第一个待办时按钮被错误地带入位移动画。
- **完成列年月组展开收起**（`views/Projects/components/done/`）：修复组容器高度、卡片让位和底部内容在 FLIP 过程中被提前裁切的问题。
- **音视频文件读取提示**（`backend/agent/prompts/`）：补充音视频文件读取能力说明，避免文件处理时遗漏对应工具路径。
- **拖拽落地玻璃态交接**（`interaction/drag/animation/morphLifecycle.ts`）：恢复隐藏本体路径在目标样式切换前的过渡，避免 landing 过程中毛玻璃、背景和边框瞬间跳变。
- **QQ 群聊身份与 @ 提及映射**（`backend/agent/gateway/qq.py`、`agent/im/identity.py`）：修复机器人自身 @ 展示、不同 QQ 账号误用 owner 身份、用户名更新和群消息路由混淆问题。
- **QQ 表情、引用图片与动图展示**（`backend/agent/im/`、`frontend/src/`）：修复表情内容显示为原始标签、引用动图缩略图静止以及临时附件无法下载的问题。
- **QQ 群聊附件发送**（`backend/agent/im/files.py`、`backend/agent/gateway/qq.py`）：修复群聊附件仍走私聊目标或被硬编码拦截的问题，群聊与私聊统一按会话目标发送图片和文件。
- **文件查询与目录结果一致性**（`backend/agent/tools/files.py`、`backend/app/api/v1/search.py`）：修复目录过滤、多关键词搜索和文件夹路径展示不一致导致的文件定位错误。

---

## [0.19.2] - 2026-07-16 · 已完成列年月行 FLIP 与月份文件夹视觉嵌套

### 修复

- **已完成列拖入卡片后年月组瞬间移动**（`frontend/src/views/Projects/components/DoneColumn.vue`）：`recentDone` 变化时手动测量年/月行位置，requestAnimationFrame 内补偿 translate 过渡，补上 Vue TransitionGroup 窗口过后的 FLIP 缺口。
- **已完成列拖出卡片时年月标题瞬间移动**（`frontend/src/interaction/drag/animation/flip.ts`、`useDragEngine.ts`）：`data-flip-target` 查询覆盖到 .year-row/.month-row，`invertPlay` 改用 `setProperty('important')` 压过 CSS 默认过渡冲突。
- **已完成列月份展开后卡片不在月份文件夹内**（`DoneColumn.vue`）：month-row 与对应的 month-cards 改为在同一组 `<template v-for>` 中连续渲染，卡片紧跟在月份行下方，`month-cards` 增加左缩进和右边线，视觉正确嵌套于月份文件夹内。

### 改进

- **已完成列卡片退出最近完成的退出动画**（`DoneColumn.vue`）：`recent-card-list .done-card-list-leave-active` 暂设 `display: none` 避免布局冲突，确保让位动画优先稳定；后续可调优为渐隐退出动画。
- **morphLifecycle 探针清理**（`frontend/src/interaction/drag/animation/morphLifecycle.ts`）：移除排查过程中的临时日志。

## [0.19.1] - 2026-07-15 · 项目抽屉↔画布拖拽收尾与引用卡快照样式

### 改进

- **拖拽系统模块化重构**（`frontend/src/interaction/drag/`）：将单卡、多卡、物理、落地动画、clone 生命周期、接力、DOM 工具和 listener 拆为独立模块，保留原有 composable 入口与业务调用方式。

- **GuguChat 代码块样式统一**（`components/common/MarkdownView.vue`）：代码块改为与 Markdown 预览器一致的普通边框样式，顶部显示代码类型并保留复制入口。
- **文件操作工具统一**（`components/common/{FilePasteButton,FileSelectionToolbar}.vue`、`views/{Files,Projects}/`）：文件库和项目编辑卡共用粘贴、多选操作与网格/列表切换控件，统一交互反馈和状态同步。
- **文件夹跨空间操作完善**（`app/services/storage/`、`api/v1/folders.py`）：文件夹支持在个人文件与项目目录之间可靠剪切、复制和粘贴，明确区分个人空间与项目归属。

- **项目/文件/活动引用卡的“已删除快照”样式对齐本体卡片**（`views/Mind/components/{ProjectRefCard,FileRefCard,EntitySticker}.vue`）：原对象被删除后，画布上留存的引用卡新增 `MindNode.ref_snapshot` 持久化快照数据（项目保留客户/状态/日期，文件保留类型，活动保留日期），样式与本体卡片一致，不再是简化占位样式。
- **画布连接线跟手悬停**（`views/Mind/components/RelationLayer.vue`）：卡片 hover 完成后连线不再瞬间落下，跟随鼠标动画收尾。

### 修复

- **浮动预览窗边缘缩放**（`components/common/FloatPreviewWindow.vue`）：补齐四边与四角的透明缩放热区，修复热区被窗口裁剪、遮挡滚动条及圆角处出现方角的问题。
- **回收站目录与文件状态一致性**（`app/services/storage/`、`views/Files/`）：修复文件夹恢复、跨目录移动、存储占用刷新和多选文件夹操作在刷新后状态回退的问题。
- **项目编辑卡文件操作**（`views/Projects/components/ProjectModal.vue`）：修复多选删除、复制文件夹、粘贴重复文件、空白区域退出多选及跨页面缓存闪回问题。
- **画布卡片与连接线显示**（`views/Mind/`、`composables/usePhysicsDrag.ts`）：补齐卡片圆角、连接点层级与拖拽落地状态，修复部分卡片切换时的闪烁和连接线显示异常。

- **项目抽屉与画布之间的拖拽收尾**（`composables/{usePhysicsDrag,useCardDrag}.ts`、`views/Mind/components/{CanvasSidebar,ProjectDrawerCard,ProjectRefCard}.vue`）：修复一系列抽屉↔画布拖拽体验问题——抽屉虚线占位框离场时跳动、画布卡拖回抽屉短暂变透明才淡入、飞行克隆偶发退化成缩小动画、揭示瞬间本体与克隆短暂重叠、某状态最后一张卡拖出/首张卡拖入时整块分组瞬间增删且丢失让位动画、飞行中途重新抓起后无法放回画布。详细排查过程见 [DEVLOG.md](docs/DEVLOG.md) 2026-07-15 条目。
- **项目分组标题与年/月目录按钮的让位动画**（`views/Mind/components/CanvasSidebar.vue`、`views/Projects/components/DoneColumn.vue`）：让 `project-group-title`、`year-row`、`month-row` 和未设置日期按钮都作为 TransitionGroup 的直接子项参与 FLIP 平移过渡，组内卡片增减时不再因 flex 重排瞬间跳位。详细排查过程见 [DEVLOG.md](docs/DEVLOG.md) 2026-07-16 条目。
- **渐变色项目首次拖入画布失败**（`backend/app/models/__init__.py`）：`MindNode.color` 由 `varchar(30)` 加宽到 `varchar(300)`，修复渐变色项目首次创建画布引用节点时 `StringDataRightTruncationError`。


## [0.19.2] - 2026-07-16 · 项目编辑面板模块化拆分 & 后端 service 边界收尾

### 改进

- **ProjectModal 面板拆分**（`views/Projects/components/ProjectInfoPanel.vue`、`ProjectStagesPanel.vue`、`composables/projects/useProjectDraft.ts`、`useProjectStages.ts`）：抽取项目基础信息面板和阶段/待办面板为独立组件，新增草稿状态管理和阶段/待办操作编排 composable。`ProjectModal.vue` 从约 2900 行降至 2264 行，收缩为布局协调层。
- **后端 service 边界收尾**（`services/files/upload.py`）：确认上传进度编排边界已清晰分离，预签名/冲突/确认入口全部下沉到 `upload.py`，路由仅保留 FastAPI 传输、图片解码和缩略图调度。

### 修复

- **阶段/待办 CSS 样式缺失**（`ProjectStagesPanel.vue`）：抽取时样式未随模板和脚本迁移，补回完整的阶段节点、待办列表和拖拽交互样式。
- **待办保存回调缺失**（`ProjectModal.vue`）：`saveTodos` 函数在抽取过程中被遗漏，导致待办编辑后无法持久化。

## [0.19.0] - 2026-07-14 · 思维画布收尾、连接线体验统一与存储/LLM 架构重构

### 新增

- **文件夹回收站 + 目录一致性对账**（`app/services/storage/`）：文件存储抽象升级——删除文件夹改为软删（30 天内可整体恢复，不再直接抹掉数据库记录），配套顶层回收站列表、整体恢复、过期自动清理；文件夹改名/移动接入乐观并发锁（版本冲突时明确提示“已被修改，请刷新重试”，不再静默覆盖）。后台新增「存储对账」面板，一键扫描并修复空文件夹丢失、幽灵目录、文件物理位置漂移等历史遗留的数据不一致问题。
- **思维笔记变更实时推送**（`app/core/events.py`、`stores/mind.ts`）：`create_note`/`update_note`/`delete_note`/`restore_note`/`undo_last_gugu_note` 接入 SSE 通知，笔记时间流与画布不再需要手动刷新页面才能看到咕咕新写的内容。
- **网页聊天分段消息不再重复气泡**（`GuguChat.vue`、`runner.py`）：聊天消息 SSE 广播带上发起标签页的 `origin`，本标签页收到自己已经流式渲染过的回声消息时跳过，不再出现同一内容两个气泡（跨标签页/多端同步不受影响）。
- **反思写 summary 的变更留痕**（`agent/memory/reflection.py`）：每次 summary 被覆盖式更新时记一行“旧→新”diff 日志（`agent.memdiff`），万一某次反思误判导致状态快照被错误改写，可以回放定位是哪一轮写坏的。
- **后台「记忆旧文件清理」**（`app/api/v1/agent_admin.py`、`Admin/StorageAudit/index.vue`）：扫描并清理记忆存储格式升级后遗留的旧文件（如 `summary.md`+`summary.ts`），只有确认已被新文件取代才判定可安全删除。
- **新增「思维笔记」skill**（`agent/skills/note-writing.md`）：`blocks` 参数没有真正的语法约束，工具描述里的 schema 更多是“帮模型看懂形状”而非硬性保证，实测下模型仍容易写错结构。新 skill 给出 8 种块类型的正确示范、今晚验证过的三个易错点（列表/引用块别写成嵌套数组、`task_list` 别漏 `checked`、`reference` 别漏 `ref_id`）、长内容分批写的策略；接入 `DefaultProfile.skills` 并在 `skills.md`（每轮强制注入的工具使用准则）里加了主动指针。

### 改进

- **咕咕写入后的复查响应更快**（`agent/core.py`）：成功写操作直接进入读回核实，省去一次无信息的模型收尾往返；失败写入不再触发复查，思维笔记读回也不会被误判为未核实。
- **思维笔记 blocks 参数彻底可用**（`agent/tools/mind.py`、`app/core/mind_content.py`）：`create_note`/`update_note` 的 `blocks` 字段此前只声明了 `type: array`、没有嵌套结构，导致咕咕的结构化参数生成在缺少形状提示时系统性退化（数组被包成 `{"item":...}`、无 schema 的对象整段被字符串化塞进 `{"$text":...}`），实测下几乎每次带样式/引用/列表的笔记都写不进去。补齐完整的两层 JSON Schema（行内内容 + 8 种块类型），并把 `bullet_list`/`ordered_list`/`blockquote` 的入参协议从“数组的数组”改成跟 `task_list` 同构的“一层数组 + 对象包 content”（两层裸嵌套数组同样会触发模型生成退化，任何一层用 `anyOf` 挑分支也会导致模型直接吐空对象）。现已验证 8 种块类型、6 种行内样式、3 种引用类型完整可用。
- **记忆存储：summary 合并为单文件**（`agent/memory/store.py`）：`summary.md`（正文）+ `summary.ts`（更新时间戳）两个文件合并成一个 `summary.json`，跟 `profile`/`pattern` 统一走 JSON；旧文件不删、首次读取时自动一次性迁移。
- **笔记时间流滚动条与删除后定位**（`NoteTimeline.vue`、`NotesView.vue`）：日期列内滚动条改为无底色、贴边、`scrollbar-gutter: stable` 不挤压内容（跟侧边栏导航同款）；修复删掉当前激活日期最后一条笔记后视图卡住、不自动滚到新的最后一天的问题。
- **画布连接线改为强制绑定真实位置**（`views/Mind/components/RelationLayer.vue`、`CardConnDot.vue`、`composables/usePhysicsDrag.ts`）：卡片拖拽/落地飞行时带一点摆动动画，此前连接线端点是按不含旋转的几何公式估算，摆动幅度大时线会跟连接点视觉位置脱节；改为直接测量连接点的真实屏幕位置（拖拽中优先量物理模块的克隆覆盖层，静止/悬停态量卡片本体），拖拽、落地、静止、悬停全状态统一，顺带删除了原来专门为悬停抬起单独手写的一套 rAF 补间动画。连接点与连接线的鼠标判定范围从贴着可见图形扩大到 10px；连接点命中态的辉光效果从一直来回跳动的关键帧动画改成一次性展开/收起的过渡。后续发现平移整个画布时连接线会有肉眼可见的滞后感——虚拟化窗口让静止卡片也被拉进这套“每帧真实测量”的路径，测量时机和画布 transform 提交之间没有强制排序，读到的是上一帧的屏幕坐标；改为只有正在拖拽或当前悬浮的卡片才做真实测量，其余静止卡片直接用世界坐标算，画布平移时天然跟手。
- **抽屉展开圆角与顶部布局统一**（`views/Mind/components/CanvasSidebar.vue`）：收起态与展开态圆角统一为 25px，不再有收展过程中“大圆滚成矩形”的形变感；顶部标题与返回按钮的边缘间距对齐圆角半径，与画布抽屉整体的圆角视觉呼应。
- **日历月/周、思维笔记/画布、文件库网格/列表三处切换统一成药丸滑动样式**（新增 `components/common/SegmentedControl.vue`）：原来三处各自用“选中按钮自己变背景+阴影”来伪造高亮，圆角/轨道底色也各不一样。新组件不关心选项本身长什么样（文字/图标/RouterLink 都行），用 `getBoundingClientRect()` 量选中项的真实位置和宽高，把一个绝对定位的药丸块用 `transform` 平移过去（横竖两个方向都处理，减掉 `clientLeft`/`clientTop` 避免有边框的轨道重复计入边框厚度导致偏移）；药丸颜色/圆角/阴影走 CSS 变量传入，不吃掉各页面原有的轨道视觉差异。首次挂载先在无过渡状态下连测两帧再开启过渡动画，避免开屏出现“从左上角滑入”的误动画。
- **模型默认最大输出 token 数 2000→8000**（`app/core/config.py`）：日常闲聊够用，但带结构化参数的工具调用（如笔记 `blocks`）很容易把 2000 token 挤爆触发截断；只影响新建配置/无显式覆盖时的默认值，不动已有配置。

### 修复

- **伪工具调用语法泄露污染历史、下一轮直接 400**（`agent/outbound.py`）：模型偶尔不走正常的结构化 tool_calls，把 `<function=xxx>`/`<parameter=xxx>`（Llama 风格）伪 XML 语法当成回复正文吐出来——不仅当场体验很怪，这段畸形文本存进对话历史后，下一轮当作历史消息发回去时 MiniMax 的 prefill 解析直接 `BadRequestError`（“咕咕开小差了”）。回复出口清洗新增规则：一旦正文出现 `<function=` 开头，从该位置截断到结尾（前面正常文字保留），不让泄露内容进历史，掐断这条崩溃链路。
- **工具参数被截断时咕咕直接崩溃报“开小差了”**（`agent/core.py`）：工具调用参数因 max_tokens 被截断解析失败时的兜底提示分支，把占位空字典误写成 `{{}}`——在 f-string 表达式里这不是“空字典”，是“装了一个空字典的 set 字面量”，dict 不可哈希直接抛 `TypeError: unhashable type: 'dict'`，SSE 流当场中断。这条分支平时不触发，只有工具参数（如笔记 `blocks`）内容长到被截断时才会走到，改成 `{}` 后按预期回落成“参数被截断，精简后重试”的正常提示，不再整轮报错。
- **本地 Docker 部署构建失败 + 龟速（25+ 分钟甚至超时）**（`backend/Dockerfile`、`docker-compose.yml`）：`pip install -r requirements.txt` 报 `exit code: 1`，实机复现定位两层问题：① `pilk`（SILK 语音编解码）PyPI 只发 Windows 预编译包，Linux 下必须从源码编译内嵌的 C 语言编解码库，`python:3.12-slim` 默认没有编译工具链——补 `build-essential`（含 gcc/libc6-dev/make）解决；② 部分网络环境直连 PyPI 官方源（`files.pythonhosted.org`）极慢（实测 ~10KB/s，装 langchain 这类依赖树巨大的包能拖到 25+ 分钟甚至读超时失败）。pip/apt 缓存改用 BuildKit 缓存挂载（`RUN --mount=type=cache`）跨构建持久化，requirements.txt 不变时重建从分钟级降到 2 秒内；PyPI 源做成 `ARG PIP_INDEX_URL`（默认官方源，不影响网络正常的用户），网络不佳时构建前设置同名环境变量即可切换镜像源（`docker compose build`/`docker build --build-arg` 均支持，见两文件内注释），不用碰文件本身。
- **抽屉项目卡拖拽落地交接的一连串问题**（`composables/usePhysicsDrag.ts`、`views/Mind/components/ProjectDrawerCard.vue`）：① 拖出抽屉后松手顿一下——先本地乐观插入占位卡再等接口回填，不用等两次串行请求。② 落地动画途中重新抓取有时会瞬移或跳到鼠标下——重抓起点改为优先读可见的落地克隆而不是隐形的物理 holder；乐观创建的画布项目回填服务端字段时保留仅前端使用的 `clientKey`，避免 Vue 的 key 从临时身份切到真实 id 导致正在播放的落地动画被重新挂载切断。③ 卡片从抽屉拖出后又中途放回，如果在飞回抽屉的途中再次抓取，本体会彻底消失——转手到画布卡片的机制原本对着“飞回自己原位”这种没有监听者的情形也会尝试转手，静默失败后错误地把占位状态强制关闭，导致后续测量落到 `display:none` 的元素上量出全 0；现在只在落点确实是另一张真实卡片时才转手，飞回原位保留原有占位语义。④ 占位态揭示顺序不对导致鼠标停留时卡片瞬间弹起、或描边先闪一下再复位——统一为先切换占位样式、再执行悬停压制与揭示。
- **全局搜索点思维笔记结果没反应、也没图标**（`GlobalSearch.vue`、`stores/ui.ts`、`NotesView.vue`）：笔记类型从一开始就没接入搜索结果的图标映射和点击跳转分支（其它类型都有，唯独漏了 note），点了没任何反应。补上图标，点击后跳转到笔记时间流、定位到对应日期并做一次高亮闪烁（跟项目搜索跳转“高亮不弹编辑弹窗”的克制一致）。

### 重构

- **文件存储 KeyStrategy/FolderTree/FileService 领域层重构**（`app/services/storage/`、`app/api/v1/folders.py`）：此前文件/文件夹的存储路径拼接、目录树查询、读写逻辑散落在近 1100 行的 `files.py` 和各处调用点里手写，且曾出现过“幽灵目录”“空文件夹缺失”等目录不一致问题却缺乏系统性核对手段。收拢为独立领域层——`KeyStrategy`/`PathMirrorStrategy` 统一路径拼接、`FolderTree` 封装目录树查询、`FileService` 薄门面 + `FolderOps`，`folders.py` 的 REST 端点改为委托 `FileService`，对外接口不变；新增 `folder_doctor` 目录一致性对账工具（覆盖幽灵/缺失目录及文件位置误置），Admin 面板加了对应的「目录对账」入口，管理员可以主动发现并修复目录结构漂移。用户侧无感知，开发者侧存储层职责边界更清晰、可测性提升。
- **LLM provider 适配层重构与 core 主循环瘦身（PRD-LLM-1）**（`agent/providers.py`、`agent/core.py`）：起因是一次线上故障——用户请求收到「咕咕开小差了」兜底回复，定位到 MiniMax 流式响应偶发不符合 SDK 期望的 schema，触发未判空的 `AttributeError` 崩溃（此前已因同类问题吃过 `IndexError`/`KeyError`，这次是同根因新变种）。顺势发现两个结构性问题：provider 差异判断散落在 8 个文件里各自硬编码；`agent/core.py`（752 行）里 Anthropic/OpenAI 两条主循环约 90% 逻辑重复，还混杂约 200 行与 provider 无关的防幻觉守卫代码。三阶段收尾：新增 `agent/providers.py` 统一适配层并精确修复 MiniMax 崩溃（不放宽全局异常容忍度），`core.py` 瘦身至 667 行；补齐特征测试后合并两条主循环为共享执行器，`core.py` 进一步降到 378 行（OpenAI 路径顺带补上了此前缺失的异常兜底）；收拢 6 处客户端构造样板。全量测试从 285 条增至 332 条零回归。

## [0.18.0] - 2026-07-13 · 思维画布、笔记工作台与可靠性收尾

### 新增

- **思维面板「笔记」上线**（`app/api/v1/mind.py`、`app/core/mind.py`、`views/Mind/`）：新增思维模块的笔记页——按「发生时间」横向铺开的日期列时间流（左旧右新、今天最右，没便签的日期不占列），支持补录到过去的日期（补录后提示「已记到 X 月 X 日」）。页面是全站首个 full-bleed「工作台」视图：无顶栏，胶囊条切换笔记/画布，带便签筛选 + 日历快速跳转（只能选有记录的日期，选中即跳、今天没记录会顺手展开捕捉条邀请写一条）；日期滑杆按逻辑坐标定位、可拖动带惯性/橡皮筋回弹/磁吸吸附，刻度标签按「今天/昨天/前天/周几/具体日期」显示。便签卡按区域分标题区（只有 `#` 真标题才摘出来单独展示，纯正文/待办/列表不会被冒充成标题）和正文区，卡上直接勾待办（乐观锁）、长内容折叠展开、可选低饱和底色；点正文任意一行直接进编辑态，光标精确落在点的那一行后面；编辑态停顿自动保存，不用手动点保存/取消；居中的日期列有轻量景深效果，越靠屏幕边缘越小越糊。底部常驻「记点什么…」捕捉条同样有独立标题区，展开出格式工具栏（待办/列表/`@` 引用）。便签用窄口径所见即所得编辑器，无 Markdown 语法触发、格式只走工具栏；`@` 引用项目/文件/日历活动存 `type:id` 稳定锚点，业务对象改名也不会指错。便签正文进了全局搜索（顶栏下拉与咕咕 `global_search` 都能按正文召回，其余类型仍只搜名称/标题）。底层是新的三层数据模型（全局节点 / 画布视图 / 关系边），现已由画布工作台消费。
- **思维面板「画布」上线**（`views/Mind/CanvasView.vue`、`views/Mind/components/MindCanvas.vue`、`app/api/v1/mind.py`）：提供全浏览器范围点阵画布，可平移缩放并允许内容延伸到导航栏下方；便签、项目、文件和日历活动以独立卡片贴入画布，可拖动、编辑、删除和通过底部药丸工具栏创建。卡片两侧可拖出关联线，支持指定左右端点、平行多条连线、连线端点吸附与拖拽中的实时预览；引用对象加载完成后直接显示对应业务卡片，点击可进入原始对象。

### 改进

- **前端 TypeScript 严格检查覆盖到全部大型页面**：日历、文件库、咕咕聊天、项目编辑弹窗四个最大的视图补齐类型标注，全站严格类型检查棘轮扩展到 87 个源文件，仅类型层面改动，无行为变化。
- **后端错误处理立规则并按最高风险链路落地**：新增统一的错误分类（可预期/可重试/未知）和脱敏出口，工具调用边界、LLM 主循环、文件存储、语音转写、联网搜索及三个 IM 适配器（QQ/微信/飞书）按新规则收敛异常处理与重试逻辑，杜绝把上游原始响应体/密钥泄露进日志或外发文案。
- **站内搜索补齐笔记与目录上下文**（`app/api/v1/search.py`、`components/common/GlobalSearch.vue`、`agent/tools/files.py`）：笔记正文和引用可被顶栏搜索与咕咕召回；文件搜索结果返回完整文件夹路径，咕咕保存/检索文件时能审视二级及更深目录。
- **卡片拖拽体验统一收敛**（`composables/usePhysicsDrag.ts`、`views/Mind/`、`views/Projects/`、`views/Files/`）：画布、项目页和文件库复用一致的克隆、落地、重新抓取与悬浮控制；画布对象卡跟随缩放/平移、项目跨列可按释放方向落入目标列，减少克隆与本体切换时的文字换行、模糊、连接点或工具按钮闪烁。

### 修复
- **仪表盘小日历点某天可跳日历定位**（`views/Dashboard/components/CalendarPanel.vue`、`views/Calendar/index.vue`、`stores/ui.ts`）：此前小日历的日期格点击是空实现（`selectDay` TODO），点了没反应；现在点某天（含相邻月灰格）跳到完整日历视图并定位到该日所在月+选中该日（新增 `pendingCalendarDate` 信号，复用搜索跳转同款 immediate watch 路径）。修复代码审查 P3。

- **文件系统「免刷新即更新」补齐 + 项目文件移到根/文件夹粘贴修复**（前端 `views/Files/index.vue`、`views/Projects/components/ProjectModal.vue`、`views/Dashboard/components/FilePanel.vue`；后端 `app/api/v1/{files,folders,trash}.py`；文档 `docs/backend/STORAGE.md` §2.8）：① 项目编辑卡里文件拖到「项目文件」根、文件夹剪切粘贴到根此前无效——`movePmFilesInto`/`pmCtxPaste` 只发 `folderId` 漏了 `projectId`（后端未传 project_id 时保留原值，项目文件夹内文件的 project_id 可能为 null → 落到个人库根、项目根查不到），且粘贴漏了 `folderIds` 分支；均补齐。② 一批 stale 修复：Files 页右键删文件不消失（`ctxDelete` 补乐观 `removeFiles`+回滚）、子文件夹里删/改子文件夹当前视图不更新（`loadFolders` 改按当前层刷）、剪切跨层粘贴源层残留（逐层剔除）、文件夹计数徽标（`_pmAdjustFolderCount` 本地增减）、移到目标层后导航过去 stale（主动刷目标层缓存）、Dashboard FilePanel 开着期间不刷新（订阅 SSE + `uploadSignal`）。③ 后端所有增删改文件/文件夹的 REST 端点（16 处）commit 后 `events.publish(current_user.id, "files")`——此前只有咕咕/IM 工具改动才广播、用户自己的网页操作不推 SSE，跨标签页/跨面收不到；现在用户自己的操作也广播，所有展示面自动同步（需重启后端生效）。方案分级与落地状态见 `docs/backend/STORAGE.md` §2.8.8。
- **咕咕回复偶发以 `[e~[` 残片结尾**（`agent/sanitize.py`、`agent/llm_select.py`、`agent/runner.py`、`agent/adapters/web.py`）：确认是 MiniMax-M3 经 Anthropic 兼容端点流式输出时，把内部尾标记 `[e~[` 当正文吐出（常紧跟代码围栏 ` ``` ` 之后），字面泄漏，非前端渲染/编码问题。`StreamSanitizer` 新增 `minimax` 开关（`is_minimax(ai)` 判定），只对 MiniMax 模型启用 `[e~[`/`]<]minimax` 两个尾标记的跨 token 截断，避免误伤其它模型正常提及的文本；新增分片流回归测试 `tests/test_stream_sanitize.py`。
- **定时任务失败时无诊断信息**（`agent/runner.py`）：排查「科技新闻」定时任务某次触发「没有产出内容」时发现，`run_ephemeral` 一旦判定生成失败就直接丢弃错误详情返回空字符串，`scheduled_tasks.py` 只能兜成通用文案，日志全程无痕、无从判断真实原因（该次排查靠交叉核对 LLM 报错日志/工具调用日志/异常日志三处「均无记录」才推断出问题所在，耗时较长）。现在丢弃前记一条 `logger.warning`，带上原始错误详情，下次再犯可直接从日志定位。
- **定时任务偶发冷启动失败**（`agent/runner.py`）：首次模型调用遇到瞬时上游失败时，定时任务现在会延迟后自动重试一次；仍失败才发送降级提示，避免用户必须手动补跑。
- **MiniMax-M3 提示词缓存适配**（`agent/core.py`、`agent/llm_select.py`）：MiniMax-M3 使用官方被动缓存，不再发送 Anthropic 主动缓存标记；保留稳定前缀顺序，避免兼容接口收到无效缓存参数。
- **不可逆操作可被单轮 `confirm=true` 绕过二次确认**（`agent/confirm.py`、`agent/tools/`）：永久删除项目、活动、客户、定时任务或回收站文件时，首次只展示影响范围并签发五分钟确认凭证；后续必须同时携带该凭证和明确确认才会执行，凭证绑定用户与具体影响范围。
- **后台 WAU/活跃趋势漏算网页登录和前端操作**（`app/api/v1/{auth,admin_analytics}.py`、`views/Admin/Analytics/index.vue`）：网页登录会留下可回溯事件；WAU、30 日活跃和趋势图统一合并网页登录、前端操作、网页对话与 IM 对话，并按用户 ID 去重。
- **项目阶段推进与待办完成状态不一致**（`stores/projects.ts`、`utils/projectStages.ts`、`views/Projects/`）：阶段推进会跳过已完成阶段，只有前置阶段和待办均完成时才允许进入已完成；从完成状态撤回时自动恢复待办快照，避免项目显示完成但工作项未完成。
- **笔记时间线单日、删除后或切回页面时偏左**（`views/Mind/NotesView.vue`、`views/Mind/components/NoteTimeline.vue`）：日期列和滑杆改用同一份实测工作台中线与窗口更新逻辑，单日/多日切换后仍保持居中；边缘拖动、滚轮与日期点击的回弹和吸附也更稳定。
- **时区迁移后前端时间显示「Invalid Date」**（`app/core/tz.py`、`app/api/v1/{agent,auth}.py`）：Phase 2 时区迁移把 `created_at` 等列改成 aware `UtcDateTime` 后，`isoformat()` 已自带 `+00:00` 偏移，但会话/消息时间、精力重置时刻这几处还在老代码路径拼 `+"Z"`，产出 `2026-07-11T08:17:00+00:00Z` 这种同时带偏移量和 `Z` 的非法 ISO 串，`new Date()` 解析失败、网页上直接显示「Invalid Date」。新增 `tz.iso_utc()` 统一出口（aware 归一到 UTC 去偏移换单个 `Z`、naive 补 `Z`），替换咕咕聊天消息时间、会话列表时间、精力重置时刻共 4 处。
- **Admin 数据总览页 500**（`app/db/types.py`）：同一次时区迁移的另一处遗留——自定义 `UtcDateTime` 类型（`TypeDecorator`）默认不会把「列 + timedelta」这类算术委托给底层 `DateTime` 的比较器去推导类型，`admin_analytics.py` 算留存分桶的 `User.created_at + timedelta(days=n)` 因此先报 `AttributeError`（timedelta 被误当 datetime 处理），修完这层 SQL 类型标注仍是错的（asyncpg 给参数打 `TIMESTAMP WITH TIME ZONE` 而非 `INTERVAL` cast，Postgres 报 `operator does not exist`）。根治在类型层补 `coerce_compared_value` 委托给 impl，「`UtcDateTime` 列 + timedelta」自动按 `Interval` 正确绑定，行为对齐裸 `DateTime` 列，调用方代码不用改；全仓排查确认这是唯一触发点。
- **项目归档列表点开闪一下「加载中」**（`stores/projects.ts`、`views/Projects/{index.vue,components/ArchivedProjectsModal.vue}`）：原来点开归档弹层才发请求，网络往返期间必然闪一下加载态，影响打开观感。改为项目页挂载时后台静默预取归档列表（新增 `archivedLoaded` 标记防重复请求），弹层打开时数据大概率已在、零延迟展示；只有真·首次（还没任何缓存数据）才会显示加载态，之后的后台刷新不再触发它。
- **文件库剪切文件夹粘贴无效**（`views/Files/index.vue`）：`ctxPaste` 的 cut 分支只处理了剪贴板里的 `fileIds`，从没碰过 `folderIds`——剪切文件夹时数据正常进了剪贴板，粘贴那一刻却是纯静默空操作，文件库里剪切文件夹一直不生效。项目编辑卡的 `pmCtxPaste` 当时已经补过同样的坑（Phase B 4 处 bug 之一），文件库这边没同步。补上文件夹分支，复用文件库自己拖拽移动 `moveFoldersInto` 同一套模式：`cacheStore.updateFolder({parentId})` 乐观更新 + `foldersApi.move()` 落库 + 失败回滚；右键菜单与 `Ctrl+X`/`Ctrl+V` 快捷键走同一入口，一并修复。

### 重构

- **文件浏览层渐进式模块化**（`components/common/{FileBrowserGrid,FileBrowserList,FileBrowserBreadcrumb,FileBrowserContextMenu,FileBrowserContextMenuContent}.vue`、`composables/files/`）：文件库和项目文件区共享展示外壳、选择状态、目录导航、排序投影、操作 facade、上传生命周期和右键菜单内容；保留页面级缓存副作用、全局导航、回收站和现有拖拽卡片结构，用户界面与文件 API 不变。详细边界见 [【已完成】文件浏览系统模块化重构方案](docs/refactor/【已完成】文件浏览系统模块化重构方案.md)。

- **文件缓存三套并存收敛为单一 `filesCache` store（Tier 3-A）+ 一批 ProjectModal bug**（`views/Dashboard/{index.vue,components/FilePanel.vue}`、`views/Projects/components/ProjectModal.vue`、`composables/useFileUpload.ts`、`services/cache.ts`、后端 `agent/tools/files.py`）：此前文件列表有三套并行缓存（全局 `filesCache` store / ProjectModal 本地 refs / Dashboard 的 `services/cache` sessionStorage），一处改动另两套要靠全量重拉或重进页面才对齐。现全部收敛到单一全局 `filesCache` store——Dashboard/FilePanel 与 ProjectModal 的文件/文件夹列表都从 store 派生（computed），删除各自本地并行缓存，所有增删改走 store 增量 API，单一数据源。顺带修 Phase B 暴露的 4 个问题：① 项目卡里拖文件/文件夹进另一文件夹误跳回项目根（去掉多余的 `_pmResetNav`，改按被删文件夹精确 prune 历史）；② 文件夹拖不进面包屑（`resolveBcTarget` 对 `idx>=0` 也 `acceptsFolders:true`）；③ 上传同名文件夹静默合并（`checkUploadConflicts` 解析每个文件的目标文件夹后再查冲突，嵌套同名文件也弹覆盖/保留两者，共享给文件库）；④ 咕咕删文件夹后文件回到上层目录（`_delete_folder` 对齐 REST：BFS 整棵子树，文件软删进回收站、子文件夹硬删，不再把文件移到根）。
- **文件库实时同步细粒度化 + client-id 回声抑制（Tier 3-B）**（后端 `app/core/{events,security}.py`、`app/api/v1/{files,folders,trash}.py`、`agent/tools/{base,files}.py`；前端 `services/api.ts`、`stores/{live,filesCache}.ts`、`views/Files/index.vue`；文档 `docs/backend/STORAGE.md` §2.8.8）：把「任意改动 → 全库重拉」升级为三档处理。每标签页生成 `CLIENT_ID`，写操作带 `X-Client-Id` 头；后端 `get_client_id` 依赖读头 → `events.publish` 带 `origin`，删除类端点再带 `file_op={op:remove,kind,id/ids}`（咕咕删除工具经结果 `_file_op` 字段带；agent 无 client-id → `origin=None` 不抑制，所有端刷新）。前端 `live.ts` 暴露 `fileEvent` 细粒度通道（`rev.files` 仍照旧 bump 供预览窗/回收站/计数等粗信号消费），`filesCache` 独家消费：① `origin===自己` → 跳过（**回声抑制**，本页已乐观更新，零重拉）；② `remove` → 本地直接剔除（**零网络**，文件夹级联）；③ 其余 → 防抖合并全量刷新。`Files/index.vue` 的 `contents` 快照改由 `watch([allFiles,allFolders])` 重投影；还原（回收站→库）是唯一不乐观更新的写操作、回声被抑制拉不回 → 显式 `cacheStore.refresh()`；断线重连 `_catchUp` 对 files 额外 poke 一次 refresh 补漏。效果：发起页零重拉、其它端删除零网络、增改合并刷新，消除大文件量下的重拉性能天花板，并顺带解决 Tier 2 的回声成本（需重启后端生效）。
- **拖拽落地并发场景修复 + 跟手调快**（`frontend/src/composables/usePhysicsDrag.ts`）：先拖 B 松手、快速抓 A、再松开 A 让 B 归位时，B 的克隆会「过度移动再归位/瞬移」——并发 FLIP 让位时 B 的隐形真卡（`opacity:0`）挂着没跑完的 `translate`，`getBoundingClientRect` 量出的落点被残留 transform 污染；且旧动画的 `opacity` 完成事件 + 旧超时会提前撤掉克隆、真卡直接出现在终点。改为重定目标时临时把 transform 归零量干净布局落点、以同一套函数式表示冻结当前位置、只以 `transform` 到位作为落地完成条件、每次重定目标重启完整 0.55s 缓出。顺带把弹簧刚度 190→360（≈2.2Hz→3.0Hz）、阻尼 0.82→0.85，克隆跟手从约 0.35s 追平缩到约 0.23s。
- **拖拽卡片松手落地后 hover「回弹/闪烁」**（`frontend/src/composables/usePhysicsDrag.ts`、`frontend/src/assets/styles/global.css`）：卡片飞行途中是 `opacity:0`（看不见但命中测试仍在，鼠标压着它 `:hover` 已为真），CSS 早把整张卡推到了 hover 终态——本体 `translateY(-2px)`、操作按钮/高光 `opacity:1`。落地揭示那刻只恢复可见、各自过渡又都活着，卡片就从这些陈旧值动画回落到静止态、随即再动回来，表现为「先下沉再上浮」+「按钮/高光闪好几次」。改为揭示当帧同时挂压制类（把 hover 的位移/阴影/底色/按钮·高光全钉在静止态）+ 快照类（`!important` 关掉卡片、全部子元素及 `::before/::after` 伪元素的过渡），强制提交后立即摘掉快照类——整张卡瞬间坐到静止态、零动画；下一帧（≈0ms）摘压制类，上浮+按钮淡入+高光渐显作为一次干净的 hover-in 平滑发生。全程不碰命中测试，`:hover` 判定始终实时准确。文件库、项目编辑卡里的文件/文件夹卡、以及项目页看板的项目卡（`.fc-card`/`.folder-card`/`.proj-card`）走同一套。
- **拖拽落地飞行途中另一张卡挪位导致飞错落点 / 克隆残留 / 弹层内克隆不可见**（`frontend/src/composables/usePhysicsDrag.ts`）：① 飞行途中容器因另一张卡被抓起/放下发生 FLIP 重排，落点会跟着挪，克隆改为按最新位置重定向（冻结再解冻过渡，保持同一条缓出曲线、不打断成匀速）；② 重新抓同一张卡时只强制清掉它自己上一趟没放完的克隆（按元素记账），不误伤别的卡正在播的落地动画，且被强清时同步揭示源卡，避免抓别的文件时刚放下那张永远揭示不出来；③ 落地飞行的 `z-index` 从写死的 `2` 改成动态探测卡片所在层叠上下文，修复卡片活在弹层里（项目编辑卡）时克隆被弹层内容盖住、看不见的问题。
- **咕咕聊天框支持粘贴剪贴板文件/图片**（`frontend/src/components/common/GuguChat.vue`）：截图或复制的文件直接 `Ctrl+V` 加为附件（复用拖拽上传同一条链路），纯文本粘贴不受影响。
- **咕咕按用户本地时区判定「今天 / 日期」**（后端 `app/core/tz.py`、`app/db/types.py`、`agent/context/{builder,loaders}`、`agent/tools/overview.py`、`agent/greeting.py`、`app/api/v1/auth.py`；前端 `stores/auth.ts`）：咕咕的「今天是…」、日历「今天起的事件」、深夜时段判断等此前一律按**服务器**时区算，不在该时区的用户会被告知错误的日期（尤其本地午夜前后整体错一天）。现在浏览器加载时把本机时区回写到账号（`PATCH /auth/profile`，仅变更时写），咕咕的日期判定改按**用户本地时区**（未探测到则回退服务器时区，行为不变）。顺带把全站时间存储统一为带时区的 UTC（`timestamp → timestamptz`、`UtcDateTime`），当前时间收敛到单一出口 `now_utc()` 并加静态守卫，杜绝新老代码时区口径不一致（详见 `docs/backend/时区与时钟迁移方案.md`）。

### 工程

- **TypeScript 严格化棘轮（P1-b）**（`frontend/tsconfig.strict.json`、`package.json` `typecheck:strict`、`src/types/project.ts`、`src/stores/{projects,ui,live}.ts` 等）：主 `tsconfig.json` 仍全仓渐进（`strict:false`，不影响 `build`/`typecheck`），新增 `tsconfig.strict.json` 在其上开满 `strict/noImplicitAny`、只作用于 `include` 白名单——「清干净一个文件 → 入白名单 → `typecheck:strict` 常绿」的提交前门禁。粒度定为**文件**而非模块（Vue 组件 import 闭包会扇出到共享基建，整模块入档一次牵出数百存量错）。已入档 **83 源文件**（含 Admin/Agent）——`src/types/**` + `src/utils/**` + `src/services/**` + 全部 stores（含 auth）+ 全部相关 composable（含 959 行拖拽引擎 usePhysicsDrag 67 错清零）+ **15 个 common 组件**（…/GlassBg/UploadConflictDialog/AvatarCropper/SegBar/NotificationBubble/TextViewer/FilePreviewModal/FloatPreviewWindow/ProfileModal/BaseModal）；**stores/composables/services/utils/types 底座 100% strict-clean，组件层已开动**。`projects.ts` 105 错、`filesCache` 46 错、`usePhysicsDrag` 67 错先后清零。新建 `Project`（绑定 OpenAPI `ProjectResponse` + 收紧 status/stages）、`FileMeta`（=`FileResponse` + 客户端增补字段交集）、`FolderMeta`（=`FolderResponse`）领域模型作单一类型来源，确立「api 边界一次性收紧 wire→紧类型」模式；Projects 组件 `PropType<any[]>` → `PropType<Project[]>`。接力顺序见 `docs/security/代码审查-GPT复审核实版-2026-07-10.md` §4。

## [0.17.0] - 2026-07-10 · QQ 自建 WebSocket 全面替换 botpy + 飞书流式/富媒体/引用识别 + 站内全局搜索 + 记忆画像·行为拆分 + IM 引用消息重构

> QQ 收发两侧改为自建 raw WebSocket/HTTP，彻底移除 botpy 依赖；飞书接入流式输出、图文/视频/转发入站与引用消息识别；新增咕咕站内 `global_search` 一次性跨类搜索；记忆系统拆成用户画像 / 行为模式两层并加阶段性状态门；IM 引用消息改为单独存储与展示，不再把 markdown 原文摊进正文；定时任务创建/保存不再阻塞 LLM、按需精简工具与上下文；前端统一卡片/按钮按压反馈并修复顶栏按钮阴影；思维面板设计 / 数据模型 / 实现方案三份草案冻结待开工。

### 修复

- **顶栏按钮悬停阴影与高度异常**（`frontend/src/layouts/DefaultLayout.vue`）：调整顶栏玻璃效果时把 `topbar` 撑高了，顺手又把「上传文件 / 新建项目」按钮的悬停阴影压没了；现已恢复原有高度节奏，并保留悬停亮起 + 按下下沉的手感。
- **IM 发文件日志打印真实文件名**（`worker.py`、`agent/adapters/{qq,wechat}.py`）：审计发现发文件的日志行直接打印真实文件名（可能带敏感信息，如“张三合同.pdf”），跟项目其余收发日志“只留长度/指纹，不留原文”的口径不一致；改成指纹。顺带把另外几处打印完整 API 响应体/原始 WS payload 的日志收紧成只打字段名。
- **微信引用消息时提示不准确**（`agent/adapters/wechat.py`）：实测确认不管引用咕咕的回复还是用户自己的文字，iLink 接口都只给消息 id/时间戳等元数据、不带原文，也没有反查接口——平台限制（官方 issue 也有人反馈过），占位文案统一改成「[微信暂不支持消息引用识别]」，不再用容易让人以为是 bug 的技术措辞。顺带补上 `ref_msg.title`（引用摘要）字段兜底，对照 openclaw-weixin 发布包源码确认存在，防御性覆盖其他引用场景。
- **微信引用图片下载不到**（`agent/adapters/wechat.py`）：引用/回复里带的图片没有 `media.full_url`，只有 `media.encrypt_query_param`，之前只认前者，导致引用图片一律因为“缺 full_url”被跳过；补上 `encrypt_query_param` 的 CDN 下载地址拼接（对照 QwenPaw 实现确认）。
- **IM 引用消息在网页上显示成一堆原始 markdown**（`agent/runner.py`、`agent/adapters/{feishu,qq}.py`、`app/models`、`app/api/v1/agent.py`、`components/common/GuguChat.vue`）：引用原文之前直接拼进用户消息正文一起存/一起显示，网页气泡是纯文本渲染，引用了一条带表格的历史回复就会把整段 markdown 源码原样摊平显示。改成 `quoted_text` 单独一列存、单独一个浅色预览条展示，完整内容仍然喂给模型。顺带修了微信 iLink 的 `quoted_text` 字段一直没被 `worker.py` 读取的问题。
- **咕咕聊天代码块复制按钮偶尔冒出巨大图标**（`components/common/viewers/TextViewer.vue`）：文件预览的 markdown 渲染器之前直接改写全站共享的 marked 单例，只要打开过一次文件预览，聊天代码块的复制按钮就会被顶替成没有样式约束的 SVG 图标版本；改成用独立 `Marked` 实例，不再污染共享配置。
- **飞书咕咕只发文件不说话时卡片是空的**（`agent/adapters/feishu.py`）：模型调发文件工具没配文字说明时，流式卡片正文之前会真的是空的，得追问“发了吗”才恢复正常；现在跟非流式渠道一样兜底一句“给你～”。
- **飞书引用咕咕自己的流式卡片回复时看不到真实内容**（`agent/adapters/feishu.py`）：先是拿到“请升级至最新版本客户端”占位文案，补参数后又变成“[空消息]”——根因是抽取逻辑没适配流式卡片的 schema 2.0 嵌套结构，两处都修了。

### 改进

- **反思不再把阶段性状态误存进稳定画像**（`agent/memory/reflection.py`）：带“最近 / 这周 / 目前”这类时效措辞的候选，以前会被当成身份画像写进 profile，现在拦下并回 daily；一键记忆维护同步加了把误入 profile 的阶段事件迁去 memory 的步骤（`app/api/v1/config.py`、`scripts/refresh_memory.py`）。
- **思维面板设计/数据模型/实现方案草案落地**（`docs/product/思维面板/`）：产品设计、schema（全局节点 + 画布视图 + 关系边，含引用代理节点、墓碑删除、乐观锁）与逐阶段逐文件的工程方案成套冻结，待开工。
- **前台设计规范补齐近期样式约定**（`docs/development/design.md`）：同步记录全局按压反馈、活玻璃圆角裁切、GuguChat 文件链接样式与日历周视图细节等最新 CSS 规则，避免设计文档与实际实现脱节。
- **卡片/按钮按压反馈统一**（`frontend/src/assets/styles/global.css`、`frontend/src/views/{Files,Schedules}/index.vue`、`frontend/src/views/Projects/components/{ProjectCard,ProjectModal,KanbanColumn}.vue`、`frontend/src/components/common/GuguChat.vue`）：补出统一的 `hover-card-fx` / `press-fx` 手感，文件卡、项目卡、聊天文件条、定时任务按钮和项目列新增按钮的悬停/按下反馈更一致；顺手修了项目编辑卡待办项长文本被单行截断的问题。
- **定时任务创建/保存不再等 LLM 分类调用**（`app/api/v1/scheduled_tasks.py`）：点创建/保存立即返回，工具组/上下文精简判断改成后台异步补丁，不影响前端动画和交互。
- **联网搜索工具组改名 `web_search`**（`agent/tools/search.py`、`agent/profiles/default.py`）：跟新增的站内 `global_search` 撞名太像，改名区分（实测存量定时任务无一命中旧组名，无需数据迁移）。
- **定时任务工具组名对不上就整体回退全量，不再悄悄裁没工具**（`agent/runner.py`、`agent/tools/base.py`）：`context_config.tool_groups` 里如果有 registry 不认识的组名（改名/拼写错误/枚举漂移），以前会静默丢弃那部分工具，现在改成整体不信这份精简结果、退回全量执行。
- **飞书流式回复卡片收尾改标题**（`agent/adapters/feishu.py`）：回复完成后把卡片标题从「咕咕思考中」改成「咕咕」，不再挂着思考中的标题。
- **QQ 彻底移除 botpy 依赖**（`agent/adapters/qq.py`、`requirements.txt`）：收发两侧全部改为自建 raw WebSocket/HTTP，不再需要 qq-botpy 包。
- **项目许可证改为 Apache-2.0**（`LICENSE`、`README.md`）：项目开源协议从 MIT 调整为 Apache License 2.0，并补齐许可证文件与前端包元数据。
- **咕咕聊天改用虚拟滚动**（`components/common/GuguChat.vue`）：长会话不再一次性渲染全部消息，打开更快、滚动更流畅。
- **记忆系统拆分为用户画像/行为模式两个文件**（`agent/memory/store.py`、`agent/memory/reflection.py`）：不再用一份文件混装稳定身份和行为习惯，各自判断标准更清晰、不共用不必要的置信度/衰减机制。详见 [DEVLOG.md](docs/DEVLOG.md) 2026-07-08 条目。
- **`/memory` `/forget` 命令适配 profile+pattern 拆分**（`agent/commands.py`）：`/memory` 分开展示「关于你」（画像）和「行为习惯」（模式），`/forget` 同时搜索两者。
- **`complete_json` 支持 temperature 参数**（`agent/memory/_llm.py`）：默认 0.3，稳定性要求高的调用方（如批量删除类）可传更低值。
- **Admin 数据总览排除新手引导教程项目**（`app/api/v1/admin_analytics.py`）：每个新用户注册都会播种一个引导项目，不计入项目相关统计指标。

### 新增

- **咕咕新增站内全局搜索工具**（`agent/tools/global_search.py`、`app/api/v1/search.py`）：一次性跨项目/文件/文件夹/日程/客户/对话搜索，复用顶栏全局搜索同一套查询逻辑，定位“东西在哪”比挨个调专用工具更快更全。
- **飞书支持图文消息/视频/转发卡片入站**（`agent/adapters/feishu.py`）：图文消息拼接段落文字并下载内嵌图片/视频，视频消息复用附件下载逻辑，转发的卡片消息抽取可读文字。
- **定时任务按需精简工具/上下文，省 token**（`agent/tools/scheduled_tasks.py`、`agent/runner.py`、`agent/context/builder.py`）：创建/修改任务时顺手判断这个任务用得上哪些工具组、要不要带项目/日历/文件/记忆，存下来执行时按需注入；判断不出来就用回全量，安全优先。详见 [DEVLOG.md](docs/DEVLOG.md) 2026-07-08 条目。
- **文件上传同名冲突支持覆盖/保留两者/跳过**（`views/Files/index.vue`、`Projects/components/ProjectModal.vue`）：上传前列出冲突文件，可选覆盖、保留两者或跳过。
- **`http_get` 按 Content-Type 自动提取正文**（`agent/tools/web.py`）：HTML/PDF 自动提取正文，不再把截断的原始响应喂给模型。详见 [DEVLOG.md](docs/DEVLOG.md) 2026-07-06 条目。
- **飞书 IM 支持流式输出**（`agent/runner.py`、`agent/adapters/feishu.py`）：新增 `run_stream` 逐字 yield token，飞书端实时 patch 卡片内容，体感速度与 web 端对齐。
- **微信 iLink 接入「正在输入」状态**（`agent/adapters/wechat.py`、`wechat_client.py`、`wechat_config_cache.py`、`wechat_typing.py`）：咕咕思考时在微信端显示“对方正在输入…”，缓解等待感。
- **个人设置支持自助注销账号**（`components/common/ProfileModal.vue`、`app/api/v1/auth.py`）：需输入密码二次确认，注销后账号与全部数据永久删除。
- **Admin 面板支持一键复核清理记忆**（`Admin/Agent/index.vue`、`app/api/v1/config.py`、`scripts/refresh_memory.py`）：一次预览同时算出该删的旧条目、该搬去用户画像的条目、可清理的遗留文件，确认后一并执行，不会重新判断一遍。
- **感知诊断面板新增「关系温度」当前值列表**（`Admin/Perception/index.vue`）：按温度降序列出各用户当前值。
- **感知诊断面板加「排除开发者」开关**（`Admin/Perception/index.vue`）：跟数据总览同款开关，一键排除开发者账号数据。
- **项目支持归档/查看已归档/取消归档**（`views/Projects/index.vue`）：网页端补齐入口，之前只有咕咕自己能归档。
- **IM 慢工具触发时先发一句进度声明**（`agent/tools/base.py`）：缓解飞书/QQ/微信这类非流式渠道调慢工具时的干等感。
- **浮动预览窗四角都能拖拽调整大小**（`components/common/FloatPreviewWindow.vue`）：之前只有右下角一个手柄能拉伸。
- **文件预览窗支持直接编辑文本/代码文件**（`components/common/viewers/TextViewer.vue`）：代码类文件改用 CodeMirror 6，直接编辑、自动保存。详见 [DEVLOG.md](docs/DEVLOG.md) 2026-07-07 条目。

### 修复

- **咕咕无法查看已归档项目**（`agent/tools/projects.py`）：`list_projects` 一直写死过滤掉已归档项目，问“归档的 XX 项目”也查不到，现在支持按 `archived` 参数查已归档一批。
- **看板已完成列玻璃质感跟另外两列不一致**（`Projects/components/{KanbanColumn,DoneColumn}.vue`、`Schedules/index.vue`）：已完成列一直是历史遗留的写死样式、连 `backdrop-filter` 都没有，改成跟另外两列一样接入全局 `.glass-card`，定时任务页大版面顺带一起统一。
- **IM/定时任务推送里混入模型过程性旁白**（`agent/runner.py`、`agent/context/builder.py`、`agent/skills/weather.md`）：多轮工具调用间的过渡话被原样拼进推送内容，现在只取最后一轮总结文本；顺带修了天气 skill 容易查出超大 JSON 被截断、逼模型反复重试的问题。详见 [DEVLOG.md](docs/DEVLOG.md) 2026-07-08 条目。
- **文件库改名输入框不支持中文输入法**（`views/Files/index.vue`）：敲回车上屏候选词会被误判成确认改名，已修复。
- **docx/xlsx/pptx 预览「转换失败 (500)」**（`app/api/v1/files.py`）：部署配置问题导致转换失败，已修复。详见 [DEVLOG.md](docs/DEVLOG.md) 2026-07-06 条目。
- **`http_get` 反复超时后咕咕答非所问**（`agent/prompts/skills.md`）：现在会如实告知连不上，不再用无关话搪塞。
- **弹窗叠在浮动窗口上打开时，淡入动画期间毛玻璃完全不模糊**（`components/common/BaseModal.vue`）：进场动画改为“玻璃 ramp”修复。详见 [DEVLOG.md](docs/DEVLOG.md) 2026-07-06 条目。
- **弹窗毛玻璃背景/阴影全局失真**（`components/common/BaseModal.vue`）：scoped CSS 没生效导致，改用 prop 传值修复。详见 [DEVLOG.md](docs/DEVLOG.md) 2026-07-06 条目。
- **定时任务生成的消息误报「IM 渠道未连」**（`agent/runner.py`）：现在跟直接对话一样读取真实连接状态。
- **浮动预览窗打开低分辨率图片先猜大窗口再骤缩**（`components/common/FloatPreviewWindow.vue`）：改为等真图加载完再定尺寸。
- **记忆 summary 快照里的相对时间没法换算**（`agent/memory/reflection.py`）：补充当前日期，涉及时间点换算成绝对日期。
- **头像存盘后缀从客户端文件名推导，粘贴图片时出错**（`app/api/v1/auth.py`）：改用真实文件类型判断后缀。
- **个人设置面板隐藏未生效的 QQ 群聊开关**（`components/common/ProfileModal.vue`）：功能还没接入其它平台，先隐藏。
- **清除记忆接口漏删部分记忆文件**（`app/api/v1/agent.py`）：改成直接清空整个 `.agent/` 目录，不再挨个列文件名，以后新增记忆文件不会再漏。
- **飞书流式输出全部 200770 幂等失败**（`agent/adapters/feishu.py`）：飞书 `streaming_update_text` 的 UUID 是幂等键，同 UUID 只生效一次，原代码整个流式会话复用同一 UUID 导致第二次及之后的 patch 全被拒绝，改为每次 patch 生成新 UUID。

## [0.16.1] - 2026-07-05 · 登录支持邮箱 + 项目优先级 + 记忆向量扩展 + 对话追问路由修复

> 登录新增邮箱通道；建项目支持一次性设优先级（`set_priority` 独立工具下线并入 `create_project`/`update_project`）；记忆向量检索接着 0.16.0 的地基往下补两块（facts 注入上限 40→100、memory.md 块级向量）；修复咕咕说“马上查”却没真的查、用户追问反被拦截的问题。

### 改进

- **登录支持用户名或邮箱**（`app/api/v1/auth.py`、`views/Login.vue`）：注册时已收邮箱（唯一约束）但登录一直只认用户名。改成 `username`/`email` 任一匹配（两字段均唯一，不会撞车），登录页文案同步更新，密码找回/注册流程不受影响。
- **建项目支持优先级，`set_priority` 独立工具下线**（`agent/tools/projects.py`、`app/core/events.py`）：`create_project`/`update_project` 直接接受 `priority` 参数一次建好，不用建完项目再单独调一次；`update_project` 本就是通用字段更新入口，单独为一个字段开工具意义不大，已删除，工具清单 59→58。
- **记忆向量检索扩展：facts 上限 40→100 + memory.md 块级向量**（`agent/memory/{store,compress,embedding}.py`、`api/v1/config.py`、`Admin/Agent/index.vue`）：facts 注入上限提到 100（超出才走相关性挑选）；memory.md 是唯一“全量注入无上限”的记忆层，超字数阈值且 embedding 启用时切块、按 cosine 挑相关块拼预算内并保原文顺序，未超阈值/无向量则整篇退回、零回归；compress 重写后自动重嵌变动块；重建按钮同步覆盖两处。默认关闭、增量自动嵌入，收益要真超阈值才兑现。详见 `docs/agent/11-记忆系统.md` §11。

### 修复

- **Intent Router 空闲时拦截“查到了吗”类追问 + 意图守卫漏判省略主语的承诺句**（`agent/router.py`、`agent/core.py`）：咕咕报错后回复「马上重新查一下」，用户追问「查到了吗」却只回了句寒暄、没真的去查。两处根因：`router.py` 的关键词短路不看忙闲、状态回 IDLE 时把追问拦成空话；`core.py` 的意图守卫只认“我+动词”开头，漏判“马上重新查一下”这类省略主语的变体。已修复，真实对话文本验证。

## [0.16.0] - 2026-07-04 · 记忆向量语义检索（可选自托管 embedding）+ 全项目安全审计与加固 + 感知反馈信号采集

> 记忆检索从词法（bigram）升级到可选的向量语义（默认关闭、随时可退回，支持自托管 Ollama）；对照认证授权 / 注入·SSRF·文件 / 密钥·配置·日志三个攻击面做了一轮完整安全审计并修复 SSRF 重定向绕过、全站无限流、邀请码注册竞态等；感知系统补上反馈信号采集 + 关系温度 + 时长锚点；IM 补飞书/微信消息引用识别。

### 安全

- **全项目安全审计 + 一批修复**（`app/core/ratelimit.py` 新增 + `agent/tools/{files,base}.py` + `app/api/v1/{auth,admin_auth,config}.py` + `app/main.py`；报告 [docs/security/安全审计报告-2026-07-03.md](docs/security/安全审计报告-2026-07-03.md)）：对认证授权/注入·SSRF·文件/密钥·配置·日志三个攻击面做了一轮完整审计，核心结论是应用层内核扎实，修复了 SSRF 重定向绕过、全站无限流、邀请码注册竞态等 9 项真实问题。详见 [DEVLOG.md](docs/DEVLOG.md) 2026-07-04 条目。
- **IM Bot 凭据补上静态加密**（`app/core/crypto.py` 新增 + 迁移 `20260702000002`）：`UserBot.app_secret`（飞书/QQ/微信机器人密钥）实际是明文落库，跟隐私政策承诺的“AES-256-GCM 加密存储”不符。新增 `EncryptedString` 类型让读写对业务代码透明加解密，迁移原地加密历史明文行，`app_id`（公开标识符）保持明文不影响绑定流程查询。
- **IM 收发日志脱敏**（新增 `agent/logsafe.py` + `agent/adapters/{qq,feishu,wechat}.py` + `worker.py`）：网关/worker 此前打印聊天原文（收到消息前 40 字符、回复全文不截断），跟项目已有的脱敏红线不一致。新增 `logsafe.fingerprint()`（md5 前 8 位，不可逆）替代原文打印，5 处日志点覆盖“收到没/是否重复处理”等排查场景。

### 改进

- **全站 TypeScript 转换收尾（51 个 `.vue` 文件补 `lang="ts"`）+ 顺带修复三处真实 bug**：67 个 `.vue` 文件里只有 14 个接了 `lang="ts"`，本次补齐剩余 51 个并清空暴露出的类型错误（196→0）。顺带抓出三处存量 bug：`ProjectModal.vue` 引用了从未声明的 `selectedProjectId`、`Privacy.vue` 两处反引号忘转义截断了模板字符串、`filesApi.update`/`copy` 多处传参用错命名风格。`npm run typecheck`/`build` 均验证通过。
- **通知气泡改回只能手动关闭**（`components/common/NotificationBubble.vue`）：0.15.2 把气泡改成打完字 5s 自动消失，实际用起来经常没看完就没了，撤回自动消失，只能点 ✕ 关；“只弹一次”语义不受影响。

### 新增

- **记忆向量语义检索（可选自托管 embedding，默认关闭）**（新 `agent/memory/embedding.py` + `store.py` + `Admin/Agent/index.vue` 配置 UI）：记忆检索从词法（bigram）升级到向量语义，facts 超注入上限时按语义相关性挑而非字面重叠。定位为共享 embedding 基建，走 OpenAI 兼容 `/embeddings`（支持自托管 Ollama），per-user 规模不需要向量数据库、Python 暴力 cosine 即可；默认关闭、全链路退回词法，对现有行为零副作用。设计见 `docs/agent/参考/咕咕改进方案-MAIBOT借鉴.md` 改进一。
- **飞书 / 微信支持消息引用识别，QQ 协议层做不到**（`agent/adapters/{feishu,wechat}.py`）：用户“引用/回复”某条历史消息时，之前咕咕感知不到“这句话针对哪条历史消息”。QQ 官方机器人协议层拿不到引用内容、判定不可行；飞书需要额外反查 API 且要处理卡片消息的嵌套结构；微信 iLink 直接内嵌了被引用消息全文，最省事。详见 [DEVLOG.md](docs/DEVLOG.md) 2026-07-04 条目。
- **反馈信号采集器 + 关系温度 + 时长锚点（感知系统 step2 采集侧）**（`memory/reflection.py` + 新 `memory/temperature.py` + `context/builder.py`）：学习闭环的燃料源从“仅用户显式纠正”加宽一个数量级——反思顺带判“用户这句怎么接上一轮”（确认夸赞/改写重问/顺着聊/无视跳开等枚举）；`temperature.py` 用 28 天滑动窗口聚合出关系温度供语气校准；`read_memory` 注入“记忆从 N 天前开始积累”的硬数字锚点，防模型编造“这几个月的观察”这类无据时间词。设计见 `docs/agent/proposals/反馈信号系统-设计.md`。
- **感知诊断面板：反馈信号分布 + 数据导出**（`api/v1/agent_perception.py`、`Admin/Perception/index.vue`）：配合反馈信号采集，面板加正/负向信号分布条，加“下载完整记录”按钮导出脱敏后的原始事件 JSON 供离线分析。
- **支持拖文件夹上传（保留目录结构）+ 统一三处上传逻辑**（新增 `composables/useFileUpload.ts`）：拖放此前只读扁平 `FileList`，拖文件夹进来会被当空文件静默失败；上传文件/文件库/项目编辑卡三处还各自维护一套并发策略不一致的实现。新 composable 用 `webkitGetAsEntry()` 递归展开文件夹结构、统一并发调度，三处收敛成同一份逻辑。

### 修复

- **咕咕悬浮球会挡住聊天窗**（`components/common/GuguChat.vue`）：`.ai-fab` 固定 `z-index:99999` 恒高于聊天窗，展开状态下会盖住聊天窗一角。改为动态 `fabZ`，聊天窗打开时球压到 `chatZ-1`。
- **拖拽克隆缩略图看不出模糊 + 聊天窗大小切换偶发闪烁**（`assets/styles/global.css`、`components/common/GuguChat.vue`）：图片缩略图区单独挂 `backdrop-filter` 让“背后模糊”透出来；`resizing` 状态改成监听真实 `transitionend` 而非硬编码定时器，掉帧时不再提前触发闪烁。
- **pointer 模式下松手指针原地不动、卡片悬浮态卡在“未悬停”**（`composables/usePhysicsDrag.ts`）：`_revealWithoutStaleHover` 是给已淘汰的原生拖拽设计的治标手法，文件卡/项目卡全转 pointer 模式后这手法反而帮倒忙，导致 `:hover` 卡死不刷新。pointer 模式下不再套用。
- **文件复制/剪切跨空间粘贴静默失败**（`app/api/v1/files.py`、`Files/index.vue`、`ProjectModal.vue`）：`copy_file`/`update_file` 此前无条件从源文件继承 `project_id`，项目文件复制到个人文件库表面成功、实际还留在原项目。改按调用方显式传入的 `project_id` 决定目标空间。
- **文件拖拽两处静默失效**（`composables/useFileDragDrop.ts`、`views/Files/index.vue`）：`data-folder-key` 混用带前缀字符串导致 `Number()` 转出 `NaN`、面包屑落点判定读到被提前清空的拖拽状态，两个独立 bug 都是“看起来有反应、实际没挪窝”。详见 [DEVLOG.md](docs/DEVLOG.md) 2026-07-03 条目。
- **项目编辑卡文件拖拽统一为 pointer 模式，抽取共享 composable**（新增 `composables/useFileDragDrop.ts`；`views/Files/index.vue`、`views/Projects/components/ProjectModal.vue`）：项目编辑卡此前仍是原生 HTML5 拖拽，跟文件库改造前一样有归位悬停跳变的风险。把拖拽编排抽成共享 composable，文件库和项目编辑卡都改为消费它，差异点（data 属性名、面包屑放置规则、落地后刷新策略）做成配置项。
- **文件卡拖拽改用 pointer 模式，根治归位悬停跳变**（`composables/usePhysicsDrag.ts`、`views/Files/index.vue`）：perf trace 定位根因——原生 HTML5 拖拽期间浏览器暂停 `mouseover`/`mouseout` 派发，抓起卡片时缓存的 `:hover=true` 直到 `dragend` 才刷新，导致归位揭示时 hover 高亮跳变。改用项目看板已验证的 pointer 模式（`setPointerCapture`）根治，不再在揭示时机上打补丁。
- **快速重新抓拖拽落地中的卡片会抓到隐形克隆**（`composables/usePhysicsDrag.ts`）：Chrome trace 定位——两次拖拽间隔（约 310ms）可能短于落地动画复位源卡 `display`/`opacity` 的耗时（420~580ms），此时重新抓取量到的尺寸是 0×0，克隆不可见。入口处强制先复位源卡再量尺寸。顺带定版拖拽克隆的白底/毛玻璃比例，详见 [docs/development/design.md](docs/development/design.md)。

## [0.15.2] - 2026-07-02 · 商用就绪安全加固（多用户隔离/删除确认门/全链路可观测/隐私合规）+ 窗口系统 + 后台运维面板

> 对照一份外部商用就绪评审逐条核实（[docs/security/商用就绪评审-核实版.md](docs/security/商用就绪评审-核实版.md)）后，把放量前四项必须项（P0-2 多用户隔离、P0-3 删除确认门、P0-4 可观测、P0-5 隐私合规）主体落地，并搭起后端首套自动化测试基础设施（此前是 0）；成本防护（原 P0-1）经产品阶段判断降级为 P2、量起来再做。另有窗口层级系统重构、附件回查、图片搜索、微信语音、后台数据面板拆页等功能更新。

### 新增

- **聊天附件可回查重发 + `list_files` 结果格式化指引**（`backend/agent/tools/files.py`、`agent/skills/file-ops.md`）：修复“把刚刚的图/QQ那张发我一下”这类模糊指代找不到原图的问题，根因是 `attach_id` 只在收到那一轮上下文里可见、翻篇即失忆。新增 `list_recent_attachments` 工具查暂存区未过期附件，`send_file` 支持按 `attach_id` 直接重发。
- **后台数据面板拆两页 + 新指标 + 开发者标记**（`api/v1/admin_analytics.py` + `users_admin.py` + `Admin/Analytics/{index.vue,Usage.vue,_shared.ts}` + `Users` + 迁移 `20260702000001`）：原“数据分析”单页太挤，按“生意好不好 / 用户怎么用”拆成**数据总览**（日活曲线、项目留存）与**使用分析**（新建项目曲线、会话深度分布、周活跃维度）。新增 `users.is_developer` 标记 + 两个数据页“排除开发者”全局开关，一键看真实用户数据。
- **图片搜索 `image_search` + `send_file` 支持网络图片**（`backend/agent/tools/search.py`、`tools/files.py`）：新增 `image_search` 工具走自建 SearXNG（免配额），`send_file` 加 `url` 参数支持下载网络图片（带 SSRF 防护）后暂存转发，网页和 IM 都能收到。新增独立技能文档 `agent/skills/web-search.md`。
- **微信支持语音消息**（`backend/agent/adapters/wechat.py`）：iLink 语音消息自带 ASR 转写在 `voice_item.text`，直接读转写文字注入对话即可，转写为空时给兜底提示、不静默丢消息。文本/图片/语音三平台（飞书/QQ/微信）至此全部打通。
- **窗口系统：点谁谁到最上层（工作环境式多窗口）**（新 `composables/windowz.ts` + `BaseModal.vue` + 16 个组件接入）：原来 BaseModal/通知气泡/GuguChat/预览窗四套 z-index 各自为政。统一为四带式 z 管理（遮罩带/窗口带 mousedown 置顶/悬浮球/压顶带），项目编辑卡、预览窗、聊天窗可自由叠放点谁谁上；BaseModal 遮罩与卡片拆成平级节点，背景模糊不再糊到其它窗口；ESC 只关最顶层。
- **多用户隔离下沉查询层 + 后端首套自动化测试（商用就绪 P0-2）**（`app/core/ownership.py` + `tests/` + 9 个 REST 路由文件）：此前隔离靠每处手写判断、属约定而非机制。新增 `get_owned()` 取行+归属校验一体（不存在/不是你的对外统一返回 None 防资源枚举），46 处裸查询全部收敛为统一调用，配套 pytest + 内存 SQLite 测试基建与静态守卫防新增裸查询。
- **删除确认门框架级强制（P0-3）**（`scripts/check_confirm_gate.py` + dispatch 绊线 + 9 测试）：`Tool.destructive` 此前只是文档性标记、确认门靠 handler 作者自觉。补两层机制：AST 静态守卫校验所有 destructive 工具源码必须引用 `needs_confirmation`，加 dispatch 运行时绊线兜底。
- **全链路 trace_id + 工具失败率/延迟运维指标（P0-4）**（`agent/trace.py` + `app/core/opsmetrics.py` + `api/v1/ops_admin.py`）：一条消息跨网关/worker 两进程此前日志无共同标识、只能时间戳对账。新增 ContextVar 全链路 trace（IM 网关生成 → 随 payload 入队 → worker 恢复），并补上工具失败率/延迟运维指标闭环。
- **账户注销全量清数据 + IM 侧记忆命令 + 三平台 ToS 合规记录（P0-5）**（`app/services/storage/__init__.py` + `api/v1/users_admin.py` + `worker.py` + `20-IM接入架构.md` §3.4）：隐私政策承诺“注销后永久删除”，但 `delete_user` 此前只做 DB 级联，AI 记忆/上传文件等存储层数据碰不到。新增 `StorageBackend.delete_prefix()`，注销按序清缩略图缓存/存储前缀/Redis/DB。`/memory` `/forget` 接入 IM 侧，飞书/QQ/微信用户同享隐私控制权。
- **后台运维监控页 + 安全事件计数 + Debug 全链路搜索 + 注销清除反馈**（`views/Admin/Ops/index.vue` + `app/core/opsmetrics.py` + `views/Admin/Debug/index.vue` + `views/Admin/Users/index.vue`）：把 P0-4/P0-5 攒下的数据接进后台界面——新增运维监控页（安全事件横幅+调用量/失败率/延迟）、Debug 日志按 `trace_id` 关键词搜索、删除用户后显示清除对象数的绿色横幅。

### 改进

- **毛玻璃三档统一收变量 + 拖拽克隆体毛玻璃**（`variables.css` + `global.css` + 12 个组件）：全站 blur 值此前散写多种数值。统一为三档并全走 CSS 变量（大面板/小弹窗/拖拽克隆，详见 [docs/development/design.md](docs/development/design.md)），拖拽克隆体新增毛玻璃背景，文件库/编辑卡/看板拖拽克隆全站一致。
- **后台刷新按钮全局统一 + 用户管理操作按钮横排**（`AdminApp.vue` + 12 个 Admin 页面）：所有页面刷新按钮统一为方形图标钮样式（抽成 Admin 全局共用），各页删除本地重复定义；用户管理操作列加宽并禁折行，修复加 DEV 按钮后被挤成竖排。

### 修复

- **浮动预览窗打开低分辨率图片先猜大窗口再骤缩**（`components/common/FloatPreviewWindow.vue`）：缩略图顶到尺寸上限时原图真实尺寸未知，此前套 4K 估算兜底，遇到实际是低分辨率图会先猜出超大窗口再骤缩。改为不猜，等真图加载完直接按正确尺寸定窗。
- **多附件误存**（`backend/app/core/chat_attach.py`、`agent/tools/files.py`）：QQ 连发 4 张图后一句“存到XX项目”实际只存了 1 个不相关的语音文件，根因是 `resolve_attach()` 兜底逻辑不分类型/渠道取最近暂存的一条。`stage` 新增 `platform` 字段按渠道收窄候选，有歧义时返回候选列表而非静默瞎猜；新增 `save_uploaded_file` 批量参数一次存多个。
- **项目编辑卡图片文件多选，文件名标签区未被选中暗色覆盖**（`views/Projects/components/ProjectModal.vue`）：`.fc-card.selected` 的选中覆盖层误写成只对无缩略图卡生效的选择器，导致有缩略图的图片卡选中时下方文件名区域不跟着变暗。对齐文件库正确实现。
- **通知气泡改为一次显示、自动消失，无需手动点关闭**（`components/common/NotificationBubble.vue`）：此前只有教程气泡打完字 5s 后自动消失，其它通知会一直停留、需手动点 ✕。现在所有气泡一视同仁，打完字 5s 后自动消失。
- **输入框中文候选词回车被误当提交**：中文输入法下敲回车确认候选词，各输入框此前没排除 IME 组合态，候选词还没选完就被误触发提交。新增全局自定义指令 `v-enter`（判据用标准 `event.isComposing`），全仓 20 处回车确认输入框统一迁移。
- **网关秒崩无限重启刷日志**（`backend/agent/adapters/gateway.py`）：`reconcile()` 发现子进程退出就立即重启、没有退避，凭据错误等必现问题会变成每 5s 重启一次的死循环。加指数退避：存活不到 5s 判定“秒崩”，退避 10s→20s→40s…封顶 5 分钟；正常跑了一阵子才挂的不退避、立即重启。
- **重命名输入框自适应宽度提为全局共用样式，补齐项目模板改名遗漏**（`assets/styles/global.css`、`views/Projects/components/{ProjectModal,NewProjectModal}.vue`、`views/Dashboard/components/FilePanel.vue`、`views/Files/index.vue`）：项目模板改名输入框此前用 `flex:1` 撑满整行，不像其它三处那样随文字自适应宽度，根因是自适应实现在多个文件里各自本地复制、新增时漏抄。提到 `global.css` 做唯一共享定义，统一类名。

## [0.15.1] - 2026-07-01 · 日历磨砂玻璃白带根治（GlassBg 活玻璃）+ 交互反馈打磨 + 视图切换图标修复

> 收尾 0.15.0 日历周视图后的一批体验修复：顶栏/日历工具栏磨砂玻璃在 hover 时闪“白带”根治（改用不依赖 backdrop-filter 的 `GlassBg` 活玻璃）；快速点击面板“变暗”修复；月/周/全天/日期头的 hover 与选中统一为淡入淡出 + 可叠加、点击不再闪现旧态；文件库/项目卡“网格·列表”切换图标被 flex 挤压变小修复。

### 修复

- **日历磨砂玻璃“白带”根治 + `GlassBg` 活玻璃组件**（`layouts/DefaultLayout.vue`、`views/Calendar/index.vue`、`components/common/GlassBg.vue`）：顶栏与日历工具栏在 hover 时下沿闪白带，改用不依赖 `backdrop-filter` 的 `<GlassBg>` 根治，并把日历各 hover/高光改为合成层友好的 opacity 叠层。详见 [DEVLOG.md](docs/DEVLOG.md) 2026-07-01 条目。
- **日历快速点击/切换面板“变暗”修复**：真因是 `.glass-card:hover` 的背景过渡在快速交互时掉帧、`cal-main` 背景朝基态淡回。中和 `cal-main:hover`，与基态一致、无可闪变化。
- **日历 hover/选中统一淡入淡出 + 叠加**（月/周/全天/日期头四处一致）：悬停与选中反馈改为 opacity 淡入淡出、可叠加（悬停已选中格 = 相加变深），并给全天区补上悬停高亮、日期头拆成选中/悬停两层。
- **日历点击选中不再“先变淡 / 闪现旧格”**：全天/日期头/月格的 mousedown 不再提前清空选区（只有真拖到别的天才进 range 选择），单击直接切到选中暗色；月视图多选后点单日不再闪现上一个单日格。
- **周视图交互优化 + 右键菜单精简**（`views/Calendar/index.vue`）：单击/拖选小时格改为只做格子选中，同一格二次单击才弹添加活动弹窗；顺带修复弹窗一闪而过的问题（`mouseup` 打开弹窗后紧跟的 `click` 被误判成点击外部随即关掉）。右键菜单按区域精简为“新建项目”/“新建活动”。
- **文件库 / 项目编辑卡“网格·列表”切换图标变小修复**（`views/Files/index.vue`、`views/Projects/components/ProjectModal.vue`）：工具栏拥挤时 `.view-toggle` 被 flex 挤压，带 `viewBox` 的 SVG 图标随之缩成 2~3px（首屏/从别页回来布局最紧时最明显）。给切换组 + 按钮 + 图标加 `flex-shrink: 0`。

## [0.15.0] - 2026-07-01 · 日历周视图 + 咕咕相处方式重构（反思驱动 stance）+ 前端 TS 迁移 + 定时推送进 IM 会话

> 日历新增周视图（时间轴，含全天/日期多日框选 + 右键新建项目/活动）；咕咕相处方式从“爱推进”重构为反思驱动的 stance 行为模块 + 感知误读案例收集器；前端搭起 TS 工具链并迁移 api/stores/composables/utils/Calendar（`src` 已无 `.js`）；定时推送/主动消息现在写进 IM 会话历史（用户回复能接上上下文）+ 加粗小标题渲染兜底。

### 新增

- **日历周视图（时间轴）**（`views/Calendar/index.vue`）：工具栏加“月/周”切换。周视图为时间轴布局，左侧 0–23 点刻度 + 周一~周日 7 列，有时间的活动按 `time/end_time` 摆成色块（重叠自动并排分栏），全天行显示跨天项目条。支持拖空白建活动、拖动活动块改日期/时间、拖上下边缘改起止时间。

- **周视图：全天/顶部日期多日框选 + 右键菜单**（`views/Calendar/index.vue`）：全天区与顶部日期格支持横向拖拽多选（复用月视图 rangeSelect/activeRange）；右键菜单按区域智能显隐——全天/日期区“新建项目”、小时区“新建活动”。日选择与时段选择互斥。

### 改进

- **默认问候接入感知：从“催人门卫”变“热络老友”**（`agent/greeting.py`）：原 prompt 明写“优先挑最近在推进的项目提”，一开口就催。系统性重做——项目/日程从必提清单降为可选话头且只问体验角度、读 per-user stance 定口吻、已完成项目和过去事件从上下文剔除不再查岗、结尾主动递一个轻话头。
- **咕咕相处方式重构：persona 纯人格 + 反思驱动 stance 选行为模块**（`prompts/persona.md` + `prompts/behaviors/*.md` + `agent/behaviors.py` + `memory/{store,reflection}.py` + `context/builder.py`）：解决“总爱把对话往推进项目上带、想闲聊时没闲聊感”。persona 瘦身为纯人格，相处行为抽成独立模块（`baseline`/`companion`/`execution`/`record`/`query`/`reflect` 等），模块选择从“正则猜本句”改为反思（异步 LLM）产出的 stance 驱动。详见 [docs/agent/10-感知系统.md](docs/agent/10-感知系统.md) §2.6。
- **错读需求案例收集器 + companion 松绑（感知系统续）**（`memory/reflection.py` + `prompts/reflection.md` + `behaviors/companion.md`）：反思检测到感知误读纠正时，吐脱敏的结构化诊断 `miss{read_as, actual, pattern}`（固定枚举、零泄漏），持久化进全局 md + admin 下载端点，后台 Perception 面板加“错读案例”预览栏，给后续“需求发现闭环”攒燃料。`companion` 松绑，区分真上心帮忙与生产力式硬推。详见 [docs/agent/10-感知系统.md](docs/agent/10-感知系统.md) §11。
- **前端引入 TypeScript 工具链 + api 层迁移（JS→TS 阶段 0+1，纯内部、无用户可见变化）**（`frontend/tsconfig.json` + `vite.config.js` + `services/api.ts` + `types/api.ts` + `package.json`）：为渐进式 JS→TS 迁移搭好地基——`tsconfig` 以 `strict:false` 起步只查新写的 TS，`npm run typecheck` 作类型门禁；`npm run gen:types` 用 `openapi-typescript` 从后端 OpenAPI 生成入库的类型文件，`services/api.js → api.ts` 泛型化。约定：新代码一律 TS，改到的 JS 顺带转、不主动批量重写。详见 [docs/product/前端-JS转TS迁移指南.md](docs/product/前端-JS转TS迁移指南.md)。
- **导航栏文字对比度提升**（`components/common/NavItem.vue` + `AppSidebar.vue`）：导航项默认文字 `rgba(30,32,40,.62)→.8`、hover `.82→.92`，分组标题 `#8a8fa8→#6e7289`，可读性更清晰（“即将上线”占位项仍保持淡、表示禁用）。
- **Calendar 视图迁移到 TypeScript**（`views/Calendar/index.vue` → `<script setup lang="ts">`）：JS→TS 迁移延续，vue-tsc 0 错。

### 修复

- **续聊（重开浏览器接续上次对话）时不再闪默认问候**（`components/common/GuguChat.vue`）：`animateGreeting` 在 `loadSession` 异步加载完替换消息之前就把问候占位打了出来，导致“续聊的旧对话”与“问候”同时出现。改为续聊时立刻清空问候占位。
- **周视图活动 409 冲突误用未定义的 `loadEvents()`**（`views/Calendar/index.vue`，TS 迁移时 vue-tsc 抓出的真 bug）：改为 `fetchEvents()`，原会在“活动已被他人修改”的刷新路径上运行时抛错。
- **定时推送/主动消息现在进 IM 会话历史**（`app/scheduled_tasks.py` + `agent/runner.py`）：之前定时任务走 `run_ephemeral` 直发 IM、推送从不进会话历史，用户回复时咕咕零上下文（发完新闻速览、用户回“4”不知道指什么）。改为投递成功后把推送 append 到该用户 IM 最近会话。
- **加粗小标题 `** 标题**`（`**` 后带空格）不渲染加粗**（`components/common/GuguChat.vue`）：模型有时把加粗写成 `** 标题**`，`**` 后带空格是无效 md、marked 原样输出。`renderMd` 前加 `fixLooseBold` 在代码块之外去掉成对 `**` 内侧紧邻空格。

## [0.14.3] - 2026-06-30 · 日历提醒完整体系 + 文件库 UX 打磨 + DeepSeek 思考可调 + 工具错误脱敏

> md 任务清单可交互、日历活动时间与提醒完整落地（phase 1–3）、工具错误脱敏纵深防御、DeepSeek 思考强度后台可调、文件库多选/拖拽体验对齐、日历已完成项目显示优化。

### 新增

- **md 文件预览任务勾选框可点 + 回存**（`api/v1/files.py` + `viewers/TextViewer.vue` + `services/api.js`）：md 预览里的 GFM 任务清单此前是只读禁用框，现在可直接点勾/取消、即时改文件并持久化。后端新增 `PUT /files/{fid}/content`，前端按文档顺序给每个框打 `data-task`、点击回存并失败回滚。仅 md + 真实文件 id 可交互（聊天附件保持只读）。
- **日历活动时间 + 提醒完整体系**（`models` + `alembic` + `events.py` + `scheduled_tasks.py` + `tools/calendar.py` + `Calendar/index.vue`）：三阶段落地——① 后端新增 `calendar_events.time` + `scheduled_tasks.event_id`（绑定到某活动的提醒），含迁移 `20260629000001`（**生产 pull 后需 `make migrate`**）；② 网页 UI 加时间输入、编辑面板内“提醒”区可直接建提醒；③ 咕咕新增 `add_event_reminder`/`list_event_reminders`/`remove_event_reminder` 工具，能像网页一样管理活动提醒。

### 安全

- **工具错误信息脱敏（防原始异常透传泄露）**（`agent/tools/base.py`）：在工具执行唯一咽喉 `registry.dispatch` 加 `sanitize_error()` 兜底，抹掉路径/UUID/DB 连接串/API key/traceback，一处覆盖全部工具。原始异常仍进服务端日志，排查不丢。详见 [docs/security/安全-工具错误信息脱敏.md](docs/security/安全-工具错误信息脱敏.md)。

### 改进

- **DeepSeek 思考强度（reasoning_effort）后台可调 + 缓存命中监控**（`config.py` + `agent_admin.py` + `agent/core.py` + `Admin/Agent/index.vue`）：后台“Agent 配置”新增 DeepSeek 思考强度调节控件，修复 create/update/activate 三处字段同步不一致导致“面板保存了却不生效”。并采集 `prompt_cache_hit_tokens`，openai 路缓存命中可观测。
- **DeepSeek 思考开关真正生效 + 反思走结构化输出**（`agent/llm_select.py` + `agent/core.py` + `agent/memory/_llm.py`）：新增 `supports_thinking_toggle`，把思考开关扩到 DeepSeek；记忆/反思 `complete_json` 对 DeepSeek 开结构化输出 + 关思考，避免推理挤占 `max_tokens` 截断大 JSON。

### 体验

- **文件库多选拖拽 UX 完善**（`usePhysicsDrag.js` + `Files/index.vue` + `ProjectModal.vue`）：文件夹与混合选中拖拽时出现折叠堆叠动画、混合拖拽 drop 同时移动文件夹和文件、文件夹 Shift 范围多选（修复无锚点时误导航 bug）、选中样式与拖拽克隆视觉统一。两个面板全局生效。
- **日历已完成项目显示优化**（`Calendar/index.vue` + `preferences.js` + `ProfileModal.vue`）：已完成项目不再延伸到截止日，改为显示到实际完成时间（`done_at`）。个人设置新增“已完成项目显示”开关，可在按完成日（默认）/按截止日间切换。

### 修复

- **中断生成不再误报“没有收到回复”**（`GuguChat.vue`）：`consumeStream` 捕获 `AbortError` 后返回 `aborted: true`，`send()` 检查该标志跳过兜底错误气泡。
- **日历月视图溢出格单日活动不显示**（`Calendar/index.vue`）：月视图首/末行溢出到上/下月的格子，其单日活动此前因 `extraEvents` 只按当月加载而匹配不到。新增 `spilloverEvents` 取上月 + 下月活动合并去重。

## [0.14.2] - 2026-06-29 · 防“说了没做”意图守卫（A-lite+B 的 B）+ mimo 深度思考可与多轮工具共存 + 反思走 json_object 结构化输出 + 个人设置 UI（重开接续 / 接入咕咕独立面板）

### 改进

- **意图守卫：治“说了要做却没动手”（咕咕“我去查一下”然后停住）**（`agent/core.py`）：回复循环里“自由文字+无工具=终止态”，模型随口宣告意图就触发结束。新增确定性守卫 `_announces_intent`，检测“我去/我来/这就…+ 查/搜/建/改”这类将来式宣告且本轮零工具，逼一轮当场调工具；问句/征询硬排除，只追一次不死循环。详见 [docs/agent/31-多步执行与防停顿.md](docs/agent/31-多步执行与防停顿.md)。
- **mimo 深度思考可与“多轮工具调用”共存 + 记忆/反思走结构化输出（json_object）**（`agent/core.py` + `agent/memory/_llm.py`）：mimo 文档硬性要求多轮 Function Call 必须把上一轮 `reasoning_content` 完整回传，否则 400，而 openai 路此前完全没读它，开思考时多步调工具就会 400。现在流式里捕获并在所有 assistant 回填点统一带回；记忆/反思对 mimo 开 `response_format=json_object` + 关思考，避免大 JSON 被推理挤到截断。仅 mimo 生效，其它厂商行为不变。
- **个人设置：加“重开浏览器接续上次对话”开关 + 接入咕咕独立成面板**（`ProfileModal.vue` + `GuguChat.vue`）：新增“重开浏览器接着上次 / 开新对话”开关（默认开新，会话 id 存 localStorage 跨浏览器留最近一段）；把“接入咕咕”（飞书/QQ/微信扫码连接）从“咕咕设置”面板拆出单独成一个 nav 面板。

## [0.14.1] - 2026-06-29 · prompt 缓存真正生效 + 独立语音识别模型 + 密码找回 + IM 发图/多图修复 + 缩略图/拖拽/定时等体验打磨

### 新增

- **密码找回（邮件重置链接）**（`api/v1/auth.py` + `ForgotPassword`/`ResetPassword` 页）：`POST /auth/forgot-password` 生成一次性 token 存 Redis（30 分钟 TTL）并发重置邮件，邮箱不存在/冷却中都返回同一句防枚举；`POST /auth/reset-password` 校验 token 后改密并删除。登录页加“忘记密码？”入口。
- **独立语音识别模型（与主模型解耦）**（`settings.voice` + `agent/voice.py`）：语音/音视频转写改用独立配置的 ASR 模型把音频转成文字再交主模型处理，主模型不再被强切 mimo（根治“主模型非 mimo 时媒体块被静默丢弃、语音被当文件”）。Admin“Agent 配置”加语音模型卡。
- **IM 连发多图聚合 + 微信图片接收**（`worker.py` + `agent/adapters/wechat.py`·`qq.py`）：QQ/微信“一张图一条消息”，连发的图+指令本是一次表达。worker 加输入防抖，静默 1s 才把缓冲里所有消息合并成一轮处理、只回一次；网关侧 ack 秒回加 10s 冷却。微信图片接入：下载 CDN 图片后 AES-128-ECB 解密，接上 QQ 同一链路。

### 改进

- **MiniMax/Anthropic prompt 缓存真正生效 + 多轮工具滚动缓存**（`agent/context/builder.py` + `agent/core.py`）：原先把整段 system 当一个 `cache_control` 块，但 system 末尾的“当前时刻”精确到分钟、加上每轮变的记忆/行为模块，整块每轮就 miss，缓存几乎白打。改为 system 拆成“稳定前缀┃动态后缀”两块，只缓存不变的稳定前缀（实测 ~12.5K 字）；并给多轮工具循环加滚动缓存断点。mimo 不支持缓存跳过、openai 通道 strip 掉标记。
- **skills.md 瘦身：situational 剧本抽成按需 skill**（`agent/skills/`）：把 `prompts/skills.md` 里三块针对性 how-to（项目规划、定时任务、接入 IM）抽成按需 `use_skill` 拉取的 skill，skills.md 只留主动触发+安全红线的短指针，常驻 prompt 省 ~600-1000 tokens。安全红线（真实性铁律、删除两步确认）仍常驻不拆。
- **文件操作 how-to 抽成按需 skill + 编辑后反馈“改了啥”**（`agent/skills/file-ops.md` + `agent/tools/files.py`）：继续 skills.md 瘦身，把文件操作 how-to 抽成按需 `use_skill 文件操作`。并让咕咕编辑文件后一句话反馈改了什么——`edit_file` 回执新增 `change` 摘要，不再只说“改好了”。
- **项目规划更克制**（`agent/skills/project-planning.md`）：推进项目时主动让状态跟上进展（规划完/开始动手就从“待开始”转“进行中”，全部做完先问确认再标“已完成”）；默认精简、别甩一面墙（阶段宜少、每段只列关键待办，详细按需展开）；待办本就可选；同类型项目尽量同色系。
- **实时刷新通用模板 + 定时面板补实时**（`composables/useLiveRefresh.js`）：抽出 `useLiveRefresh(资源, fn)` composable 作为“资源变更 → 刷新”的统一订阅入口，替代各处手写 `watch(rev.X, fn)`。并把定时任务做成 live 资源，咕咕在 web/IM 建/改/删都实时推到网页定时面板，不用手动刷新。

### 修复

- **“咕咕开小差了”——MiniMax 偶发流式解析崩**（`agent/core.py`）：MiniMax 偶尔返回空/异常的流式响应，导致 anthropic SDK 解析时 `IndexError`/`KeyError` 越界，而这俩不在可重试集、直接降级兜底。把它们纳入 `transient`，出第一个 token 前退避重试，重试用尽才降级。
- **重命名图片后没缩略图 + 文件库/项目卡滚动严重闪屏**（`composables/useThumbCache.js` + `useLazyThumb.js` + `views/Files/index.vue`）：批量重命名触发缩略图请求瞬时爆发，并发限流器被卡住/超时的请求占死，而懒加载指令单次尝试失败不重试，图永久空着导致滚动严重闪屏。三处修：`fetch` 加超时释放槽位、懒加载指令加有限重试、去掉常驻 `will-change`。
- **抓文件拖拽出现浏览器默认“小地球”favicon**（`composables/usePhysicsDrag.js` + `views/Files/index.vue` + `Projects/components/ProjectModal.vue`）：物理拖时先 `setDragImage(卡片)` 又设透明 ghost，部分浏览器只认第一次 setDragImage、源卡随后被隐藏导致拖影变空。改为走物理拖时不再设卡片为拖影，让离屏挂载的透明 ghost 当唯一拖影。
- **IM 发图咕咕“看不到 / 没回复”**（`agent/runner.py` + `sanitize.py` + `core/chat_attach.py` + `llm_select.py`）：三层真因——① 图片识别崩溃：变量覆盖导致 `voice.transcribe` 被误传字符串崩溃（凡喂图必崩），改名根治；② IM 路从未调 `sanitize_messages`，SDK 响应残留非标字段触发 MiniMax 严格校验 400，`run_collect` anthropic 路补上；③ vision 门控改用这轮真模型，去掉“带图强切 vision 模型”的硬切逻辑。
- **保存上传附件传项目名当 id 直接崩**（`tools/files.py`）：`_as_int`/`_i` 解析失败返回原字符串而非 None，导致非数字项目名流进整数主键查询直接崩溃。改成失败返 None，由上层干净报错让模型用 `list_projects` 拿 id 重试。
- **语音 ffmpeg 找不到（进程 PATH 收窄）**（`agent/voice.py`）：裸 `"ffmpeg"` 在 setsid/systemd 起的进程里 PATH 找不到，导致转码失败、语音识别不了。复用 `media_transcode._ffmpeg_bin()`（PATH 找不到时绝对路径兜底）。
- **网关把“嗯/好”等确认吞掉**（`agent/router.py`）：IM 网关原先用关键词把“嗯/好/谢谢”这类 ACK 短路回复或直接 drop，吃掉用户真实意图（如咕咕说“我去查”后用户回“好”被吞）。去掉这一类 ACK 短路，改交主模型据上下文回应；斜杠命令、忙时进度追问/取消等其它短路逻辑保留。
- **说要查却不查（只口头宣告不执行）**（`prompts/skills.md`）：“有没有 X 新闻 / 帮我查 Y”时咕咕回“我去查一下”就结束这轮，干等用户再问“查了吗”才动手。强化提示词：说了要查/要做就这一轮真发出工具调用。
- **要提醒却没真建定时任务（只口头答应 / 谎称已建）**（`prompts/skills.md`）：用户明说“中午提醒我修 bug”，咕咕回“好~12点提醒你”却没调 `create_scheduled_task`，甚至事后谎称“我新建了”。根因是旧指针对已明确的提醒请求也走“先确认一句”流程。改为明确要提醒的请求这一轮立刻建好，拿 success 再回话；红线绑死到话术，工具没成功前不许说“已设好提醒”。
- **一次性定时任务过期不自动清理**（`app/scheduled_tasks.py`）：正常触发的 `@once` 任务由 `execute_task` 即时删除，但停用/misfire 没触发的过期任务无人回收，会一直僵在面板里。`reconcile` 新增 GC，过点约 2 分钟后自动清理；`GET /scheduled-tasks` 读时也顺手清一遍，worker 滞后时面板也不留残留。
- **久置标签页切回来卡死约 1 秒**（`stores/live.js` + `stores/filesCache.js`）：标签页放后台久了 SSE 断开，切回前台重连时一次性 `bump` 全部 5 个资源 → filesCache / projects / calendar / sessions / clients 同时 refetch + 替换大数组 + 重渲染，挤在一两帧 → 卡主线程。改：重连补刷**错峰逐个 bump**（延后 300ms 起、每 250ms 一个），把这波刷新摊开、让出主线程（总量不变、不挤一帧）。（曾顺手给 filesCache 的 `rev.files` 加版本门控省刷新，但 `/files/version` GET 可能被缓存 → 拿旧版本号 → IM 存文件后项目卡片文件数不实时更新，已回退、保持无条件 refresh。）
- **`systemctl` 重启后端起不来、每次要手动 `pkill`**（`scripts/dev-restart.sh` + `DEPLOY.md`）：根因是 8000 端口同时被 systemd 与手动 uvicorn**两个主人**抢，`systemctl restart` 停不掉非 systemd 的那个 → 绑不上端口死循环。立“一台机 8000 只一个主人”铁律：生产给 `gugu-backend.service` 加 `ExecStartPre=-/usr/bin/fuser -k -n tcp 8000` 自愈腾端口（`systemctl restart` 再不用手动 pkill）；dev 机 systemd 保持 disabled、用新增的 `scripts/dev-restart.sh`（免 sudo、自带腾端口）一条命令重启 web/worker/gateway。
- **接入 IM 按钮漏微信**：咕咕给扫码绑定按钮时只发飞书 / QQ、漏了微信，现补齐微信。
- **拖到“已完成”没勾完待办**（`stores/projects.js`）：项目卡拖到已完成列时自动勾选所有阶段的全部待办——`moveProject` 进 done 分支原只推进 `currentStage` + `progress=100`、没勾 todo 也没把 stages 传后端。补：深拷贝 stages、未完成 todo 设 `done`+`autoCompleted`（快照原状态随 patch 存），与 `setStage` 同一约定，拖回进行中自动复原。
- **网页语音咕咕“听不到”（IM 正常）**（`core/chat_attach.py` + `agent/voice.py`）：两层卡点——① chat_attach 的 `native` 格式门控只放行 mp3/m4a/wav/ogg，**Chrome 录音是 webm**（`_recExt` fallback），不在白名单 → 媒体块根本不建、连 transcribe 都没调到（IM 语音在网关已转 mp3、是原生的，故畅通）。改：配了语音识别模型时音频/语音不再要求原生（`fmt_ok = native or (voice_ok and not is_video)`），交下游 ffmpeg 转。② 就算放行，Safari 的 `audio/mp4` 送到 mimo-v2.5-asr（只收 wav/mpeg/mp3）会 400 `Param Incorrect` → `voice.py` 转写前凡 mime 不在白名单的，用 **ffmpeg** 转 16k 单声道 wav 再送（输入走临时文件，mp4 的 moov 在尾部需可寻址）。现 Chrome/Safari 网页录音 + QQ/微信 amr 全覆盖。
- **邮件系统：配置“不保存”+ 发件人填名字崩**（`core/config.py` + `services/email.py`）：① `apply_override` 的“顶层字段”兜底循环排除集漏了 `smtp`、`voice` → 这两段先被各自处理块构造成对象、又被原始 dict 覆盖回 → `settings.smtp/voice` 变 dict、后台读出当空配置（看着像没保存）、发信用空配置发不出。补进排除集即根治。② 后台“发件人”常被填成显示名（如“咕咕”）而非邮箱，旧逻辑直接当地址塞进 From → 信封发件人 `<咕咕>` → smtplib `MAIL FROM` 按 ASCII 编码崩。`_resolve_from`：含 `@` 才当地址，否则当显示名、地址退回登录账号；中文主题 / 发件名走 `EmailMessage` 自动 RFC2047 编码。
- **网页语音发出后先显示成文件卡、刷新才变语音条**（`GuguChat.vue`）：`send()` 拼乐观用户气泡时 `files.map` 漏了附件的 `kind` / `duration`，而语音条靠 `f.kind==='voice'` 判定 → 补上即解。
- **语音 API Key 看着“没保存”**（`stores/config.js` + Admin/Agent）：key 实际存住了，但后端脱敏成 `****`、前端又清空显示 → 字段永远空、看着像没存。`config` store 记录后端是否已有 key（`secretSet.voiceApiKey`），面板据此显示“· 已配置 ✓”+ 动态占位。
- **后台页滚动闪动**（`layouts/AdminLayout.vue`）：`.admin-main` 既是 100vh 滚动容器又用了 `background-attachment: fixed`，渐变被钉在视口、滚动时每帧重绘整块导致闪动。去掉该属性（元素本身就是视口高的滚动容器，默认 `scroll` 已让背景相对自身固定，视觉一致且无重绘），所有后台页共用此布局。
- **录音条与按钮没对齐**（`GuguChat.vue`）：`.rec-bar` 没设高度、靠 padding 撑出约 22px，比 28px 按钮矮，底对齐时内容偏低。设成与按钮等高（28 / 放大态 32）、内容居中。

## [0.14.0] - 2026-06-29 · 感知系统（遥测/行为模块/解读先验）+ 记忆 2b（结构化 facts/事件总线/控制命令）

> 本版两根主线：① 给决策环最上游的“感知”装上**可观测 + 可 per-user 成长**的体系——A+B 感知遥测 + 误判捕获 + Admin 诊断面板 / 情境行为模块库 / per-user 解读先验 lens，**观测与学习全在异步反思里、零聊天延迟**；② 记忆补齐 **Phase 2b**——facts 升级为带置信/重要度/时间衰减的结构化 `facts.json`、反思增量化、事件总线、`/memory`·`/forget` 控制命令。外加 IM 跨 session 续接、会话一句话总结、在线/离线状态、一轮时区显示统一。

### 感知系统 P0–P2（新子系统，详见 [docs/agent/10-感知系统.md](docs/agent/10-感知系统.md)）

把“感知用户要什么”从隐式变显式、可观测、可学，全程不给聊天热路径加 LLM 跳。

- **P0 · A+B 感知遥测 + 误判捕获**（`memory/reflection.py`）：反思多吐 `perception`（intent/ambiguity/emotion）打日志 + 推 Redis；Admin“感知诊断”面板按活跃用户宏平均聚合误判率/意图分布，阈值可调。误判捕获从“正则关键词”升级为反思 LLM 顺带判定 `correction:{is_correction, kind}`，区分“感知误读”与“数据执行错”，判定原则钉死“谁错了”（只认咕咕自己理解错，用户自认错/第三方错/外部信息源错均不算）。
- **P1 · 行为模块库**（`agent/behaviors.py` + `prompts/behaviors/`）：从 persona 抽出三个情境策略模块（`emotion-first`/`stuck-first`/`decision-explore`），由本句线索软点亮、零前置 LLM，情绪在场优先接情绪不叠加任务型模块。
- **P2 · per-user 解读先验 lens**（`agent/memory/lens.py` + `.agent/lens.json`）：第 5 类记忆“怎么读懂这个用户”的偏置规则，事件驱动吃反思 `lens_hint`，防过拟合双闸（候选须复现 2 次才提拔），confidence 带半衰期衰减。

### 记忆系统：结构化 facts（2b）+ 增量化 + 时间衰减 + 事件总线 + 控制命令

- **反思跳过的修正：确认轮带动作也反思**（`memory/reflection.py` `schedule`）：原本“嗯/好的”这类纯应答词整轮跳过反思，但若这轮咕咕真用了工具（如“要建项目吗？”→“嗯”→真建了），现在即便用户只回“嗯”也反思，记下这轮做了啥。判据是本轮有没有动作而非消息长短。
- **facts 结构化（2b）**（`memory/store.py` `facts.json`）：facts 从 markdown 行升级为结构化条目，带 `kind`（observed/inferred）/`conf`/`imp`/`ts`。observed 不衰减，inferred 按半衰期 45 天淡出，旧数据自动迁移。
- **反思增量化（2b · delta）**（`memory/reflection.py`）：反思只吐增删、不再回显整份 facts，根治“facts 一多 → 回显超 `max_tokens` → 截断解析失败 → 老用户反思全废”的隐蔽坑。
- **事件总线（2b）**（`agent/events/bus.py` + `types.py`）：轻量异步发布/订阅，反思/`remember`/`/forget` 在 facts 变更后 `publish`，成就/分析等下游以后挂 listener 即可。
- **记忆控制命令（2b）**（`agent/commands.py`）：聊天里直接打 `/memory` 看咕咕记得哪些事、`/forget <内容>` 忘掉一条 fact，确定性短路、零 LLM、不计精力。
- **summary 时间衰减**（`agent/decay.py` + `store`）：summary 按半衰期 5 天权重换话术档（新鲜直接给/半旧标“约 N 天前”/过时标“多半过时”），过期状态不被当成近况。

### 跨 session 续接修复（IM“没续上之前的聊天”）

IM 会话是 12h 滑动 TTL，过期会起新空会话，咕咕丢掉上一条上下文续不上。三处一并修：

- **`read_conversation` 取最近而非最旧**（`tools/conversations.py`）：原逻辑升序+limit 返回的是最旧 N 条，改 DESC 取完再正序。
- **IM 新会话“续接桥”**（`runner._im_continuity_bridge`）：新会话开场注入上一条对话的一句话总结指针；用户这句带“继续/刚刚/上次”等续接词时，直接把上一条尾部几轮塞进上下文。超 48h 不注入。
- **默认问候优先最近项目**（`greeting.py`）：上下文里“最近在推进的项目”提到最前，治“记忆里聊过的旧项目被当成『最近在忙』”。

### 新增：会话一句话总结（`conversation_sessions.summary`）

每个会话存一句“这段聊了啥”，供跨 session 查找 + 续接桥指针。后台 fire-and-forget 生成（新会话出一版、之后每 ~6 条刷新），不计精力；`search_conversations` 列表/搜索带上。新增 `summary` 列 + 迁移 `20260628000001`。

### GuguChat 在线 / 离线状态

未接入任何 IM（微信/QQ/飞书）时状态显示“离线”（原硬编码恒“在线”），点击展开大窗并摊开 IM 抽屉露出“扫码连接”，引导接入。

### 修复 / 其它

- **时区显示统一**：聊天气泡与后台各面板时间偏 8 小时修复，新增 `app/core/tz.py` 统一时区处理，消除各模块散落的硬编码 `timedelta(hours=8)`。
- **服务状态脱敏**：隐藏 PID / 主机名 / 网关所属用户名，定时任务列表只显示数量。

## [0.13.2] - 2026-06-28 · 微信接入 + 记忆四层 + 音视频·语音 + 精力修复 + 体验打磨

> 本版核心：新增**微信接入**（个人微信官方 iLink Bot，扫码自连，模式同飞书/QQ）；记忆补到**四层**（facts / daily / memory / **summary 当前状态快照**）；咕咕能**听 / 看音视频**（mimo 多模态 + IM 语音转码）、语音做成可播放**语音条 + 30 天存储**；修了一批 **Agent 可靠性**问题（联网不虚构 / 交叉验证、未来任务主动确认设定时、IM“确认用的嗯”被吞、用 QQ 聊却说没绑定）；**精力配额**修了“100% 仍拦不住”（封顶截断 + IM 漏判）与时区（UTC→CST）；外加拖拽实时让位、文件按状态分组、决策轨迹脱敏、DAU→WAU 等体验与后台打磨。

### 接入微信（个人微信 · 官方 iLink Bot）

咕咕可接入个人微信：走微信官方 iLink Bot API（扫码授权 `bot_token` → long-poll 收 + HTTP send 发），非逆向、无封号风险，模式同飞书/QQ 的 BYO 扫码自动连接。新增 `adapters/wechat.py`/`wechat_client.py` 网关+客户端、`api/v1/wechat_connect.py` 扫码连接端点、`ProfileModal` 微信扫码入口。MVP 限文本（图片/语音后补）。

### 记忆新增 summary.md（当前状态快照“用户现在在做什么”）

记忆从三层补到四层：facts（稳定身份）/ daily（流水）/ memory（长期）之外，加 `summary.md`——一段“用户此刻在忙什么”的快照。反思调用输出扩成 `{facts,daily,summary}`，基于原快照增量演进；作为“## TA 最近的状态”注入系统提示记忆块顶部，`greeting.py` 默认问候也优先参考它。

### mimo 音 / 视频理解适配（含模型池路由修复）

让咕咕能真正“听/看”用户发的音视频（mimo 的 OpenAI 扩展块 `input_audio`/`video_url`）：音视频附件 base64 随消息喂给 mimo；QQ 语音（SILK/`pilk` 解码）等经 `ffmpeg` 转码；修复带音视频消息被模型池路由到非 mimo 模型导致媒体块被静默丢弃的问题（改为强制切到 active mimo 模型）。

### 语音消息做成“语音条”+ 30 天独立存储 + “让我听听”语气

QQ 语音/网页录音不再当文件卡，做成可播放的语音条（`GuguChat.vue`）。语音走 `stage_voice()` 独立 `.voice/` 目录留存 30 天（普通附件仍 6h）；语音分支提示词改成“直接听内容并回应，别问要不要存”；补上飞书语音接入（此前 `audio` 类型被直接丢弃）。

### 红线：不虚构联网信息（交叉验证）+ 未来任务主动确认设定时

- **不虚构联网/实时信息**（`policy.md`）：联网查到什么说什么，绝不在搜索结果之外脑补/外推（尤其赛程/比分/日期/价格），关键事实交叉验证。治咕咕给 F1 赛果时凭单一来源瞎编。
- **未来要到点执行的活 = 定时任务**（`skills.md`）：用户提“明天/X 点/每天 做某事”时先主动确认要不要设定时任务，认可才 `create_scheduled_task`；铁规则“没真建成就别口头答应”。

### 咕咕行为：问候口吻 + 建项目当规划伙伴

- **默认问候据“上次互动”定口吻**（`agent/greeting.py`）：生成问候前查最近一条对话消息的时间，几小时内/今天/昨天绝不说“好久不见”；确实隔了多天才用久别重逢语气。修“刚聊过还说好久不见”的出戏。
- **建项目当规划伙伴，别套模板**（`prompts/skills.md`）：建项目时按项目真实流程拟贴合的阶段和待办，别一律默认“计划/执行/交付”模板。
- **多天/多任务的事倾向做成项目**（`prompts/skills.md`）：旅游/办展/装修/搬家这类倾向做成项目而非只记日历事件。
- **保存/创建文档 ≠ 把文件发给用户**（`prompts/skills.md` + `send_file` 工具描述）：创建文档后一句话告诉用户存到哪个目录，绝不主动 `send_file`，只有用户明确要才发。

### 日历提醒：要提醒就建一次性定时任务（治“空口承诺提醒”）

日历事件本身不会主动提醒，咕咕却常按常识空口承诺“会提前 X 分钟通知”而不真设。`skills.md` 加规则：要提醒必须 `create_event` 后再 `create_scheduled_task` 建一次性提醒，并加铁规则“没真建成就别说会提醒”。

### 修：用户正用 QQ 聊天，咕咕却说“QQ 没绑定、扫码连”

用户在 QQ 上跟咕咕说“QQ 通知我”，咕咕却回“QQ 还没绑定，扫一下连上”，因为系统提示从不注入“当前来源平台/已连 IM 渠道”。系统提示加“## 当前对话来源/通知渠道”块（`builder._source_block`），当前来源平台强制标记已连；`create_scheduled_task` 工具描述同步订正。

### 修：IM 路由把“确认用的嗯”当闲聊吞掉

咕咕问“要删吗/要建项目吗”后，用户回“嗯”确认，却被 Intent Router 当成闲聊短路吞掉，确认永远丢失，根因是路由不知道“咕咕刚问了问题”。新增“等回话”标志（咕咕回复以问句/确认收尾时置 Redis 标记，20min TTL），路由放行时优先判断这轮是否在回答上一轮的提问。

### 修：精力 100% 仍拦不住对话（封顶截断到 0 + IM 漏判）

精力满了却还能继续聊，三处根因一并修：`cap_usage` 按比例缩被 `int()` 截断到 0 导致用量永远填不满上限、硬拦永不触发（改为精确填满剩余额度）；IM/定时任务路径根本没接硬拦（抽出 `quota.is_exhausted` 统一判定）；网页原为 UTC 窗口内联判定，改走同一函数统一口径。

### 修：精力配额与 DAU 统计时区错误（UTC → CST）

- **精力 6h 窗口**（`agent/quota.py`）：`six_h_window_start` 原按 UTC 整点切割（北京 08/14/20/02 点重置），改为 CST 整点（00/06/12/18）。
- **DAU 改为“登录即算”+ CST 今日 0 点**（`admin_analytics.py` / `auth.py` / `models`）：原 DAU 按 `AgentUsage` 统计（须发消息才算）且用 UTC 午夜。改为 `User.last_active_at`，新增字段 + migration `20260627000002`。

### 待办/阶段拖拽升级为实时让位（去动画 + 克隆无底框）

待办与阶段拖拽从 HTML5 drag 升级为指针驱动，拖动时其他元素实时同步让位（不再等落下才重排），待办可跨阶段拖动；去掉让位过渡动画杜绝抖动。`ProjectCard.vue`/`ProjectModal.vue`/`Schedules/index.vue`。

### 项目待办：拖拽排序

项目卡待办弹窗 + 项目编辑卡阶段待办，每条左侧加拖拽手柄，原生 HTML5 drag 重排落库。手柄独立于输入框，点字照常编辑、拖手柄才排序。`ProjectCard.vue`/`ProjectModal.vue`。

### 文件库：项目文件按状态分组（已完成按完成日期归档）

文件库“项目文件”从按 startDate 年/月归档所有项目，改为先按项目状态分组（待开始/进行中/已完成），已完成项目按完成日期归档为年/月/项目，三态文件夹配状态色+图标。纯前端 `Files/index.vue`。

### 日历：已完成项目统一淡化

日历各处（月视图 chip、跨天项目条、当天日程等）的已完成项目统一加 `cal-done` 淡化，退到背景不抢眼，只淡化项目、用户活动事件不受影响。`Calendar/index.vue`。

### 深夜对话时间语境（0–4 点以日出为一天的分界）

凌晨 0–4 点时，`builder.py` 在注入的当前时刻后附加提示：以日出为一天的分界，让咕咕正确理解深夜说“明天”的语义。

### 关闭气泡通知自动标记导航栏已读

通知同时推送导航栏和气泡时，关闭气泡（点 ✕ 或被新气泡顶替）即调 `uiStore.markRead(notifId)` 标记已读。纯 bubble-only 通知（无后端 id）不受影响。

### 聊天内扫码绑定 IM：咕咕直接给按钮

- **问“怎么加 IM”→ 咕咕给可点的扫码按钮**（`prompts/skills.md` + `GuguChat.vue`）：用户问“怎么绑定飞书/QQ”时咕咕输出动作链接当按钮，前端渲染成胶囊按钮，聊天上弹小窗显示二维码，扫码成功自动绑定。复用现有 connect 的 start/poll，后端零改动。

### 前端发版门：新版本自动清过期客户端状态

- **客户端状态版本门**（`utils/clientVersionGate.js` + `main.js`/`admin.js` + `vite(.admin).config.js`）：构建版本号变化时应用启动前清掉 localStorage/sessionStorage（保留登录态与无害偏好），修“发版后旧 localStorage 残留、新代码走旧逻辑”。
- 配套（运维侧，需在 1Panel/nginx 配）：`index.html` 发 `no-cache`、`/assets`（带哈希）长缓存，确保新 JS 真加载、版本门跑到最新那套。

### 登录页底部加备案号与署名

登录页底部绝对定位一行小字：「Created by Claude with love · 苏ICP备2026042185号」，备案号链接工信部查询页。

### 隐私：决策轨迹脱敏（数据最小化）

后台“决策轨迹”原本能看任意用户会话的完整对话原文+工具内容+文件，改为脱敏保留：只暴露决策结构不暴露用户内容。对话正文只给字数、工具结果只留成/败、文件名打码留扩展名、会话标题改“会话 #id”并禁用按标题搜索；`agent.traj` 日志同口径脱敏。仍保留每轮调了哪些工具、落到哪个 id、token、轮次的排查能力。

### 后台分析：DAU 改 WAU，纳入 IM 活跃

活跃指标从“今日活跃（DAU）”改为“周活跃（WAU）”：过去 7 天对话过（网页+IM 都记）∪ 登录过网页，按 user_id 去重。修原 DAU 只看 `last_active_at`、漏掉纯用 IM 不登网页用户的问题。

### 后台 / 数据

- **记录用户 `last_active_at` + 后台活跃统计**（`models` / `auth` / `admin_analytics` + 迁移 `20260627000002`）：User 加 `last_active_at` 列，用户活动时按 1 小时节流更新，后台基于它统计活跃用户。

### 修：delete_project 工具 ImportError 导致 agent 删项目必失败

agent 工具层 `_delete_project` 还在导入已被移除的函数（“删项目改为连文件软删”时清理不彻底），导致任何 agent 删项目请求都以 ImportError 崩溃。改为与 API 端一致：先软删文件再删除项目。

### 其它修复

- **阶段拖拽重排没把待办带走**（`ProjectModal.vue` `commitStageDrag`）：拖拽落下时原本只重排了 `label` 数组，`todos`/`key` 留在原地，表现为“只改了阶段名，待办没跟走”。改成整个阶段对象一起搬。
- **已完成项目取消前面阶段的待办没退出已完成**（`ProjectModal.vue` `saveTodos`）：完成判据只看当前（最后）阶段进度，取消前面阶段的待办时项目仍赖在“已完成”。改成所有阶段全部待办都勾选才算完成。
- **新用户首登弹历史广播、撞新手引导**（`notifications.py` `_visible`）：新用户没补弹记录导致首登必弹一条旧广播气泡、和新手引导欢迎气泡撞车。加“只看注册之后产生的通知”闸。
- **IM 前置路由把话题误当成催咕咕 + 空闲催促答非所问**（`agent/router.py`）：情绪/催词原本子串匹配，“法拉利怎么这么慢”含“怎么这么慢”就被误判成催咕咕而短路，改成句首锚定；催促原本空闲时也短路回复，改成只在咕咕真在忙时才拦，空闲催促交主 Agent 正常回应。

## [0.13.1] - 2026-06-27 · 新手引导系统 + 精力配额硬拦 + 默认问候咕咕生成 + 逐字流式统一

> 本版核心：新增**独立新手引导子系统**（注册播种“活的示例项目”+ claim-once 欢迎/情境/回头看气泡，全静态文案、不依赖 agent）；精力（Token 配额）从“软降级”改为**耗尽硬拦 + 满额封顶/冻结**（精力条不越 100%、满额不污染周精力）；对话默认问候改为**咕咕轻量生成**（带记忆、不计精力、打字机入场）；“咕咕逐字说话”的系统侧文案统一走 `genstream.typed_stream` 流式；外加通知气泡文字/调性打磨、删项目连文件删与弹窗 / UI 细节。

### 精力系统：耗尽硬拦 + 满额冻结 + 逐字流式提示

精力（Token 配额）从“软降级”改为“硬拦”，新增满额冻结与全局逐字流式。详见 [docs/agent/12-精力系统.md](docs/agent/12-精力系统.md)。

- **耗尽硬拦**（`web.py` / `profiles/base.py`）：6h/周配额用尽后不再软降级，改为直接回一句“咕咕累了，休息会儿再来～”并 return，聊天/查询一律不放行。
- **封顶 + 满额冻结记账**（新增 `agent/quota.py` `cap_usage`）：记账前按 6h 剩余额度封顶本轮用量，精力条最多 100% 不越线；6h 已满则本轮不写 `AgentUsage`，web 与 runner（IM/定时任务）两处记账都接。
- **空回复兜底覆盖全模型**（`core.py`）：原空气泡兜底只 gate 在 `is_mimo`，去掉该门，任何模型空正文都兜。
- **逐字流式统一**（新增 `genstream.typed_stream` 通用件）：系统侧成段文案统一改走逐字推送，与正常回复同款动画。

### 对话框默认问候改为咕咕生成（轻量直连 + 打字机动画，不计精力）

打开对话框时那句默认问候，从写死的固定文案改成咕咕在进入全新对话时生成一句，带点记忆、像熟人开口。详见 [docs/agent/proposals/对话默认问候-生成方案.md](docs/agent/proposals/对话默认问候-生成方案.md)。

- **后端轻量生成**（`agent/greeting.py` + `GET /agent/greeting`）：组装记忆上下文后轻量 LLM 直连生成，不走 agent 循环、不计入精力/配额。
- **只在进入“全新对话”时生成**（`useGreeting.js` + `GuguChat.vue`）：`GuguChat` 挂载时据 `SESSION_KEY` 判断，有可恢复会话不生成，无则才后台预取。
- **打开对话框时打字机动画显示**（`GuguChat.vue`）：默认问候改为占位空消息，打开时逐字冒出，与咕咕回复同源。
- **问候纳入对话**（`GuguChat.vue` + `web.py`）：用户回复问候时把已显示的问候随首条消息发给后端，并注入 system prompt 作为“对话开场”（不能只靠前导 assistant 历史，会被 `sanitize_messages` 剥掉），否则模型会把用户对问候的回复当成“对话刚开始”又重新打招呼。
- **兜底池**（`useGreeting.js`）：生成失败时从 5 条静态兜底随机取一条，同样走打字机动画。

### 通知气泡文字统一 + 调性放宽到“个人成长”

- **通知气泡文字对齐 GuguChat 小窗正文**：所有通知气泡正文从 12px/次要色改为与聊天一致的 13px/主色，抽出全局 CSS 变量共用。
- **5s 自动消失收窄为仅教程气泡**（`NotificationBubble.vue`）：只作用于新手引导气泡，IM/后台广播等其它通知恢复留到手动关。
- **调性放宽**（`persona.md` + 文档）：从“面向创作者”放宽到“陪伴个人成长”，面向任何有目标要推进的人。
- **自我介绍不报功能菜单**（`persona.md`）：被问“你能做什么”时别像念说明书罗列功能清单，用一两句像朋友那样说清是谁。

### 新手引导 Phase 3：回头看（完成第 5 个项目）

完成第 5 个项目时咕咕回头看一眼引导项目当初的样子（claim-once 只一次）。至此新手引导 Phase 1/2/3 全部落地。

### 新手引导 Phase 2：情境气泡（7 个“第一次”钩子）

各界面第一次操作时咕咕缓一拍冒一句轻提示——claim-once 在后端，只弹一次、跨设备/重登有效。7 个钩子覆盖文件库/日历/定时任务/阶段推进/新建项目/IM 绑定。顺带修复：新建项目阶段默认值排除播种的教程项目，否则教程模板会污染第一个真实项目。

### 新手引导 Phase 1：注册播种 + 欢迎/引导气泡 + 高亮（独立子系统 `backend/onboarding/`）

新用户首次进来不再是空房间——咕咕提前布置好一个“活的示例项目”并主动打招呼。独立子系统、不依赖 agent，文案全静态随机、不过 LLM。详见 [docs/agent/proposals/新手引导-实现方案.md](docs/agent/proposals/新手引导-实现方案.md)。

- **注册播种**（`onboarding/seed.py`）：建引导项目（三阶段带待办）+ 2 个 markdown 欢迎文件 + 日历活动“和咕咕的第一天”，幂等、一账号一次。
- **自有数据 + claim-once**（`onboarding/models.py` `OnboardingState`）：一用户一行 JSON 状态，各气泡首次 claim 返回随机文案，之后返空，天然只触发一次、跨设备有效。
- **欢迎/引导气泡 + 高亮**（`useOnboarding.js`）：进应用弹欢迎、引导并高亮引导项目卡。
- **老用户隔离 + demo 仅 dev**：没走过新引导的老用户不打扰，`/dev/onboarding` 控制面板仅 dev 环境。

### 项目 / 弹窗 / UI 细节

- **删项目改为连文件一并删除 + 有内容弹确认**（`projects.py` / `ProjectModal.vue`）：原先删项目把文件归位个人空间，改为文件软删、文件夹随 FK 级联删；前端在项目有文件时弹浏览器确认。
- **新建项目卡 / 定时任务卡标题输入框统一**（`NewProjectModal.vue` / `Schedules/index.vue`）：标题框统一为与其余字段一致的样式。
- **GuguChat 附件按钮与发送按钮垂直对齐**（`GuguChat.vue`）：附件按钮补固定高度与发送按钮等高。
- **项目卡悬停高光淡入淡出**（`ProjectCard.vue`）：悬停高光此前瞬间出现，根因是 `linear-gradient` 实现的背景对 `transition: background` 不生效。改为常驻微光+悬停强高光分层，用 opacity 淡入淡出。

---

## [0.13.0] - 2026-06-27 · MiMo接入、可靠性守卫体系、通知系统升级与全面体验打磨

> 本版核心：接入小米 MiMo 双格式模型；Agent 可靠性从“提示词软约束”升级为“代码多层硬守卫”；通知系统落库持久化 + 气泡流式打字机；SearXNG 替代 Tavily 承接通用搜索；对话状态指示动画化并全后台可配；外加文本预览稳定化、一批前端交互与 UI 细节打磨。

### MiMo（小米）模型接入 + 双 API 格式适配

- **后台新增 MiMo provider**（`Admin/Agent/index.vue`）：供应商下拉加“MiMo (小米)”，`mimo-v2.5` 支持看图+深度思考+1M 上下文。
- **API 格式显式可选**（`api_format` 字段）：MiMo 提供 OpenAI/Anthropic 两套兼容 API 可选格式，后端抽出唯一判定口 `llm_select.use_anthropic_for(ai)` 统一聊天/记忆/IM 五处重复逻辑。
- **空气泡根治**：mimo 推理模型偶尔整轮输出落进 `reasoning_content`、`content` 为空导致空气泡。传 `thinking:{type:disabled}` 从源头消除，仍空时追一轮要正文再兜底。
- **修复：MiMo 标题不更新**：标题调用未禁 mimo 的思考，`max_tokens=30` 被思考块吃光导致标题空。改传 `thinking:disabled`。
- **修复：流式首条空气泡**（`genstream.py`）：生成的头几个 token 在订阅建好前被 publish 掉丢失。新增 `open_subscription()` 先 attach 再启动生成。

### Agent 可靠性：多层硬守卫体系

实战逮到“说了没做”“复制落错位置”“update 谎报成功”等多类执行幻觉，从代码层面硬化：

- **跨项目复制/移动落错位置**（`tools/files.py`）：未指定 folder 时默认继承源文件夹，实际落回原地。抽 `_target_loc` 统一定位，跨项目又没指定 folder 时落目标根目录。
- **update 类工具杜绝空转报成功**：`update_client`/`update_event`/`update_scheduled_task`/`update_todo` 没提供任何改动字段时改返回错误，不再空转谎报 success。
- **核实轮强制真查**（`core.py`）：核实轮只嘴上说“没问题”却没真调查询工具时，强制再追一轮真调工具查证，防“凭印象说做完了”。
- **narration / 完成断言检测**（`core.py`）：检测模型用文字假装读/改文件却没真调工具，收窄到只收强 CRUD 动词避免误触发。
- **决策守卫**（`core.py` `_is_decision_dodge`）：用户消息含改动命令+回复含“不用改”+本轮零工具，三信号齐备时逼执行或问清。
- **`edit_file` 差异校验**（`files.py`）：原文 ≥200 字且改后 <50% 时加 `warning`，逼模型读回核对。
- **工具调用轨迹日志**（`tools/base.py`）：`registry.dispatch` 每次落一行 JSON 到 `agent.traj`，排查一目了然。
- **工具注册契约 fail-fast**（`SkillRegistry.add`）：重名/空名等违规启动期即抛错，不留到运行时。
- **可靠性架构文档**：新增 [docs/agent/03-可靠性.md](docs/agent/03-可靠性.md)（Execution Verifier：信 Tool 不信 Assistant）。

### Agent 人格与知识边界

- **记忆边界：根治“伪个性化幻觉”**：空记忆/新用户下咕咕会硬编“你之前聊过 X”。`persona.md`/`policy.md` 加“不虚构共同历史”红线，空记忆时注入锚点提示别假装记得共同经历。
- **emoji 红线：输出层确定性兜底**：persona 明令不用阴阳/情绪表情，但活泼语气下照冒（token 级习惯，prompt 治不了）。`sanitize.strip_disallowed_emoji` 白名单制之外的 emoji 一律删，挂三出口。
- **不确定就主动查证**：去掉 `skills.md` 的“省工具”框架，`persona.md` 加“不确定就去查证，别糊弄”，限定在新词/热梗/近期事件。
- **看图信自己的眼睛**：被问“这是谁”时咕咕会反射性联网搜索“核实”，但网页搜文字帮不了认图。`persona.md` 加“看图类问题凭看到的直接答”。
- **对外口径：堵住工具名泄露**：`policy.md` 补禁用名单，只用能力说法答不报工具名。
- **语气和善底线**：`persona.md` 新增“和善底线”——纠正方案不纠正人、归因到事实而非人、把选择权交还用户，与语气/长度偏好设置衔接。

### 联网搜索分层：SearXNG（通用）+ Tavily（深度）

- **`web_search` → 自建 SearXNG**（`tools/search.py`）：通用搜索免费无配额，国内固定带 `sogou/quark/360search` 避开被墙引擎，后台可配地址/引擎+测试按钮。
- **Tavily → `deep_research`**：原 `web_search`(Tavily) 改名，定位“读网页正文+总结/比较/研究”，保留每日次数配额。路由准则：普通查找走 SearXNG，需读正文走 Tavily。
- **prompt skills 系统**（新 `agent/skills/`）：带触发条件的“剧本”md，按需加载，builder 只注入索引、模型相关时调 `use_skill(name)` 拉正文。
- **`http_get(url)` 工具**（`tools/web.py`）：prompt skills 的联网执行原语，含 SSRF 私网拦截、不跟随重定向。工具数 51→53。
- **`agent/skills/` → `agent/tools/` 改名**：原 skills 目录全是函数调用工具，改名对齐语义；新 `agent/skills/` 专放 prompt skill 剧本。

### 通知系统：持久化 + 流式气泡 + 已读追踪

- **通知落库 + 按用户已读**：新表 `notification_reads`，`site_notifications` 加 `bubble`/`persist`/`bubble_expire_at` 三列，通知一律落库，气泡落库才能离线补弹。
- **两渠道独立发布**：`bubble`（弹气泡）/`persist`（进通知中心）可分别开关，后台发布页加气泡时限。
- **导航栏通知中心（持久态）**：`GET /notifications` + 标已读落库，前端拉全量+实时 SSE 追加，关浏览器重开仍在。
- **气泡上线补弹**：实时在线立即弹，离线者上线时补弹最近一条有效气泡（只一次）。
- **气泡流式打字机**（`NotificationBubble.vue`）：新通知标题逐字冒出→正文逐字流式，全局单计时器只让最新一条打字。
- **通知支持无标题**：标题/内容不可同时为空，气泡/侧边栏/预览均按无标题渲染。
- **气泡组件**（`NotificationBubble.vue`）：玻璃风固定 360px 与小窗/播放器严格同宽，新通知把旧的顶上去，最新这条不自动超时。
- **气泡与侧边栏解耦**：气泡存独立快照，关闭气泡不影响侧边栏通知列表。
- **独立 `MarkdownView` 组件**（`utils/markdown.js`）：轻量独立 `marked` 实例，通知气泡/侧边栏/聊天统一同款 md 样式。
- **后台通知发布页**（`Admin/Notifications`）：填标题+内容（支持 Markdown），预览 1:1 复刻真实气泡，一键发送给所有在线用户。

### 对话状态指示：全可配 + 动画化

- **状态命名后台可配**（`Admin/Agent/index.vue` 新标签页）：可改全部状态显示名（思考中/整理中/复查前缀+每个工具），留空回退默认，保存即热生效。
- **一态多名随机显示**：任一命名值用 `|` 分隔填多个，每次随机取一条。
- **单一数据源**：工具名/复查前缀由后端在 `tool_call` 事件里解析好下发，前端直接显示。
- **打字机入场 + 排队切换**（`GuguChat.vue`）：状态文字逐字冒出，SSE 状态事件入队逐个播放，不再一闪而过，真回复 token 一到即打断队列让位正文。
- **思考默认回三个点**：`core.py` `_thinking` 默认空时显示三个点动画。
- **自检轮气泡治理**：复查轮原来把 `thinking` 重置导致点点残留到 `done`，改为复查工具打 `verify` 标记区分状态。

### 文本预览稳定化 + 浮动窗口增强

- **文本文件走浮动窗口预览**：`preview.js` 把 MD/TXT/代码等路由到浮动窗口，`FloatPreviewWindow` 新增文本分支，支持拖拽/最大化/多开。
- **稳定即时刷新**（`GuguChat.vue`）：文件工具 `tool_done` 即 `liveStore.bump('files')`，确定性触发预览重载，不靠会丢的 events SSE 兜底。
- **TextViewer 滚动位置存 localStorage**：按 `fileKey` 存，跨组件重建/整页刷新都保留。
- **下载 URL cache-bust**：刷新时带 `?_t=`，避免浏览器返回缓存旧内容。
- **文本预览可选中复制**（`TextViewer.vue`）：覆盖预览弹窗的 `user-select:none`，正文可选/复制。
- **浮动窗口：内容刷新不重置位置**（`FloatPreviewWindow.vue`）：`refresh=true` 时跳过 `fitWindow()`，窗口位置/尺寸原地保留。
- **SSE 断线重连补偿**（`live.js`）：重连成功后 bump 所有 rev，补上断线期间漏掉的资源变更。
- **工具集漂移修复**：`_PROJECT_TOOLS`/`_FILE_TOOLS` 与后端 `RESOURCE_BY_TOOL` 不同步导致连回合末兜底都漏刷，已对齐。

### 前端交互与 UI 打磨

- **GuguChat 展开大窗跳底**：`enterExpanded()` 加 ResizeObserver 在过渡期间持续跟底，修复原来只设一次 scrollTop 随即失效的问题。
- **日历多选：单日悬停不切侧边栏**（`Calendar/index.vue`）：只有真正跨天拖选后才切“添加项目”模式。
- **定时任务时间输入改文本框**（`Schedules/index.vue`）：不弹系统选择器，圆角统一。
- **项目卡悬停亮色高光**（`ProjectCard.vue`）：`::after` 伪元素顶部白色渐变，hover 时明显增亮。
- **看板“新建项目”卡悬停亮色**（`KanbanColumn.vue`）：hover 背景修正为与项目卡风格对齐。
- **ProjectModal 删除阶段按钮位置修复**：防止“×”按钮落在阶段分割线上。
- **项目编辑卡阶段区版面记忆**（`pmStagesExpanded`）：展开状态持久化到用户偏好。
- **GuguChat 小窗/播放器/气泡严格同宽**（360px border-box）。
- **新建项目状态球**：顶部胶囊改为 14px 圆形状态球，点击循环切换三态。
- **DatePicker 样式统一**：边框色/背景/内边距与其他表单对齐。
- **定时任务试运行 Toast**：从浏览器 `alert()` 改为页面内 Toast 提示。
- **颜色格方形化**：新建项目颜色格从圆形改为圆角方块。
- **数据分析趋势图增强**（`Admin/Analytics`）：折线改为 canvas 渐变填充，hover 显示跨系列 tooltip。

### 项目与工作流增强

- **全局搜索准确跳转**：对话搜索滚到并高亮命中消息，日程搜索切换到对应月份并高亮目标条目。
- **全局搜索拼音/罗马音匹配**（`utils/romaji.py`）：纯 ASCII query 自动走罗马音分支（pypinyin + pykakasi），搜 `riqi` 命中“日期”。
- **全局搜索点项目 → 高亮项目卡**：点项目跳到项目面板、对应卡片滚到中央高亮，不再弹编辑窗。
- **待办全完成自动进下一阶段**（`ProjectCard.vue`）：勾完当前阶段最后一个待办自动推进下一阶段，与 `ProjectModal` 已有逻辑对齐。
- **项目卡：点击阶段名快速操作待办**：阶段名变可点击触发器，弹出当前阶段待办弹层，支持勾选/编辑/删除/添加。
- **mode2 文件卡拖影尺寸修复**（`usePhysicsDrag.js`）：stages-expanded 下文件卡拖影克隆体挂 body 后丢上下文导致尺寸回落更大。给物理拖拽加 `cloneClass` 选项补回版式。
- **修复：多工具对话后追问报“咕咕开小差了”（孤儿 tool_result）**：历史截断时丢掉打头的 `assistant(tool_use)` 把紧跟的 `tool_result` 变孤儿导致 MiniMax 400。`sanitize_messages` 改为按位置标记合法相邻对。

### 其他

- **前端代码复用重构**：提取 `useSorting`/`useUploadQueue`/`useBoxSelection` 三个 composable，消除 Files 和 ProjectModal 间约 180 行重复代码。
- **AI 回复文件编号外漏修复**：文件列表去掉 `[id=xxx]` 前缀，工具按文件名定位足够；Admin Agent 行为开关改为点击即时保存。
- **缩略图减负**：`Image.draft()` 大图快速降采样解码 + 并发闸，2 核机上传后不再占满双核卡请求。
- **开发服务器稳定性**：uvicorn `--reload` 限定监听 `app/` + `agent/` 两目录，pip install 不触发大量连锁重启。
- **后台管理员用户名走 env**（`ADMIN_USERNAME`，默认 `admin`），与 `ADMIN_PASSWORD` 同款。


---


## [0.12.0] - 2026-06-25 · 并发扩量、定时任务、IM 强化与体验打磨

> 本版核心：worker 从串行并发化、配多 key 分流扩到 50+ 人；落地用户定时任务 + 提醒工作流；
> IM 交互（斜杠命令 / 取消打断 / 多模态）与网页聊天体验大幅强化；外加一大批文件系统、看板、
> Admin、防幻觉与运维打磨。下面按主题归并（开发期约 50 个迭代小节）。

### 并发扩量与性能（worker 串行 → 50+ 人）

- **worker 串行 → 有界并发**：改 `asyncio.create_task` 并发派发 + 全局 `Semaphore`，`user_gate(puid)` 同用户串行保序、不同用户并发。实测 ~6×（串行 ~21 → 并发 ~190 条/分，带工具）。
- **多 key 分流（pick_model 模型解析层）**：`agent/llm_select.py` 统一“选哪个模型”决策点，`pool` 策略把请求散到多个 key，总并发 ≈ key 数 × 16。
- **慢尾兜底**：`core._stream_round` 对 429/超时/网络/5xx 在出 token 前退避重试。
- **配额耗尽能力降级**：不再一刀切拦死，降到只读工具集+婉拒重操作，查询/对话照常。
- **连接池 + SSE**：SSE 鉴权改不查 DB，池调优修“试运行/重启后整站卡死”。
- 压测详见 [docs/ops/2026-06-25-TEST-CONCURRENCY-LOAD.md](docs/ops/2026-06-25-TEST-CONCURRENCY-LOAD.md)。

### 定时任务 + 提醒工作流

- **用户自定义定时任务**：新增 `scheduled_tasks` 表（DB 驱动），worker 单实例每 ~30s reconcile 到 APScheduler；`/schedules` 页 CRUD+试运行+排程选择器。
- **提醒工作流重构**：结果不进对话——`execute_task` 用 `run_ephemeral` 跑 agent，改投递到侧边栏铃铛通知(SSE) + IM 主动 DM。
- **多平台精确投递**：web/飞书/QQ 分别勾选各自独立投递，`imreach:{uid}:{platform}` 按平台存址互不覆盖。
- **对话历史压缩（新）**：超长会话把旧消息滚动总结成摘要注入 system prompt 省 token，后台开关可关。
- 重复模式改场景选择器；单次任务执行后自动删除；试运行同步返回各渠道结果。

### IM 交互强化

- **斜杠强制命令** `/stop`·`/status`·`/help`：网关层确定性触发，绕过关键词分类，比自然语言取消稳。
- **自然语言取消·流式途中可打断**：core 工具循环原只在轮顶查取消，单轮长回答打不断，改为流式输出每 24 token 协作查、命中即断上游。
- **轻量 Intent Router + State Manager（Phase 1.7）**：任务进行中的“还在吗/算了/嗯”网关据 Redis 状态短路、不进主模型。
- **多模态看图增强**：大图自动压缩、HEIC/HEIF 支持、`read_file` 看文件库内图。
- **IM 出口兜底**（`agent/outbound.py`）：发用户前确定性清洗 tool_id/拦系统提示词泄露，空回复兜底。

### 咕咕聊天（网页）体验

- **多会话流式隔离 + 切换实时续看**：流绑定归属会话（修“回复串到别的会话”），切走 abort、切回补快照再续。
- **消息图片缩略图 / 拖入上传 / 滚动跟随**：气泡缩略图，大小窗整窗拖入多文件，大窗流式跟随脱手修复。
- **侧栏 IM 接入抽屉**：飞书/QQ 两个可展开抽屉，未接入显示“扫码连接”。

### 文件系统与项目

- **文件工具集合操作**：`move_items`（文件+文件夹递归整搬）取代单文件 move，`rename_file`/`edit_file` 批量，逐项如实回报。
- **存储↔DB 对账与修复工具**（Admin·数据库）：以物理存储为准核对幽灵/孤儿文件，明细+导入/删除修复。
- **项目删除遗留孤儿修复**：删项目前先归位文件到个人空间，不再变孤儿泄漏。
- **OSS 预签名直传**：`storage.backend=='oss'` 自动走浏览器直传，省服务器中转带宽。
- **项目进度口径统一**为“所有阶段待办已完成/总数”（看板/总览/编辑卡/日历/胶囊一致）。
- 文件夹删除改软删进回收站；项目卡拖放上传+文件数实时徽章；编辑卡 Shift/Ctrl 多选快捷键。

### 界面打磨

- **卡片拖拽物理效果**（`usePhysicsDrag`）：弹簧跟手、FLIP 占位收合、落点让位/换列双克隆飞行/吸入文件夹，接入看板/文件库/编辑卡。
- **看板进度条瀑布动画**（per-stage 填充+全局 ease-out 错峰）。
- **通知面板** Markdown 渲染+高度自适应不溢出。
- 弹窗样式统一；项目卡名称悬停浮出编辑框。
- **精力恢复改固定 6h 重置**（UTC 整点 00/06/12/18 切桶）。

### Agent 提示词与防幻觉

- **提示词分层**：persona（角色）/skills（执行规则）/policy（内容红线）/default（数据模板），后台分别可编辑。
- **防幻觉增强**：概览每轮注入各空间文件真值，数量只数本轮 success，被质疑数量/结果必重查。
- **咕咕中文化**：注入上下文时项目状态英文枚举转中文，内部 id/编号绝不对用户说。
- 改文件内容前先 `read_file` 拿最新，防覆盖用户外部改动。

### Admin / 后台

- 服务状态页队列水位监控（消费组 lag/pending，超阈值标黄）。
- 用户反馈功能（提交入口+Admin 分页列表+SMTP 邮件通知）。
- SMTP 邮件系统配置卡片（SSL/STARTTLS 切换+测试发送）。
- Admin 导航图标全换 Phosphor。

### 运维 / 文档

- **systemd 托管 worker / gateway**（`Restart=always`），`make install` 一次装全 3 个，修“进程死了不自动拉起、消息无限排队”的生产隐患。
- **文档收口**：并发优化文档整合为单一权威版本，`00-总览.md` 重整为纯架构参考（1059→418 行）。

### 修复

- **配置 override 漏 `agent` 段合并**（存量 bug）：`apply_override` 没有 agent 合并块，导致整个 agent 行为配置 override 失效，已补。
- **对话压缩致命 bug**：摘要原以 `role="summary"` 当消息发给 LLM（API 只认 user/assistant 会报错），改注入 system prompt。
- **`read_file` 读 PDF/Office 报“找不到文件”误导**：服务器没装 `pdftotext`/`libreoffice` 时的 `FileNotFoundError` 被误读成“用户文件丢了”，改报命令未装、文件完好。
- 一批：文件夹文件数漏排回收站、项目卡计数漏算文件夹内文件、换头像不实时、Admin 工具分布接口 500、缩略图缺文件 500→404、IM 空回复发 QQ 被拒、`ProjectCard`/`ProjectModal` TDZ。

---

## [0.11.1] - 2026-06-24 · IM 全接入、文件收发、Agent 执行策略

> 本版把 IM 接入做全（飞书 + QQ，BYO 扫码自连），打通文件双向收发与 PDF/Office 读取，
> 并重构 Agent 提示词分层、引入执行策略。下面按主题归并（开发期约 25 个迭代小节）。

### IM 接入（飞书 + QQ · BYO 扫码自连）

- **飞书 + QQ 统一 BYO**：每用户自带 bot，“接入咕咕”扫码自动连接（飞书 OAuth 设备授权、QQ bind_task，无需合作方资质），凭据加密写入 `user_bots`，`gateway` 统一拉起网关。
- **清理旧共享 bot**：删除旧共享绑定与 Admin“频道”面板，IM 接入全改用户自助。
- **飞书 Webhook 模式**：新增长连接的替代方案，有公网时少跑一个进程。
- **IM 上下文修复**：`run_collect` 原来不读历史，每条孤立处理，现与网页同口径读历史窗口。
- **飞书 markdown**：回复改交互卡片渲染粗体/列表/代码。
- **IM 新会话 AI 标题**（此前只 web 有）；标题生成移出关键路径改后台。
- **飞书秒回表情**：网关收到即用关键词本地判一个 emoji 即时点上。

### 文件收发 + PDF/Office 读取

- **用户 → 咕咕发文件**（网页上传/飞书/QQ）：暂存后咕咕看内容并可 `save_uploaded_file` 存库。
- **咕咕 → 用户发文件**（网页卡片/飞书/QQ）：`send_file` 工具按平台发，飞书图 10MB/文 30MB，QQ 富媒体走签名 URL。
- **`read_file` 读 PDF/Word/Excel/PPT**（新 `app/core/doctext.py`：pdftotext + LibreOffice 提取），文件库与聊天附件共用。

### Agent 执行策略与工具

- **提示词分层**：拆成 persona（角色）/skills（执行规则）/policy（内容红线）/default（数据模板），后台可分别编辑。
- **执行策略 skills.md**：任务分级、成本意识、真实性铁律、不可逆 confirm 两步流程。
- **`MAX_ROUNDS` → 6**（早期 5→16，配合强工具+准则逼出低成本执行）。
- **项目工具增强**：`create_project` 带 `stages`、`set_stages`（声明式整体替换）、`update_todo`。
- **咕咕能读历史对话**（新 `conversations` skill：search/read，严格多用户隔离）。
- **健壮性**：工具异常不冲垮对话，错误文案友好分类。

### 实时与流式

- **实时刷新（Redis pub/sub → SSE）**：咕咕改数据/IM 来消息时网页自动刷新，按用户隔离频道。
- **网页生成解耦**（新 `genstream`）：生成脱离 HTTP 请求跑后台任务，刷新不丢回复、还能续看。
- **OpenAI 路真流式**（DeepSeek 等）：`stream=True` 逐 token，原来是非流式假切片。
- **IM 多轮修复**：MiniMax 重述开场白、IM 对话在网页分两次推等问题修复。
- 修复：实时回复空气泡、`agent_usage.tools_used` 缺列、文件库不实时刷新、`create_document` 缺 name 死循环。

### 界面 / 性能

- **PDF 预览换回 iframe 原生引擎**（PDFium，大文件/多页流畅，之前 pdfjs 自渲染性能一般且白屏/漂移）。
- 文件卡片气泡化、隐藏导航悬停 URL、回收站多选/框选，一批界面细节打磨。
- **精力恢复改固定 6h 重置**（UTC 整点 00/06/12/18 切桶）。

### 文档 / 运维

- 新增并发与性能优化文档、Admin Debug 实时日志页、咕咕风格 404 页、systemd 按安装目录自动生成。
- 迁移：`20260623000001`/`20260623000002`/`20260623000003`——**部署须 `make migrate`**。

---

## [0.11.0] - 2026-06-23 · 记忆系统、联网搜索、IM 接入（飞书）

### 新增

- **Skill 一等公民**：Profile 改为组合 skill 名，`tool_names` 由 registry 从 skill 派生，消除“加工具改两处”的双重维护。
- **记忆系统（Phase 2a · 伙伴化）**：咕咕能记住用户，三层 markdown 记忆存用户私有 `.agent/`——`facts.md` 稳定档案（反思每轮调和重写）、`daily.md` 近期记忆（滚动保留 30 条）、`memory.md` 长期沉淀（daily 老条目摘要而来）。对话后反思 fire-and-forget 提炼写盘，`remember` 工具主动记。
- **联网搜索**：`web_search`（Tavily），Admin 配 key，每日次数配额。
- **IM 平台接入（飞书）**：用户私聊咕咕机器人，带完整人格/记忆/工具回复。平台无关骨架（Redis Streams 队列+独立 worker 进程），飞书网关走 `lark-oapi` WebSocket 长连（不用公网 URL），后台频道管理面板增删启停各平台 bot。
- **prompt 缓存**：`core.py` Anthropic/MiniMax 路 system 打 `cache_control`，多轮工具循环命中缓存省 ~90%。

### 调整

- **记忆模型简化**：砍掉 weekly 中间层，压缩定为 `daily → memory` 两段。
- **成本结论**（1M 上下文+缓存背景下）：记忆/工具/人格注入近乎免费，无需 trim。

### 修复

- **系统日志**：traceback 区框选文字松开鼠标不再误关展开，新增“复制日志”按钮。
- **worker Redis 阻塞读超时**：`get_redis` 设 `socket_timeout=None`，治 `XREADGROUP block` 反复超时。

### 文档 / 运维

- **`DEPLOY.md` 完全重写**：开发+生产完整教程（venv/依赖/配置/数据库/nginx/systemd/排错/备份）。
- 新增飞书接入指南文档；`.env.example` 更新为当前嵌套格式；`.gitignore` 补 root `uploads/`（含咕咕 `.agent/` 记忆）防误提交用户数据。

---

## [0.10.1] - 2026-06-23 · 咕咕聊天体验修复

### 修复

- **AI 创建项目缺少默认阶段**：`_create_project` 技能之前创建空 `stages_json = "[]"`，AI 建出的项目没有任何阶段。现在自动注入三个默认阶段（计划/执行/交付），与前端手动新建保持一致。
- **工具调用后出现空窗期**：`tool_done` 事件后两个状态同时清零，导致工具完成到 AI 开始回复之间无任何气泡。改为切换到思考气泡直到首个 token 到来。
- **小窗切换大窗再返回后不再向上扩展**：`exitExpanded()` 未重置小窗高度基准，导致新消息触发的增量计算错误。改为返回小窗时同步更新基准。

### 调整

- **工具/思考气泡视觉统一**：去掉工具气泡的透明度差异，统一水平内边距。
- **三类气泡高度统一**：按单行文字气泡高度反推调整各气泡 padding。

---

## [0.10.0] - 2026-06-22 · Agent 工具系统与伙伴人格

### 新增

- **Agent 包化重构**：业务逻辑从单文件 `app/api/v1/agent.py`（637 行）迁出为独立 `backend/agent/` 包（`core`/`context`/`skills`/`profiles`/`adapters/web`/`confirm`/`sanitize`），`agent.py` 瘦身为 106 行薄层，对外 SSE 接口不变。
- **工具体系（39 个）**：单一声明自动派生 Anthropic/OpenAI 双格式+全局 registry 统一分发，覆盖项目/日历/文件/客户的查建改删+回收站+聚合统计。
- **删除二次确认保底（显式 confirm 参数）**：`agent/confirm.py` 的 `needs_confirmation`，不可逆操作未带 `confirm=true` 时返回影响详情不执行，用户同意后再调一次才删。
- **伙伴人格 `prompts/persona.md`**：四种相处状态（做事/推进/记录/决策探索）、主动思考、风格与内容边界，builder 最先加载。
- **防编造铁律（persona + `default.md`）**：只陈述工具真实返回，不脑补文件名/数量/id，报告“已创建”前必须真调用了工具并收到 success。
- **Admin 可在线编辑人格**：Agent 面板系统提示词 Tab 新增“人格”入口，保存即热更新。
- **文件夹拖拽移动**：文件库网格/列表视图文件夹卡片支持拖拽移动，后端新增 `PATCH /folders/{fid}/parent` 含循环依赖检测。

### 调整

- **历史窗口按 token 预算裁剪**：`context/tokens.py` CJK 感知估算，从最新往回按预算裁剪，替代原按条数 `limit(10)`。
- **LLM 单次流式调用（Anthropic 路）**：原“探测-再流式”两次调用导致模型看到相同输入而敷衍，改为单次 `messages.stream`（带 tools），流式输出的同时结束后取 tool_use 决定是否执行工具。
- **每轮注入“文件/文件夹概览”**：治“读不到最新文件”（之前上下文只有项目+日历），咕咕每轮开局即看到最新文件夹列表、文件总数、最近 25 个文件。

### 修复

- **所有工具支持按“名字”操作（不再依赖 id）**：过去要求传 `xxx_id`，咕咕常猜错 id 导致工具失败却被误报成功。改为每类实体统一加“按名解析”，重名时返回候选让其指明。
- **MiniMax tool-call 标记泄漏**：`agent/sanitize.py` 流式清洗，token 流出现标记即截断其后泄漏内容。
- **聊天气泡偶发消失**：`GuguChat.vue` 消息列表改用稳定 `:key="msg.id"`，替代数组索引 key。
- **流式中气泡内容闪烁/消失**：流式过程中半截 markdown 被解析成残缺结构而隐藏，改为流式中按纯文本显示、完成后再渲染 markdown。
- **咕咕回看历史出现空气泡**：`GET /sessions/{id}/messages` 过滤工具中间消息，仅返回正文对话。
- **咕咕展开后不在底部**：`toggleOpen` 改为 async，展开时滚到列表底部。
- **生成完成后时间戳被截掉**：`finally` 补一次 `scrollBottom`。
- **工具轮次之间出现空气泡**：`_new_round` 转发至前端后静默处理，不触发思考态。

### 调整

- **咕咕大窗宽度**：展开模式改为右锚约 60% 视口宽，两侧气泡距离更紧凑。

### 移除

- 废弃的 agent worktree 及其分支：内容已并入 main，无独有提交。

---

## [0.8.0] - 2026-06-22

### 新增

- **Admin 独立入口**：Admin 面板从主应用拆分为独立 Vite 入口（`admin/index.html` + `src/admin.js`），Dev Server 端口 5174（`npm run dev:admin`），打包产物分离至 `dist/admin/`；Nginx 将 `admin.gugugu.site` 指向 `dist/admin/index.html` 即可实现独立域名
- **用户管理面板**：全用户列表（头像、昵称、用户名、邮箱、注册时间、本周 Token、存储用量、配额状态），支持搜索过滤、封禁/解封、删除；操作写审计日志
- **配额管理页**（独立路由 `/quota`）：三区块设计——全局默认配额（热保存至 `config.override.json`，无需重启）、用户覆盖列表（自定义配额用户）、所有用户表（可编辑任意用户配额）
- **Token 用量限制**：6 小时滑动窗口 + 每周上限（周一 00:00 UTC 重置），对话前双重拦截；per-user 覆盖优先于全局默认，均为 `None` 时不限制
- **存储空间限制**：上传前检查 `used + size > limit`，超限返回 400；同样支持全局默认与用户覆盖
- **`QuotaSettings` 配置类**：`default_token_limit_6h` / `default_token_limit_weekly` / `default_storage_limit_bytes`，纳入 `AppSettings` 热更新流程；User 模型新增对应字段（migrations `20260622000006` / `20260622000007`）
- **邀请码系统**：Admin 生成/管理邀请码（格式 `GUGU-XXXX-XXXX`），注册时校验，使用后标记失效；支持批量生成（1–20 个）、过滤（全部/有效/已用）、复制（非 HTTPS 降级 `execCommand`）
- **Agent Admin 面板**：LLM 配置（provider 预设切换）、系统提示词（profile 热编辑）、行为配置（记忆参数）、用量统计四个 Tab
- **用量统计**：每次对话记录 token（`AgentUsage` 表），统计面板含今日/总计汇总卡、SVG 折线图（对话/输入/输出三指标，可切换月份）、按模型分组表格
- **审计日志 & 系统日志**：后端写入 + Admin 页面查看，关键操作（配置修改、用户管理、配额变更）全程可追溯

### 调整

- **去除 Onboarding 页面**：改为由 Agent 在首次对话中主动了解用户；移除路由守卫、`identity_done` localStorage 标记及 `/me/identity` 接口
- **Admin 路由去前缀**：路由从 `/admin/*` 简化为 `/*`，`AdminLayout` 链接同步更新，对齐独立域名部署
- **存储配额预设**：全局配额卡与用户编辑弹窗统一为 5 GB / 20 GB / 50 GB / 100 GB
- **去除 Admin“返回主界面”链接**：两个应用完全独立，侧边栏与登录页均已移除

### 修复

- **配额页刷新后变无限制**：config store 缺少 `cfg.quota` 初始化，`fetchConfig` 未读取 `data.quota`；已补全
- **用户覆盖列表始终为空**：`overrideUsers` 过滤条件错误引用已废弃字段 `token_limit_monthly`，修正为 `token_limit_6h || token_limit_weekly || storage_limit_bytes`
- **Admin 登录跳转路径**：从 `/admin/config` 修正为 `/config`，对齐新 Router base

### 架构

- **Agent 设计方向确立**：咕咕定位为伙伴而非助理，记忆系统为核心；用户主动输入仅昵称一处，其余由咕咕自主观察积累；压缩路径 daily → weekly → memory.md，无 monthly 层；`summary.md` 由 Reflection（importance ≥ 4）触发更新
- **用户档案目录确立**：`.agent/` 下 `identity.json` / `summary.md` / `facts.json` / `preferences.md` / `memory.md` / `daily/` / `weekly/`，每个文件回答一个独立问题

---

## [0.7.2] - 2026-06-22

### 新增

- **个人设置 Modal**：左导航分栏（900×600），与 AppSidebar 同风格毛玻璃；三大板块：个人信息、账号设置、偏好设置，另有“咕咕设置”入口
- **头像上传**：头像圆圈 hover 显相机图标，支持 JPEG/PNG/WebP/GIF ≤5MB，存储至 `uploads/avatars/`，`GET /api/v1/auth/avatar/{user_id}` 提供服务；AppSidebar 同步显示
- **昵称与登录名解耦**：新增 `display_name` 字段（migration `20260622000005`），登录名全局唯一不可改，昵称可随时修改；所有展示位优先显示昵称，fallback 至登录名
- **用户 ID 迁移至 UUID v7**：`users.id` 及子表 `user_id` 外键从自增整数迁移至 UUID v7（有序、不暴露注册量，migration `20260622000004`）；UID 在设置页展示为前 12 位大写十六进制
- **多标签页音频互斥**：`BroadcastChannel` 跨标签页协调，新标签页播放时其他自动停止
- **401 自动登出**：任何 API 返回 401 时前端清除 token 并跳转登录页
- **用户弹窗重设计**：底部用户卡弹窗改用 `.popup-menu` 风格；去除管理后台入口，新增“个人设置”按钮
- **全局表单输入框样式**：新增 `.form-input` CSS class，统一所有表单输入框

### 调整

- **日历右键菜单宽度**：从 140px 收窄至 110px
- **日历完成勾号范围**：仅保留右侧当日列表与近期节点胶囊，移除格内 chip、多日条、“更多”弹窗中的重复标记
- **日历今日保底颜色**：选中其他日期时今日格子保留淡紫色（周末淡红色）底色

---

## [0.7.1] - 2026-06-22

### 新增

- **项目优先级**：看板卡片与总览项目行右上角新增三星优先级按钮（高/中/低），点击直接设置等级，再次点击同级取消；优先级字段持久化至后端（`priority` 列，Alembic migration `20260622000001`）
- **乐观锁（Optimistic Locking）**：项目与日历活动新增 `version` 字段，每次 PATCH 自动携带当前版本号，后端不匹配返回 409；项目 store 捕获 409 后自动重新拉取最新数据；活动 409 弹提示并重载（migration `20260622000002`）
- **项目状态快速前进**：看板卡片右侧新增 `>` 按钮，点击将项目状态前进一列（待开始→进行中→已完成）；总览项目行状态胶囊可直接点击前进（仅前进，不可退回）
- **日历“更多”弹窗定位**：弹窗从“更多”按钮正上方/下方弹出（依剩余空间自动决定），动画的 `transform-origin` 随方向动态设置，不再从弹窗中间展开
- **日历“更多”弹窗进度条**：更多列表中的项目条目显示进度渐变背景（与日历条/胶囊一致）
- **分段进度条**：看板卡片与总览项目行的进度条按阶段数等分为独立段，每段可点击直接切换至对应阶段；悬浮时仅该段放大（`scaleY`，不影响卡片高度）；点击星级或进度段时卡片不触发下沉动画（CSS `:has()` 排除）
- **阶段自动打勾/还原**：前进阶段时，经过的阶段未完成待办自动标记完成（`autoCompleted: true`，记录 `_savedDone` 快照）；退回阶段时，目标阶段及之后阶段的自动打勾待办精确还原至快照状态；手动勾选/取消任何待办会清除 `autoCompleted` 标记，退回时不再还原该项；逻辑持久化至后端 stages JSON，刷新页面后仍有效
- **最后阶段自动完成**：当前阶段为最后阶段且进度达到 100% 时，项目自动标记为“已完成”；退回非末阶段或待办进度不满时自动回退至“进行中”；从看板“已完成”列拖回时同步还原所有 `autoCompleted` 待办至快照状态
- **新建项目 modal 日期预填**：日历页多选日期范围后点击顶栏“新建项目”，开始/截止日期自动填入选区
- **全局标题编辑框样式**：新增 `.title-edit-input` 全局 CSS 类，统一弹窗/卡片标题内联编辑框样式
- **日历完成标记**：所有日历位置（格内 chip、多日条、近期节点胶囊、“更多”弹窗、右侧当日列表）的已完成项目在名称后显示绿色 ✓ 勾号；同时保留项目颜色球
- **日历今日保底颜色**：选中其他日期时，今日格子保留淡紫色（周末淡红色）底色，不再与普通格子相同

### 调整

- **排序规则全面统一**：所有项目列表（看板列、总览列表、日历格内、日历侧栏当日/近期节点）统一为优先级降序 → 开始日期升序 → 截止日期升序 → 创建时间兜底；已完成项目始终排在最后
- **已完成列排序**：由纯完成时间降序改为优先级降序 → 完成时间降序
- **新建项目 modal 顶部**：名称输入区高度固定 52px，输入框字体与显示态统一
- **项目编辑卡填写框底色统一**：阶段重命名框、待办输入框聚焦态底色统一为 `rgba(255,255,255,0.72)`
- **`saveTodos` 走 `_patchProject`**：修复直接调 `projectsApi.update` 不携带 `version` 触发 409 的问题

### 修复

- **`api.js` 变量名冲突**：`err` 重复声明导致构建失败，改为 `apiErr`
- **后端 `_to_resp` 缺失字段**：项目响应补入 `priority`、`version`；活动响应补入 `version`
- **`ProjectModal.vue` 缺少 `projectsApi` 导入**：运行时 `ReferenceError`，已补入 import
- **阶段切换待办不实时更新**：改为在 `setStage` 同步替换 `localStages.value`，不再依赖 store 异步回写
- **退回阶段目标阶段本身待办未还原**：还原循环起点从 `newIdx+1` 修正为 `newIdx`
- **`_stageBeforeDone` 记录了末阶段而非原始阶段**：`setStage` 已先修改 `currentStage` 再调 `moveProject` 导致快照 key 错误；改为修改前提前保存
- **拖回已完成后待办全部保持勾选**：`moveProject` done→active 路径补入 `autoCompleted` 还原遍历
- **编辑卡状态胶囊不实时更新**：新增 `watch(() => props.project?.status, ...)` 实时同步 `localStatus`
- **胶囊变色延迟明显**：乐观更新移至第一个 `await` 前，合并为单次 patch
- **上传文件弹窗文件过多时溢出**：`.drop-zone.has-files` 加 `max-height: 320px; overflow-y: auto`
- **进度条鼠标判定区域**：进度段 `::before` 伪元素从 `inset: -4px` 扩展至 `-6px`
- **阶段拖拽排序只重排名称**：拖动仅移动 `label`，todo/key/当前阶段状态保持原位

---

## [0.7.0] - 2026-06-21 / 2026-06-22

### 新增

- **用户偏好持久化**：新建 `user_preferences` 表，`GET/PATCH /api/v1/preferences` 接口；阶段模板与上次使用的阶段存入后端，换设备登录后自动同步，不再依赖 localStorage
- **新建项目重设计**：700px 两栏布局（左：客户 / 项目周期 / 状态 / 颜色 / 备注；右：阶段 + 模板），默认截止日期为一周后
- **新建项目阶段模板**：支持保存、删除、重命名，内置“标准流程”“插画流程”“动画流程”三个默认模板，持久化至后端用户偏好（`preferencesApi`，随账号跨设备同步）
- **新建项目默认阶段**：优先读后端偏好 `last_stages`，其次读 store 最近项目，删除全部项目后仍保留上次填写的阶段
- **DateSpanPicker（连续日期选择器）**：开始 / 结束日期合为一个选择框，支持范围高亮、自动排序；“今天”按钮仅跳转月份；每次打开重置为选开始日期状态
- **日期选择器年份快速切换**：点击月份导航标题进入年份网格（4×3），点击直接跳转，支持翻页
- **项目备注自动保存**：防抖 600ms 写入 store
- **文件双向同步**：Tab 切回时调 `GET /files/version` 摘要接口，版本变化静默重拉全量；本地删除后 `/files/all` 扫描孤儿记录自动硬删
- **日历活动删除**：编辑弹窗右上角新增 × 关闭按钮，右下角新增“删除”按钮（`#b07858` 琥珀色）
- **项目完成时间记录**：状态改为 `done` 时记录精确完成时间戳（前端 `new Date().toISOString()`，后端 `datetime.utcnow()`）；撤回时清除，重新完成时更新为最新时间；已完成列卡片显示“✓ 完成”绿色胶囊 + 完成日期，隐藏原开始/截止日期
- **看板列排序**：待开始按开始日期升序、进行中按截止日期升序（最快到期排最上）、已完成按完成时间戳降序（最近完成排最上）；日期相同时以项目 ID 升序兜底
- **项目进度可视化**：
  - 日历项目条背景改为进度渐变（已完成 `accent` 32% / 未完成 10%），`barSegFill()` 保证跨周多行进度连贯
  - 总览 / 日历侧栏近期节点项目胶囊同步显示进度渐变，活动事件不受影响
  - `.cap-capsule` 背景统一由 CSS 变量 `--cap-bg` 驱动，`capBg()` 函数生成渐变字符串
- **日历周末今日日期框**：今日为周末时渐变改为低饱和红（`#b85c5c → #c97070`），平日保持紫灰
- **阶段待办事项**：ProjectModal 与 NewProjectModal 每个阶段下常驻待办列表（`{ id, text, done }`），支持勾选、内联编辑、Enter 快速追加、Backspace 清空删除；待办数据存入 `stages_json`，持久化至后端，无需新增数据表
- **进度细分**：阶段进度由待办完成比例驱动——有待办时当前阶段进度 = 已完成待办数 / 总待办数 × 阶段权重；无待办时直接计入整个阶段权重（2阶段无待办：选阶段1 = 50%，阶段2 = 100%）；看板卡片与编辑卡头部进度条实时联动
- **阶段模板支持待办**：`useStageTemplates` 模板存储完整 `{ label, todos }` 对象；保存模板时保留各阶段的待办内容，应用模板时还原；模板预览仅展示阶段名称
- **项目编辑卡保存按钮**：删除按钮旁新增绿色保存按钮（`PhCheck`），点击关闭弹窗（数据已实时自动保存）

- **文件库 Shift 多选**：点击 / 框选后按 Shift+点击可连续选中整段文件；Shift+框选合并到已有选中；Shift 按下时直接选中文件而不触发预览；`lastAnchorIndex` 在框选结束后自动定位到最末项，便于继续延伸
- **日历多日框选**：在日历格空白处按住鼠标拖拽可选中连续日期范围，首尾高亮（周末用红色调），框选期间实时预览；选区保持直到用户重新拖选
- **日历右键菜单**：在日期格空白处右键弹出 `.popup-menu` 风格菜单，可选“新建活动”（预填右键日期）或“新建项目”（预填框选范围为开始/截止日期）；菜单通过 `week-row` 层级捕获事件，避免 bars-layer 遮挡；关闭弹窗后选区不丢失

### 调整

### 修复

- **项目编辑卡状态按钮不实时更新**：补加 `localStatus` ref，点击立即更新 class，与 `localColor` / `localCurrentStage` 模式一致
- **项目编辑卡颜色 / 阶段 / 名称不实时更新**：`localColor`、`localCurrentStage`、`localName` 改为独立 ref，点击立即生效；`startEditName` 不再重置 `localName`
- **项目编辑卡阶段拖动带动进度**：阶段球样式改为位置索引（`activeStageIdx`）驱动，拖动重排只移动标签名，done/active 样式不跟随
- **阶段球 CSS 闪烁**：移除 `.stage-node.active` CSS background 规则与 transition，消除 inline style 与 class 单帧冲突
- **阶段拖动 ghost 倾斜**：去除 `rotate(-1deg) scale(1.02)` 变换
- **`startStageDrag` indexOf 失效**：改为传 v-for 位置索引 `i`，避免 Vue proxy 引用比较失效
- **项目卡截止日期时区错误**：`new Date("YYYY-MM-DD")` 解析 UTC 零点导致凌晨显示“明天”；4 处改为本地日期零点比较
- **项目卡文件数量不实时**：改为从 `filesCache.allFiles` 实时计算
- **`file_count` 含回收站文件**：`GET /projects` 加 `deleted_at IS NULL` 过滤
- **文件库历史残留已删除文件夹**：删除后同步清理 `navHistoryStack`，索引追踪替代 `indexOf` 引用比较
- **跨年日期显示**：年份与当前年不同时前置年份（`2025/12/31`、`2025年12月31日`）
- **添加阶段后立即聚焦**：点击“添加阶段”新输入框自动获焦
- **模板弹窗**：换亮白色背景；click-outside 排除内部点击；重命名时铅笔→对勾，删除按钮保持可见
- **项目备注 `textarea` 未绑定**：补加 `v-model`

- **全局弹出菜单样式**（`global.css`）：提取 `.popup-menu` / `.popup-menu-item` / `.popup-menu-sep` / `.popup-menu-shortcut` 为全局类（背景 `rgba(255,255,255,0.6)` + `blur(24px)`），右键菜单、排序下拉、日历活动弹窗统一复用
- **全局关闭按钮**：`.popup-close-btn` 提取至 `global.css`，Calendar / mini 播放器统一使用
- **mini 播放器图钉 / 音量按钮**：默认无底色，固定态仅保留紫色文字，hover 才显示浅底色
- **浮动预览器 / 抽屉预览器按钮**：默认无底色，hover 显示 `rgba(0,0,0,0.1)` 暗色；判定区域扩大 2px，gap 去除使相邻判定连续
- **PDF 加载状态位置**：`pv-status` 改为 `position: absolute; inset: 0` 绝对居中
- **UI 交互全局优化**：
  - 所有底层玻璃面板加 `backdrop-filter: blur(20px)` 毛玻璃；hover 背景 / 阴影 `0.25s ease` 淡入淡出
  - 彩色胶囊 / 条 hover 统一用 `inset 0 0 0 100px rgba(255,255,255,0.45)` box-shadow，`0.25s ease`
  - 文件卡片 `::after` 叠加 `rgba(255,255,255,0.15)` 白色高亮，提取至 `global.css`；内容层 z-index 分层确保白色仅覆盖缩略图
  - 不可拖动的卡片（如总览最近文件）hover 不浮起（`transform: none`），保留阴影加深
  - 日历侧栏当天日程卡片 hover 加 `rgba(255,255,255,0.2)` 白色高亮 + 黑色外阴影
  - 日历多行项目条 `hoveredBarId` 联动高亮；日期格 hover 改 `mousemove` 方案防止跨层闪烁
- **项目名称颜色**：全局统一 `darkenHex(color, 0.40)`，字重 `font-weight: 500`（Dashboard 项目列表、看板 ProjectCard）
- **总览项目行 hover**：`rgba(255,255,255,0.65)` 白色背景 + 外描边 + 顶边高光；行间添加 1px 分割线
- **看板 ProjectCard**：背景左侧透出项目色（`linear-gradient` 渐变至白）；hover `::after` 向上白色渐变叠加
- **总览文件面板动态列数**：`ResizeObserver` 计算，始终填满一行（`displayCount = colCount - 1`，上传按钮占最后一格）
- **总览文件面板样式**：统一使用文件库 `fc-card` 样式（大图标、ext 角标、渐变遮罩、缩略图）
- **日历近期节点**：过滤 `status === 'done'` 项目
- **日历活动 / 项目弹窗**：统一 `popup-header + × 关闭` 结构；弹窗日期标题修复行高压缩问题
- **导航栏**：选中项 `font-weight: 700`
- **总览日历头部**：三列 grid，年月居中，切换按钮分列两侧
- **缩略图系统**：Authorization header 认证稳定缓存 key；`useThumbCache` 模块级 blob Map 跨页零请求命中；`preloadTinyThumbs()` 全局预热；`thumbLoadedIds` 模块级持久化；`sessionStorage` 持久化文件列表；文件库热缓存加载跳过 `await`
- **项目编辑卡**：左右栏背景统一；文件列表打开时预填防空帧；阶段球平面化
- **文件库**：删除顶栏上传按钮；多选工具栏垂直对齐优化；按钮高度统一
- **删除废弃组件** `ProjectDrawer.vue`

### 性能

- **WebP 缩略图根因修复**：补入 `Pillow` 依赖，tiny 缩至几百字节 / card 缩至几 KB，根本解决滚动卡顿
- **缩略图降级**：生成失败输出缩小 JPEG，兜底返回原图；异常打印 traceback
- **HTTP Cache 绕过**：fetch 加 `cache: 'no-cache'`，防止浏览器缓存旧版大图
- **移除 `glass-card` backdrop-filter**：主体面板背后平滑渐变无需 blur，消除 GPU 捕获峰值
- **FilePanel 懒加载**：card 缩略图面板接近视口才解码，tiny 仍即时预热
- **IntersectionObserver 始终启用**：有缓存时也不跳过，防止二次打开批量解码卡顿
- **渐进式动画**：`fc-loaded` 改由 `@load` 事件驱动，二次打开 blur→sharp 效果一致

### 安全

- **用户隔离漏洞修复**（6 处）：`copy_file` / `update_file` / `agent create_event` 目标资源未验证所有者；`update_project` 返回 `file_count` 未过滤 `user_id`
- **回收站路径隔离**：路径由 `trash/{fid}/` 改为 `{user_id}/trash/{fid}/`

---

## [0.6.0] - 2026-06-20 / 2026-06-21

### 新增

- **文件库全量元数据缓存**：进入文件库一次性拉取所有元数据，导航切换无网络请求；乐观更新（失败自动回滚）；新增 `GET /files/all`、`GET /folders/all`
- **图片缩略图**：网格卡片 blur-up 渐进加载（tiny 占位 → card 淡入），IntersectionObserver 懒加载，后端磁盘缓存，上传时自动预生成；文件库 + ProjectModal 均支持
- **面包屑后退 / 前进按钮**（文件库 + 项目编辑卡），根目录或无历史时自动禁用
- **右键“详细信息”弹窗**（`FileInfoPopup.vue`）：独立信息卡，可拖拽，只能按 X 关闭
- **音频播放进度持久化**：刷新时保存，重载后恢复一次，切歌不保存
- **全局图标统一为 Phosphor**：播放器、FilePreviewModal、FloatPreviewWindow、咕咕聊天窗剩余手写 SVG 全部替换
- **日历接入中国法定节假日**：调用 timor.tech API，按年缓存至 localStorage（30 天过期），日历格与 Dashboard 小日历同步显示“休”/“班”标签
- **日历样式优化**：今日 / 选中日期外框改为圆角矩形；周末格子背景与表头加入红色调；选中周末格用红色系；日历格底部安全区 `BOTTOM_PAD = 8`，防止活动条溢出
- **日历活动右键打开编辑**：侧栏列表、近期节点、格内 chip 均支持右键直接打开编辑弹窗

### 修复

- **软删除不释放路径**：软删除时物理文件移至 `trash/{fid}/原文件名`，修复删后上传同名变 `xxx(1)` 的问题；还原时移回并处理命名冲突；`rmdir` 清理空目录
- **PDF/Office 预览页面左移**：`html, body, #app` 加 `overflow: hidden`
- **FilePreviewModal 信息面板超出右侧视口**：改为右对齐定位
- **日历侧栏活动名不换行**：改为 block + `word-break: break-word`，标签 `inline-block` 紧跟名称
- **音乐播放器按钮风格**：关闭 / 固定 / 音量改为圆角矩形，与聊天窗关闭按钮对齐；播放 / 暂停恢复圆形；音量图标改为 fill
- **咕咕聊天窗发送按钮**图标颜色改为白色
- 缺失的 `anthropic` 后端依赖补入 `requirements.txt`
- 面包屑根目录去掉多余右箭头；排序图标 11 → 13；上传按钮不出现在根目录 / 年月层；视频播放器按钮渐变背景，不透明度降低

### 删除

- `AudioViewer.vue`（死代码）

---

## [0.5.0] - 2026-06-20

### 新增

- **文件预览系统**：图片 / 视频可拖拽浮动窗口（多窗口并存、resize、最大化）；PDF / 文本侧边抽屉（翻页、缩放、代码高亮、Markdown 渲染）；音频直接进迷你播放器；所有查看器支持可拖拽信息弹窗
- **文件操作**：右键菜单（文件 / 文件夹 / 空白三种模式）；剪切 / 复制 / 粘贴（`Ctrl/⌘+X/C/V`）；框选多选；列表视图列头排序；7 层导航，文件夹无限嵌套，回收站 30 天自动清理

---

## [0.3.0] - 2026-06-18

### 新增

- **主界面（DefaultLayout）**：顶栏 + 侧边栏玻璃拟态布局、全局导航、用户卡片
- **总览页（Dashboard）**：统计卡片、项目列表、日历面板、最近文件
- **项目页（Projects）**：三列看板、HTML5 拖拽换列、ProjectModal 阶段编辑
- **日历页（Calendar）**：月视图、项目横跨条、事件 chip、年/月快速选择器

### 进行中

- 文件系统重构（四空间架构 + 本地 / OSS 双后端）

---

## 历史版本

更早的变更记录参见 git 提交历史（`git log --oneline`）。
