# Gugu 2.0 Core 与 Agent 解耦及 Worker 迁移计划

> 状态 · 待评审，尚未开始实施
> 范围 · Gugu 2.0 Desktop、WebHost 及两端共用的 Agent 运行时
> 依据 · Core 与 Agent 解耦及统一 Worker 架构提案与架构审查

## 1. 目标与交付边界

本计划分三次交付。先分离源码依赖和业务契约，再统一 Worker 进程入口，最后评审云端存储和 SaaS 调度。各阶段分别验收，可以停在已验收的形态继续运行。

| 决策 | 首期交付 | 后续评审 |
| --- | --- | --- |
| 业务操作 | Core 拥有领域规则、权限校验、业务事务和操作收据 | 按真实调用需求扩展业务契约 |
| Agent 执行 | Agent 拥有 Run、上下文、工具调度、交互状态和恢复 | 外部 Agent 接入另立计划 |
| Worker | Desktop 与 WebHost 共用入口、协议和运行时 | SaaS 容器及 Worker Manager 独立评审 |
| 持久化 | Desktop 沿用 SQLite，WebHost 沿用 PostgreSQL | 每用户 SQLite、独立卷及数据迁移须单独批准 |
| 部署 | 保留现行 Desktop 与 WebHost 部署形态，Worker 随宿主交付 | 独立发布和跨节点调度须有运维收益 |
| 对外接口 | 保留现行聊天、IM、任务、文件及设置入口 | GUI 与外部 API 的调整另行评审 |

现行进程、RPC 和存储契约都是迁移基线。Desktop 已经启动 Core 子进程，WebHost 已有 PostgreSQL Run 持久化和租约。首期优先搬迁已有实现和端口装配，保留现有调度、上下文、工具注册和权限语义。现有 Redis 队列及其他使用者按实际依赖盘点。

## 2. 目标架构与数据所有权

```mermaid
flowchart LR
  U[聊天、IM、定时任务] --> H[Desktop 或 WebHost]
  H -->|启动与运行协议| A[共享 Agent Worker]
  H --> C[Core 业务服务]
  A -->|业务契约与宿主传输| C
  A --> S[Agent 存储端口]
  S --> D[(Desktop SQLite)]
  S --> P[(WebHost PostgreSQL)]
  C --> B[(业务存储)]
```

| 边界 | 所有者 | 约束 |
| --- | --- | --- |
| 项目、任务、日历、联系人、笔记、画布等业务对象 | Core | Core 校验 owner、权限、资源版本和业务不变量 |
| 登录身份、可信渠道身份、凭证装配及进程生命周期 | Host | 从可信入口解析身份，协调启动、退出和重连 |
| Session、Run、事件、Checkpoint、队列、Interaction、Subagent 等运行状态 | Agent | 按 owner 隔离，原有提交、恢复和去重不变量保持有效 |
| Memory、RAG、附件元数据和文件字节 | 按现有生命周期与资源归属划分 | 阶段 0 逐项登记删除、授权、备份和引用关系后确定迁移范围 |
| 平台工具与沙箱 | 平台适配层 | 复用现有授权、审计及资源边界 |

源码按职责形成 Core 业务实现、共享业务契约、Agent Runtime、Worker 入口和宿主适配。先收敛公共入口，再按实际依赖图决定独立包数量。业务契约只导出请求、响应、错误、版本和可被两端验证的 schema。Agent Runtime 依赖业务契约及端口，Core 通过领域服务实现契约。宿主组装传输和存储适配器。SQLite 可以共用同一物理文件，各模块通过各自端口访问；迁移仍由现有迁移机制串行执行。

## 3. 迁移过程中的共同契约

### 3.1 业务调用、确认和收据

业务调用携带协议版本、方法、稳定操作 ID 及可验证的 Run 上下文。写操作在格式验证、owner 绑定、资源授权、确认核验之后进入业务事务。Core 以 owner 和操作 ID 定位收据，并绑定方法与规范化参数摘要。

- 同一操作 ID 与同一请求重试时返回原收据。同一 ID 对应不同请求时返回冲突。
- 可事务化的业务变更与成功收据同事务落盘。Agent 在首次发出请求前保存操作 ID，恢复时按该 ID 查收据或按原参数重试。
- 确认绑定资源、方法、参数、Run 和有效期。参数变化后重新确认。同一次确认的网络重试复用原操作 ID。
- 对外部发送和其他跨系统副作用，优先复用下游幂等键或状态查询。无法确认结果时进入“结果未确认”，保留可核对的记录，等待确认或明确的人工处置。
- 作用域凭证关联 owner、Worker、会话、Run、受众、权限和所有权代次。续签由宿主核验当前 Run 所有权。Core 在写入及确认消费时核验授权，旧代次请求按失去所有权处理。

