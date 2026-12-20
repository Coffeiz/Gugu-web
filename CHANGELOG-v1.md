# Gugu v1.x.x · 更新日志 / Changelog

[当前版本 / Current releases](CHANGELOG.md)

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

- Thank you to [@Coffeiz](https://github.com/Coffeiz) for reporting [#77](https://github.com/Coffeiz/gugu-workspace/issues/77).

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

- 感谢 [@Coffeiz](https://github.com/Coffeiz) 通过 [#77](https://github.com/Coffeiz/gugu-workspace/issues/77) 提供反馈。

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
- **Responses API 驱动与兼容回退**：Responses 模式改用 OpenAI SDK 的 Responses 流式接口，支持工具调用和 response chain；第三方兼容服务不支持完整 Responses 协议时自动回退 Chat Completions，修复最小探测成功但实际 Agent 请求失败的问题（[#73](https://github.com/Coffeiz/gugu-workspace/issues/73)）。
- **Admin Agent 用量视图**：新增排除开发者、包含 BYOK 过滤，以及日/周/月视图；日视图按小时展示，周/月按自然周期展示，并统一统计时区与当前周期边界。

### 修复

- **Responses 前缀缓存统计与跨 run 复用**：正确记录 Responses 返回的缓存命中量，并为固定 instructions 与工具 Schema 使用稳定的缓存路由键；LoopScope 现在能区分固定前缀、历史增长和真实 cache 命中，修复 Responses 模式长期显示 `0 cache` 的问题（[#73](https://github.com/Coffeiz/gugu-workspace/issues/73)）。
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
