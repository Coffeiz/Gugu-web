# Gugu-web 开发约定

修改代码前，根据工作领域阅读对应 skill：

| Skill | 路径 | 适用场景 |
|-------|------|---------|
| frontend | `agentskills/frontend/SKILL.md` | Vue/TS 前端开发 |
| backend | `agentskills/backend/SKILL.md` | Node.js 后端开发入口（转到 node-webui） |
| node-webui | `agentskills/node-webui/SKILL.md` | Node.js/Fastify Web Host、Core、Gateway 与 Desktop 后端 |
| canvas-mind | `agentskills/canvas-mind/SKILL.md` | 画布/便签/Mind |
| design | `agentskills/design/SKILL.md` | UI 视觉与交互规范 |
| testing | `agentskills/testing/SKILL.md` | 写/改测试 |
| release | `agentskills/release/SKILL.md` | 发版、PR 合并、版本 tag、CHANGELOG、生产部署 |
| local | `agentskills/local/SKILL.md` | 使用本地开发机、代理和 devserver 连接信息 |
| loopscope | `agentskills/loopscope/SKILL.md` | LoopScope trace、Collector、上下文观测与脱敏边界 |

完整设计文档见 `agentskills/design/references/`。历史开发文档见 `docs/development/`。

## 共享层优先

- 所有功能和修复先检查共享实现及受影响入口。跨端通用的业务规则、数据契约和校验在共享包中维护，通用组件和交互在共享 UI 层维护。
- Web、桌面和其他宿主复用同一份共享实现。只有平台专属能力放在宿主适配层。修改共享能力后，核对各端及 Agent 等实际调用入口。
- 相同配置下，已验证的 IM 主人（私聊、群聊）与 Web、桌面主会话共享工具和模型支持范围。禁止按厂商或模型在宿主中另设渠道黑白名单。确有渠道能力或安全限制时，须先明确依据，在共享策略层统一处理，并覆盖主人和普通成员的权限回归。新增生图厂商须验证双端主会话、IM 私聊及群聊的工具发现与调用。

## 本地开发机信息

- 本地开发机、devserver、代理、Mutagen 和权限操作相关信息统一以 `agentskills/local/SKILL.md` 为准，不在本文件或其他 Git 跟踪文件中重复记录。
- Git 跟踪文件中的报告、开发记录、PRD、测试说明和示例不得包含本机或服务器的详细环境信息：包括真实 IP/内网 IP、用户名、SSH 登录目标、绝对家目录/工作区/数据目录、代理地址及可定位到具体机器的主机名与端口组合。需要描述环境时统一使用 `devserver`、`本地测试环境`、`测试代理` 等代称；路径使用仓库相对路径或 `<devserver仓库根目录>`、`<devserver数据目录>` 等占位符。测试网络地址仅可使用明确的合成示例值，不得复用真实环境地址。
- 密码、Token、API Key 等凭据只从本机安全存储或用户临时提供的环境变量读取，不写入仓库、命令、日志、提交记录或同步文件；本地运行信息不会作为凭据保存到 Git。

## Admin 前端拆分约定

- 修改 `apps/ui/src/web/views/Admin/**/index.vue` 时，不得只继续堆叠模板、样式或业务逻辑；如果触及已有大入口文件，应顺手把可独立的模块、弹窗、表单区块拆到 `components/`，把状态与异步流程拆到 `composables/`，把请求和纯逻辑拆到对应 service/utils。
- 新增 Admin 功能优先创建独立组件或 composable；`index.vue` 只保留页面布局、模块组合和流程调度。
- 拆分时保持现有 design token、权限边界、数据流和测试覆盖，不为了拆分引入无必要的全局状态或重复 API。

## 共享包源码规范