验收故障点包括业务提交前、提交后回执前、回执后 Agent 检查点前，以及接管后旧 Worker 迟到提交。每个故障点都要有明确的业务条数、收据、Run 状态和用户可见结果。

### 3.2 Worker 协议与恢复

复用现有可用的 RPC、事件及错误映射。握手声明协议版本和能力，启动失败区分版本不符、迁移未完成、存储不可用和权限失败。宿主确认 Worker 可接单后再切换入口。

| 消息 | 恢复语义 |
| --- | --- |
| 启动 Run、取消、提交交互 | 使用稳定请求 ID。重试应返回已受理状态或既有结果 |
| Run 状态、确认请求、工具结果、最终消息 | 持久化后投递。重连根据 Run 和序号补发 |
| 流式正文增量、界面进度、心跳 | 可批量合并。重连以已保存的正文快照和事件序号恢复 |
| 暂停、排空、退出 | 先停止接单，再按阶段处理运行中的任务，最后释放租约和资源 |

关键状态变更、事件和 Checkpoint 在同一事务提交，或由验收证明等价的可恢复语义。Checkpoint 保存版本及已处理序号，写入同时校验版本和租约。新 Worker 获取更高代次后，旧实例无法提交运行状态或发起新的受控副作用。遇到已在外部发送的操作，按收据或结果未确认流程恢复。

退出时区分 Provider 请求、工具执行和交互等待。Provider 请求按现行能力取消或恢复。已提交工具结果按收据恢复。待确认交互保留其有效期和所属运行。未持久化的事件不得被当成已经交付的最终结果。日志只记录事件类别、脱敏标识、时延及分类错误。

## 4. 分阶段实施

### 阶段 0 · 基线盘点与验收冻结

- 列出 Desktop、浏览器预览、WebHost、IM 私聊与群聊、定时任务和子 Agent 的入口及调用图。对照现有 Core Host、Agent Run Store、租约、聊天收据和测试夹具。
- 建立数据清单，逐表记录所有者、owner 键、跨表事务、加密记录、附件引用、删除和备份策略。将索引等可重建数据与用户历史分开。
- 收集两端首字延迟、工具往返、恢复时间、并发 Run、SQLite 锁等待及空闲资源基线。测试使用合成账号和隔离数据库。
- 建立兼容性清单与故障注入矩阵。阶段 1 开始前明确负责人、目标版本和性能阈值。

**通过条件** · 每条入口都能指向权限、执行、状态和恢复责任方。已知差异有可执行的基线用例。阶段 0 只产出记录和测试基线，无运行时切换。

### 阶段 1 · 业务契约与源码解耦

- 选一个只读工具和一个可事务化写工具做纵向切片。沿用已有 Core 业务应用服务，在当前宿主内用同进程适配器接通业务契约。
- 固化参数校验、owner 绑定、确认消费、错误映射和执行收据。测试同一操作重发、参数冲突、不同 owner、撤销确认和提交后回执丢失。
- 将其他业务工具按领域迁移。逐项核对工具发现、参数、授权、结果卡片、文件打开和相同配置下的多端行为。保留同一共享工具定义。
- 抽离只依赖端口的 Agent Runtime。由宿主装配 SQLite 和 PostgreSQL 端口。对两端运行同一套契约测试，再移除旧内部导出和直接 Repository 依赖。

**通过条件** · 核心业务能独立构建与测试，Agent Runtime 可用测试端口独立运行。依赖校验覆盖源码、包导出和生产构建。两端使用现有持久化完成聊天及故障恢复。

**回滚点** · 按可发布提交回退代码，沿用同一存储。若新增收据结构，沿现有迁移规范使用双方可执行的共享编号和各自数据库步骤，在部署前验证旧版本仍可读取。

### 阶段 2 · 统一 Worker 入口与跨进程验收