- `packages/*` 的业务实现和 Worker 使用严格 TypeScript，放在 `src/`。公开类型从实现生成，禁止为自有 JS 实现并排手写声明。缺少上游类型的第三方模块只声明实际使用的契约。
- 编译发布的包通过 `exports` 指向 `dist/`，不提交构建产物。改入口时同步检查开发监听、测试、Web 镜像及桌面打包。测试、构建、开发、运维与生成器统一使用 `.ts`。Node 直跑脚本仅使用可擦除类型语法，显式写出相对导入扩展名。
- 运行 `corepack pnpm check:shared-ts` 检查仓库源码及导出边界。仅保留检查器逐项列出的浏览器静态 Worker、Stryker 配置、生产入口与 LoopScope 独立文档工具。共享包构建后运行 `corepack pnpm typecheck:scripts`，桌面及 Vite 专属脚本另由各端类型检查覆盖。

## Node 开发监听约定

- 日常开发优先使用 `corepack pnpm --filter @gugu/webui dev` 监听源码和共享包，不要因每次编辑而手动运行全量 build。仅首次缺少共享包制品、资源生成、发布或需要验证生产构建时执行对应构建。
- 监听会重启 Web Host；运行中的 Agent 任务和请求可能中断。修改共享包后应确认监听编译成功，不能用旧制品掩盖编译错误。
- 新后端功能、缺陷修复、测试和架构演进均以 `apps/web-host/`、`apps/desktop/` 与 `packages/` 中的 Node.js 实现为目标。历史行为以可运行的 Node 契约和测试记录为准，禁止恢复平行后端、兼容桥或运行时回退。

## 调试原则

- 不用 fallback/兜底掩盖真实错误，先定位根因。
- 连续 2–3 轮静态推理仍无法定位时，改用运行时日志、性能 trace 或录屏验证。
- 探针只用于定位问题，验证后必须清理，不要带入提交。

## 测试质量约定

- 测试优先保护用户可观察行为、业务不变量和安全边界；单测可以针对具体函数，但应验证其契约、边界和结果，不锁定无关的实现写法。
- 选择能真实验证目标行为的最低测试层级：纯规则用单测，组件交互和数据流用集成测试，关键跨系统路径用少量 E2E；不得用源码字符串断言替代运行时行为验证。
- 源码/结构断言仅用于架构、安全、依赖边界等难以通过行为测试表达的约束，并应断言高层不变量，避免绑定具体文案、选择器或代码片段。
- 领域规则存在可表达的普遍性质时，可考虑性质测试；缺陷涉及多步状态组合时，可考虑模型/状态序列测试。它们是针对合适领域的补充方法，不是示例测试或单步行为测试的通用替代品。
- 新增或调整测试时，说明它防止的具体回归，并检查：行为错误时测试是否会失败；语义等价的实现重构是否会造成无关失败。
- 清理低信号测试应渐进进行；删除或合并前确认替代覆盖，并保留越权、数据隔离、持久化、缓存、上下文顺序和错误脱敏等边界测试。详细标准见 `agentskills/testing/SKILL.md`。

## 安全规范

- 聊天正文、附件名和用户输入不得写入可见日志；使用 `@gugu/log` 的指纹、字段白名单和诊断日志接口，遵循 `agentskills/node-webui/SKILL.md`。
- 可见错误必须走 Node Host/Core 的统一错误映射和脱敏；原始异常只允许进入受限诊断日志，不得写入常规日志或用户响应。
- 跨用户读写由可信 owner 上下文和 Core/Host 的 owner 限定端口执行；不得仅凭请求参数中的 owner/id 查询其他用户数据。
- destructive 工具必须声明 `destructive: true` 并接入 `confirm` 确认门。
- 外部请求复用 URL 安全校验，禁止自动跟随未经校验的重定向。
- 不得把 token、密钥或凭据写入 URL、日志或 Git。
- 排查真实故障时看到的真实用户名/昵称，写代码、测试、commit message 或文档时一律换成虚构占位名（如"小北"/"moon_小北"），不得把真实用户名写进 Git 历史。

## 用户运行配置保护