- 将 Worker 启动、握手、请求调度、事件投递及退出收敛到共享实现。Desktop 复用现有子进程管理能力。WebHost 将 Agent Worker 纳入现有服务进程生命周期。
- 两端分别实现业务调用的宿主适配。Desktop 使用本地受控 RPC。WebHost 的进程间传输按现有部署约束选型，内部 HTTP 若被采用则仅向授权 Worker 暴露。
- Desktop 校验同文件写入竞争、WAL、事务长度、重复启动和应用退出。WebHost 校验 PostgreSQL 租约、Redis 投递、队列重领及进程重启。
- 在隔离环境覆盖打开应用、登录切换、手动取消、Provider 超时、提问等待、权限变化、子 Agent 等待、附件和流式重连。分别验证开发监听及生产制品。

**通过条件** · 两端通过同一协议套件。每 owner/会话的并发语义与基线一致。旧 Worker 恢复后无法提交。故障恢复后业务变更、Run 终态、消息和事件序号一致。生产启动和包体能正常部署。

**回滚点** · 暂停新 Run，排空或安全停机，核对未完成状态，再切回上一版使用同一存储的制品。验证两个版本共同支持的 Checkpoint 格式。每个 owner 只有一条接单链路。

### 阶段 3 · 分批发布与旧入口退役

- 先内部环境，再小批用户，再逐批扩大。每批记录版本、样本、观测窗口、成功率、租约丢失、事件缺口、重复副作用及恢复耗时。
- 在错误率超阈值、出现跨 owner 访问、业务重复写入或历史无法打开时立即停止扩大，按阶段 2 回滚点处置并保留诊断记录。
- 所有批次通过后移除迁移期间的选择入口及旧接线。更新架构图、运行手册和测试清单。

**通过条件** · Desktop 与 WebHost 均完成发布验收。WebHost 继续使用 PostgreSQL，Desktop 继续使用 SQLite。独立的 Worker 与业务边界已经可以维护。

### 阶段 4 · 独立评审云端 SQLite 与 SaaS 调度

在同一 Worker 实现上对比 PostgreSQL 与每用户 SQLite。使用相同负载验证空闲开销、启动速度、P95 延迟、并发写入、备份成本、节点迁移耗时和用户历史恢复。SaaS 环境另行验证卷挂载、节点调度、容器隔离和监控，明确 Worker Manager 的权限边界与责任人。

只有明确收益及通过以下门槛后，才制定生产数据转换批次。

- 记录可接受的数据丢失窗口（RPO）、恢复耗时（RTO）及按用户恢复能力。
- 演练节点永久损坏、旧实例仍存活、卷重挂载失败、备份恢复和重复调度。
- 对比 SQLite 卷方案与现行 PostgreSQL 方案的实际成本。结论允许继续保留 PostgreSQL。

## 5. 仅在批准改动云端存储后使用的切换手册

1. 在隔离环境用备份完整演练转换、校验和恢复。固定转换版本，输出仅含合成资源或聚合计数的验证报告。
2. 按 owner 分批。阻止旧入口接单，处理活跃 Run 和待确认副作用，冻结写入，记录高水位，生成经过还原验证的备份。
3. 转换到独立目标存储。除计数外，核对 owner 隔离、Session 与消息顺序、Run 终态、序号、Checkpoint、交互状态、工具收据、子 Agent 关联、Memory 以及附件的实际打开能力。为不可恢复的运行明确记录原因与用户提示。
4. 启动目标 Worker，在冻结期完成只读验证并测试旧 Worker 写入被拒绝。核对通过后开放写入并记录切换时间及高水位。
5. 开放写入前发现异常时，撤销目标所有权后恢复源端。开放写入后的回退须先冻结目标写入，保全新消息、确认、业务收据及附件，再用已演练的回灌流程恢复源端。无法可靠回灌时暂停回切，在目标存储修复并恢复服务。
6. 观察期内保留旧数据及转换工具，持续验证备份可恢复。观察通过且完成退役审批后，再按清单清理旧 schema、队列状态和制品。

## 6. 验收矩阵

| 验收面 | 验证方式 |
| --- | --- |
| 依赖方向 | 独立构建、包导出检查及依赖检查 |
| 业务一致性 | 读写工具对照、跨 owner 拒绝、确认重放、重复请求及事务收据 |
| Run 恢复 | Provider 返回前后和工具提交前后分别中断，核对恢复结果及可见状态 |
| 跨进程 | 启动失败、频繁重启、协议不匹配、事件丢失补拉、旧租约接管 |
| 产品入口 | Desktop、WebHost、IM 私聊及群聊、定时任务和子 Agent 的正常路径与异常路径 |
| 数据完整性 | SQLite 和 PostgreSQL 隔离数据库、历史附件读取、备份与恢复演练 |
| 交付与性能 | 开发监听、桌面打包、WebHost 镜像及阶段 0 确定的性能阈值 |
| 可观测性 | 脱敏错误、恢复分类、可关联事件，以及业务数据和凭据不进入可见日志 |