- `apps/web-host/config.override.json`、`apps/web-host/.env`、Desktop 的运行配置及 devserver 上对应配置属于用户数据，默认只读。历史安装遗留在工作区的配置、数据和密钥同样受保护，不得随源码清理。
- Agent、测试脚本、诊断脚本、Mutagen 同步和部署流程不得擅自创建、清空、重写或用本地副本覆盖这些文件；测试必须使用临时目录或显式 mock 配置路径。
- 用户明确要求修改运行配置时，只修改指定字段，保留其他字段；写入必须使用原子替换并先校验 JSON，禁止把解析失败当成空对象继续写回。
- 任何配置迁移、恢复或重建操作都必须先生成带时间戳的备份，并在完成后校验数据库、LLM 预设和其他配置段仍然存在；不得在日志中输出密码、Token 或 API Key。

## 文件修改说明

- 每次新增、修改、移动或删除文件后，在该轮最终回复中列出本轮变更的文件，并用相对于仓库根目录的目录树展示其位置。目录树只包含本轮变更的文件及其父目录，并简要标注各文件的改动或操作类型。

## 语言与提交

- 注释、日志、用户文案、文档和 commit message 使用简体中文。
- Changelog 只记录简短用户可感知变化；详细排查过程按 `docs/devlog/README.md` 约定写入 `docs/devlog/` 下的独立记录。
- **不要每步改动都提交**。提交只在三个时机：① feature 全部功能经用户确认完成后；② bug 修复经用户确认生效后；③ 推送前统一提交。过程改动保留在工作区，方便用户查看 diff 与调整；任务指令显式要求分阶段提交时（如 /goal 写明"每阶段单独提交"）按该任务指令执行。

## 前端提醒组件规范

- 删除、重置、覆盖、停用等需要用户确认的操作，必须使用 `useConfirmDialog` / `confirmDialog` 和统一的 `ConfirmDialog` 组件。
- 禁止在 UI 源码中直接调用浏览器原生 `alert`、`confirm`、`prompt`；普通成功、失败和状态反馈使用 AppToast 或页面内提示。
- 新增或修改危险操作时，必须补充取消路径、确认文案 i18n 和原生弹窗扫描回归。

## 发版与 PR 规范

- 发版、PR 合并、打 tag、CHANGELOG 与生产部署的操作规范见 `agentskills/release/SKILL.md`；流程细节以 `docs/ops/release.md` 为准。
- **未经用户授权不得主动触发 GitHub CI**（含 PR workflow、补跑重跑）：CI 不随 PR 自动触发（省 Actions usage），何时触发、触发哪些 workflow 由用户决定；合并前的两 workflow 全绿要求见 release skill。

## Git 提交完整性

- **禁止用 `--force` / `--force-with-lease` 覆盖远端分支历史**。远端历史是追查依据，覆盖后难以回溯。
- **禁止未经用户确认直接执行 `git fetch`**。需要检查远端状态时，先说明是否可能涉及历史重写，并询问用户是否允许 force/force-with-lease；未获允许时只采用保留历史的方案。
- GitHub、Git fetch、Git push 和 `gh` 操作使用 `agentskills/local/SKILL.md` 中的当前会话代理配置。
- 本地与远端分叉时，获得确认后再 `git fetch` + `git rev-list --left-right --count` 分析差异。
- 若本地内容是最新的但历史不同步：优先把本地新增改动 **cherry-pick / 重新应用** 到远端分支上，保留远端既有提交历史，而不是重置 + 强制推送。
- 任何历史重写操作前，先创建备份分支（`git branch backup-<desc> <commit>`）。

## 统一页面加载样式

- 页面首次加载和路由等待统一复用 `PageLoadingState`，使用居中图标、加载文字及轻微呼吸动效；遵循减少动态效果偏好。
- `SkeletonGate` 保留 150ms 延迟。L2 外壳先呈现，后台刷新保留已有内容，不显示整页加载状态。
- 不再新增左上角单行加载提示或各页面独立的加载动画。局部操作保留按钮忙碌态，分页加载不替换整页内容。