每阶段交付评审记录、基线对比、测试结果、已知风险及下一阶段准入结论。跨端数据库变更采用统一编号、共享契约和校验，SQLite 与 PostgreSQL 各执行适配步骤。源码实施、数据库操作、流水线触发与发布待单独安排。

## 7. 仓库定位

- [Desktop Core 子进程启动](../../apps/desktop/src/main/core-host.ts)
- [WebHost Run 存储](../../apps/web-host/src/modules/agent/run/store.ts)
- [WebHost Run 租约](../../apps/web-host/src/modules/agent/run/lease.ts)
- [共享聊天收据](../../packages/core/src/agent/run/chat-receipt.ts)
- [共享 SQLite Agent 运行时](../../packages/core/src/agent/run/sqlite-runtime.ts)

## 8. 目标目录与迁移映射

下图是完成阶段 3 后的目标布局。目录名用于明确归属。阶段 0 应把现有文件逐项填入迁移清单，以仓库当前路径为准。已有领域模块保留其内部布局。独立包使用严格 TypeScript、`src/` 源码和 `dist/` 导出，公开声明由构建生成。

```text
apps/
├── desktop/src/main/
│   ├── core-host.ts                       Core 子进程与业务服务入口
│   ├── modules/agent/
│   │   ├── launcher.ts                    共享 Worker 的桌面进程适配
│   │   ├── ipc.ts                         Renderer 与 Worker 的边界
│   │   ├── business-api.ts                本地业务契约传输和授权装配
│   │   ├── events.ts                      续订及桌面 UI 事件转发
│   │   └── storage/                       SQLite 端口装配
│   ├── modules/auth/、modules/im/          身份与即时通信
│   └── startup/lifecycle.ts               宿主生命周期
└── web-host/src/
    ├── modules/
    │   ├── business/                      业务契约的内部入口与适配
    │   ├── agent-api/                     聊天、会话、交互及流式事件入口
    │   └── auth/、admin/                   现有账户及管理入口
    ├── agent/
    │   ├── launcher.ts                    共享 Worker 的 Node 进程适配
    │   ├── registry.ts                    Worker 索引与分配
    │   ├── lifecycle.ts                   健康检查、排空和异常恢复
    │   └── storage/                       PostgreSQL 端口装配
    └── workers/                           现有队列及后台消费者

packages/
├── core/src/
│   ├── domain/、application/、data/        业务规则、服务及数据端口
│   └── projects/、tasks/、calendar/、notes/、canvas/、contacts/、
│       workspaces/、files/、notifications/  各业务领域
├── business-contracts/src/
│   ├── operations/、schemas/              业务方法及请求响应校验
│   ├── errors/、auth/                     错误、能力及确认契约
│   └── index.ts
├── agent-runtime/src/
│   ├── engine/、runner/、context/、providers/
│   ├── tools/、capabilities/、interactions/、security/
│   ├── sessions/、run/、subagent/
│   ├── skills/、memory/、reflection/、rag/、knowledge/
│   ├── ports/                             存储、业务、宿主和 Provider 端口
│   └── index.ts
├── agent-tools/src/
│   ├── business/、files/、email/、im/
│   ├── search/、shell/、mcp/、registry/
│   └── index.ts
├── agent-protocol/src/
│   ├── worker/、events/、codecs/
│   └── index.ts
├── agent-worker/src/
│   ├── bootstrap/、lifecycle/、health/、recovery/
│   ├── transport/                         共享 RPC 请求和事件适配
│   └── entry.ts                           两端共用的一套 Worker 入口
└── database/、auth/、sync/、gateway/、sandbox/、search/、scheduler/
                                            现有基础能力，按仓库实际包布局复用
```

原提案中的 `agent-storage-sqlite` 作为未来有独立复用需求时的提取目标。首期可在现有数据库包中维护迁移，在宿主适配层装配端口。该包如独立，目录覆盖 repositories、checkpoints、events、memory 和 transactions，数据库 schema 及版本仍由统一迁移机制管理。原 `agent-hosts/{desktop,webhost,saas}` 代表宿主适配边界，Desktop 与 WebHost 适配先放各自应用；出现实际共享调用方后再提取公共包。SaaS 适配及 Worker Manager 的落点由阶段 4 确定。

| 当前入口或实现 | 目标归属 | 阶段 |
| --- | --- | --- |
| `packages/core/src/agent/runner`、Run Loop、Context 与恢复逻辑 | Agent Runtime，保持现有算法和检查点语义 | 1 |
| Core 与 Host 内直接查库的业务工具 | Agent Tools 调 Business API，Core 应用服务执行业务 | 1 |
| Desktop SQLite Agent Run 适配、WebHost Run Store 及租约 | 现有存储实现经 Agent 端口装配，保留两种数据库 | 1–2 |
| Desktop `core-host.ts` 与 `packages/core/src/runtime/worker.ts` | 按职责划分 Core 数据服务与 Agent Worker，保留受控本地进程通信 | 2 |
| WebHost `src/startup/workers.ts` 与 `src/workers/` | 保留投递和后台消费职责，Run 执行与恢复调用共享 Agent Worker | 2 |
| IM Gateway、定时任务、UI 会话 API | 现有入口经统一运行协议通向同一 Agent Runtime | 2–3 |

依赖验收应验证 `Core → Business Contracts ← Agent Tools`，Worker 依赖 Runtime 与 Protocol，Host 依赖公共入口并注入具体适配。Agent 禁止导入 Core Repository、Core 数据表和业务实现。Core 禁止依赖 Agent Runtime 或 Agent Storage。协议包可以引用公开契约类型，避免通过运行实现间接加载 Host。验收同时覆盖 TS 声明、开发监听、测试入口、Web 镜像和桌面打包。

## 9. Worker 接口与部署细则

### 9.1 启动器与配置

宿主统一提供 `start(config) → handle`、`status(handle)`、`stop(handle, deadline)`。句柄记录实例身份和生命周期状态，具体进程管理由宿主实现，Runtime 只接受已注入的端口。

| 配置域 | 所需字段或语义 |
| --- | --- |
| 实例 | Worker ID、协议范围、宿主类型、已绑定的 owner 或可信 owner 路由范围 |
| 存储 | SQLite 路径或 PostgreSQL 适配选项，迁移版本与健康检查 |
| 业务调用 | 传输类型、受控端点、短时能力凭证或宿主注入的签发器 |
| 运行能力 | Provider 配置引用、工具目录、技能、沙箱能力和受限文件根 |
| 限额 | 实例和 owner 的并发 Run 上限、空闲超时、资源配额与退出期限 |

配置携带引用或短时凭证。长效登录令牌由宿主管理，进程参数、启动日志和协议诊断也应遵守凭据保护。单用户 Worker 与多用户 Worker 都能使用统一协议，部署粒度按资源基线和隔离需求选择。

生命周期依次经历启动、初始化、恢复、可接单、执行、排空、停止。初始化期间可以报告健康与失败原因。迁移状态不满足时保持无法接单，由宿主协调迁移。恢复按 run phase 区分已完成业务写入、在途工具、Provider 结果、待确认交互和子 Agent 等待。退出到期时记录未完成工作及恢复所需状态，下一实例接管后续跑或标记待核对。

### 9.2 协议操作和错误

Envelope 包含 `protocolVersion`、`type`、`requestId`、`ownerId`、可选 `sessionId` 和 `runId`、`timestamp` 与类型化 payload。响应回送请求 ID。持久化 Run 事件另有序号与事件 ID。接收端从可信连接或授权上下文核对 owner，把消息中的标识视为待校验字段。实际消息名优先复用现行协议，下表规定必须覆盖的语义。

| 操作 | 契约 |
| --- | --- |
| Worker 握手、健康检查、排空及关闭 | 版本匹配、能力探测、停止接单、进程退出结果 |
| 会话列表、详情、删除 | owner 校验，删除保留消息、附件及关联资源的现行处理 |
| Run 启动、取消、恢复 | 请求去重，状态冲突清晰，取消可重试，恢复按 Checkpoint 阶段选择动作 |
| 交互提交 | 校验所属 Run、交互版本及确认范围，返回稳定回执 |
| Run 事件订阅与退订 | 以最后确认序号续订；遇到过期游标时提供可重建状态的快照 |
| Worker 就绪、Run 进展与终态、Worker 失败 | 复用现有 Agent Run Event 及脱敏错误分类，终态与持久化一致 |

单连接设置排队和输出上限。断连时请求可能已经提交，调用者按请求 ID 查状态。慢消费者可断开并从持久化游标恢复。大附件通过授权引用、受控文件读取或对象存储传输。运行协议承载元信息。

### 9.3 三端部署与原提案备选

| 平台 | 阶段 3 目标 | 阶段 4 备选 |
| --- | --- | --- |
| Desktop | Electron 负责 UI 和生命周期，本地 Core 处理业务，共享 Node Worker 处理 Agent。IPC 桥仅暴露批准的方法。Core 与 Agent 默认继续共用 SQLite 文件 | 如果写锁竞争影响前台，在隔离环境验证拆成业务库与 Agent 库，再制定转换和关联引用方案 |
| WebHost | Fastify 负责鉴权、HTTP 和流式转发，宿主管理共享 Worker，PostgreSQL 持久化 Run，现有队列承担投递 | 按用户目录和负载评估每用户 Node Worker 与 SQLite。需额外验证备份、运维和资源上限 |
| SaaS | 复用 Runtime、Protocol 和业务契约。部署改动独立立项 | Worker Manager 调度用户容器和持久卷；用户可绑定节点以减少搬迁。控制面独占容器管理权限，业务 API 和普通 Worker 无 Docker Socket |

普通 Node 子进程共用宿主权限和内核。Shell、Computer Use 与用户代码继续经过现有授权和独立沙箱边界。WebHost Registry 记录实例、owner 路由、健康、接单和排空状态。IM、定时任务、活跃工具与长期 Run 算作活跃，空闲回收需检查这些来源。SaaS 备选使用持久卷保存运行状态，附件、图像及产物存储独立，容器按最小权限部署。固定节点需要配套接管、卷所有权、恢复和旧代次写入阻断。

## 10. 工具与数据迁移清单

工具走统一链路，即模型发出调用、工具注册表选择定义、schema 校验、权限及确认、端口执行、归一化结果回到 Runtime。项目、任务、日历、笔记、联系人及工作区工具通过业务契约访问 Core。文件、邮件、IM、搜索、Shell、MCP 与 Computer Use 的工具定义共享，Host 注入实际能力。分批迁移时记录每项工具的输入、读取或写入分类、资源归属、确认方式、错误和幂等策略，覆盖 Web、桌面、IM 主人及普通成员的授权差异。

| 数据组 | 校验方法 |
| --- | --- |
| 业务项目、任务、日历、笔记、画布、联系人、权限 | 按 owner 比对主键、归属和关联，验证通过业务 API 仍可查询 |
| 会话、消息、Run、事件 | 比对顺序、消息引用、Run 终态、最后序号及分页结果 |
| 未完成运行、检查点、交互与子 Agent | 按历史 phase 分组恢复，检查确认有效期、父子关系、去重和加密状态可读性 |
| 技能、Memory、反思、RAG、知识相关记录 | 验证 owner、可见性、目录和索引来源，确认重建数据的范围及耗时 |
| 图片、附件和生成文件 | 核对授权与引用目标，抽样验证旧消息中的实际读取及打开 |

如阶段 4 批准一次性数据转换，转换器要支持按 owner 重试、报告已转换进度和失败原因。校验记录持久化前排除正文、路径中的个人信息和凭据。原提案的“不保留长期兼容层、完成后删除转换工具与旧 schema”是退役目标，按第 5 节在验收和保留期完成后处理。

## 11. 原提案到本计划的对照

| 原提案主题 | 落点 |
| --- | --- |
| Core、Agent、Host 独立职责，复用而非重写 Harness | 第 1、2、8 节 |
| 独立包、依赖方向、类型导出、运行时和工具目录 | 第 8、10 节 |
| 数据所有权、Desktop 共用 SQLite、不同平台数据库 | 第 2、4、9、10 节 |
| 共享 Worker 配置、启动器、生命周期和事件恢复 | 第 3、9 节 |
| Desktop IPC、WebHost/SaaS 内部 HTTP、身份、确认 | 第 3、4、9 节 |
| WebHost Node 子进程、SaaS 容器和每用户 SQLite | 第 4、9 节，SaaS 与云端存储留待决策 |
| 九步实施、数据转换、旧架构退役 | 第 4、5、10 节，改为分阶段验收 |
| 并发、fencing、断线、工具幂等、性能和回滚 | 第 3、4、5、6 节 |
