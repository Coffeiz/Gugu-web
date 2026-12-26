# PRD-LLM-36：Responses 持久推理与时限续接

> 状态：🔲 方案待实施。现有 Responses 支持部分私有推理续接，尚未实现持久时限、托管时钟与完整回放。
> 创建：2026-12-26
> 最近更新：2026-12-26
> 所属层：Model Gateway、Core 执行上下文、GuguChat
> 关联模块：[Gateway](../../packages/model-gateway/README.md)、[Responses](../../packages/model-gateway/src/providers/openai/responses.ts)、[历史投影](../../packages/model-gateway/src/providers/openai/history.ts)、[推理强度](../../apps/ui/src/shared/components/common/gugu-chat/composer/useChatReasoning.ts)、[推理等级滑条](../../apps/ui/src/shared/components/common/gugu-chat/composer/ChatEffortSlider.vue)
> 关联文档：[目标任务生命周期与续跑](PRD-AGENT-7-目标任务生命周期与续跑.md)、[上下文与子 Agent](PRD-AGENT-8-可组合上下文与子Agent运行时.md)
> 协议依据：[OpenAI Persistent reasoning](https://developers.openai.com/api/docs/guides/persistent-reasoning)，2026-12-26 核对。此能力处于 Beta，发布前须复核。

## 0. 实际状态

| 能力 | 状态 | 说明 |
| --- | --- | --- |
| 会话内模型选择和推理强度 | 🟡 部分完成 | 有现有选择器，缺少互斥的持久模式和本次目标授权 |
| Responses 历史 | 🟡 部分完成 | 现有 `openai_responses_reasoning` 主要保留 reasoning items。单独保存推理项无法还原时限、工具顺序和阶段 |
| 持久推理与过期恢复 | 🔲 待实施 | 缺少时钟项、截止时间、显式续期、隔离存储和真实 API 验收 |

## 1. 背景与目标

部分复杂目标需要模型跨多次工具调用反复尝试与验证。允许用户为一次目标显式选择 GPT-6.3 Astra 的持久推理能力。通用 Goal 决定执行许可、等待、停止与验收。Gateway 负责协议、时间项与可恢复历史。两者可以独立上线和关闭。

首版只在 Goal 模式开放，使用无状态 HTTP Responses。不开启服务端存储、Responses 后台轮询、WebSocket 续接或自动续期。既有普通聊天、定时任务、自动反思、摘要模型及受委派子 Agent 不继承本次选择。持久模式不赋予额外文件、网络、Shell 或外发权限。

## 2. 功能需求

### FR-PR-01：发现与显式选择

仅在共享能力解析器确认实际路由支持 Responses、目标模型持久推理、托管时钟与无状态完整回放后提供选项。首批验证样例为 `gpt-6.3-astra`，不作为运行时白名单。协议兼容声明、展示名称相同、支持最高推理等级均不足以开启。以实际 Provider、模型 ID、路由修订和权限组成能力键，复用现有 ProviderList 与 Gateway 能力合并入口。缺字段视为未知，禁止根据字符串猜测或静默试探付费请求。

**沿用 ProviderList 模型适配流程**

1. 模型能力由 ProviderList 维护。约定在规范模型的 `capabilities` 下新增可选布尔字段 `persistent_reasoning`，与 `reasoning` 并列。前者声明持续模式，后者沿用现有推理开关或档位数组。两者独立，禁止将 ∞ 写入档位数组。
2. [共享目录](../../packages/model-gateway/src/providers/providerlist/README.md) 的随包快照与在线更新使用同一字段。按厂商、服务和供应项 ID 精确匹配，通过 `model_ref` 关联规范模型。仅明确为 `true` 时进入线路校验，`false` 表示不支持，缺失或无法匹配表示未知。旧目录仍可使用普通推理。
3. [Gateway](../../packages/model-gateway/src/providers/registry.ts) 合并模型声明、协议实现、实际线路和宿主授权。持续模式不依赖常规档位数量。新增同协议模型只更新目录，适配器、宿主和前端均不另建持续模式模型 ID 清单。
4. 聊天模型目录在 `reasoningEfforts` 旁独立返回 `persistentReasoning`。仅当该值为 `true` 且处于 Goal 模式时显示 ∞。没有可选档位时仍可单独显示按钮。发送前由 Gateway 重新校验，不信任客户端传入的能力标记。

| 场景 | 呈现与操作 |
| --- | --- |
| 普通聊天或已知不支持 | 保持现有强度选择，隐藏 ∞ 按钮。已启用持续模式的目标若失去支持，在目标详情说明原因 |
| 新目标且支持 | 推理等级滑条右侧增加独立圆形 ∞ 按钮，默认未选中。滑条沿用当前会话、Provider 和模型的常规档位 |
| 点击 ∞ | 选中「持续模式」，滑条留在原位，保留原档位位置并弱化显示。模型入口的档位标记切换为 ∞ |
| 再次点击 ∞ | 退出持续模式，恢复原档位。直接操作滑条或点击档位也能退出，采用用户新选的等级 |
| 目标执行中 | 当前请求的模式和模型锁定。调整入口提示「暂停后修改」。暂停后切换须显示私有续接失效影响，保留公开进度和验收证据 |
| 路由或能力失效 | 暂停派发，显示「当前线路不支持持续模式」。可恢复原线路、明确选择常规继续或取消。不得自动换厂商、换模型或降档 |
| IM 主人 | 共用权限和能力。可通过 `/goal --persistent <目标>` 显式申请，确认摘要后才运行。`/goal -- <原文>` 对参数转义。普通成员不能借引用或群消息开启 |

选择仅绑定本次目标。取消草稿、换会话和新建目标均不沿用授权。切换到同名不同 Provider 时恢复该组合原有常规档位。Web 与桌面不新增模型配置页开关。宿主策略可关闭能力，不能替用户开启。

### FR-PR-02：持续模式入口与运行状态

**模型选择器**

```text
          GPT-6.3 Astra  ›
   ━━━●────·────·────·────·    ( ∞ )
```

- 复用现有推理等级滑条和吸附手感。∞ 与轨道垂直居中，间距用 `--space-xs`。按钮独立于刻度，拖到最高档或按方向键都不会误开持续模式。
- 选中时按钮使用实色圆底和反色图标，未选中时使用次要底色。切换时保持轨道宽度和按钮位置稳定。悬停提示与无障碍名称统一为「持续模式」，用 `aria-pressed` 表达选中状态，支持 Tab 聚焦及空格、回车切换。
- 选中 ∞ 只改变草稿。用户主动发送该目标时记录本次授权，不再弹出额外确认框。发送前切换模型或路由时清除选择。菜单和输入区均不展示窗口时长、费用提醒或额外模式标签。

**运行状态**

```text
修复导出并完成回归          ∞ 验证中    18:12
```

- 复用 AGENT-7 的目标入口，常驻区域仅保留目标标题、状态和时间。∞ 随状态显示。窄窗优先截断标题，状态和时间保持单行。用量、费用和操作按钮均不占用该行。
- 时间为本次推理窗口的剩余时间，按 `effective_until` 和服务端时间计算，以等宽数字 `HH:mm` 显示，向上取整到分钟。等待确认时显示「启动中」和 `--:--`，到期显示「已暂停」和 `00:00`。重连后校准时间，计时刷新不触发消息滚动、模型请求或读屏连播。
- 点击目标入口查看详情和操作。暂停、取消沿用 AGENT-7。到期后在详情提供「续期并继续」「改用常规模式」「取消目标」，仅用户主动选择续期才申请新窗口。正常完成后按 AGENT-7 收起入口。
- 原生时钟和时间提醒不展示为工具卡片。私有推理不进入消息流。错误原因和核对入口放在详情，沿用脱敏文案。支持亮暗主题、窄窗、分离窗口、减少动效及简中、英语、日语。IM 回复只提供必要状态与可信操作入口。

### FR-PR-03：模型时限与续期

推理时限只约束本次持久推理窗口。首次请求前校验用户同意，收到服务端截止后，以该截止与本次授权截止中较早者为准。后续请求、工具派发和恢复前均检查窗口。排队、等待工具和人工确认期间窗口照常计时。迟到结果可以落盘并结算用量，禁止直接启动下一动作。

| 事件 | 模型时限 | 本地处理 |
| --- | --- | --- |
| 首次 `activated` | 记录绝对截止 | 建立本次授权窗口。确认前不得假定持久能力成功 |
| 工具回执、执行中插话、重复请求无新时间项 | 沿用原截止 | 保持原授权截止 |
| 压缩后再次 `activated` | 同一截止不续时 | 比较 UTC 值，不按事件次数累加 |
| 真实用户在上一轮 final 后开启新回合，`turn_start` | 协议可发新窗口 | 新任务重新选择。当前目标没有续期许可时不得绕过之前批准的上限 |
| 用户明确续期，`updated` | 服务端给出新截止 | 更新本次推理授权，保留目标进度、验收证据和既有调用记录 |
| 自动跨 Run、应用重启、重新联网 | 不授予新时间 | 保持原授权截止。无法原样接续时暂停，让用户选择 |

例如模型窗口在次日 10:00 到期，后台测试在 10:15 才返回。系统保存测试结果，目标保持 `paused(provider_deadline)`。用户可以续期或切换常规模式，从剩余验收项继续，无需重建目标或重跑测试。常规模式不受该窗口约束。

## 3. 技术方案

### 3.1 能力与字段

以下为 Gugu 拟定的内部契约。外部 API 字段见 3.2。协议路由以实际请求为准。普通路径不增加时间项、不改缓存键。新能力默认关。

| 所属 | 字段、类型与初值 | 约束 |
| --- | --- | --- |
| 路由能力 | `persistent_reasoning: supported / unsupported / unknown`，默认 unknown | 需同时确认 `protocol=responses`、`hosted_clock=true`、`stateless_replay=true` 和允许的 `deadlines=["24h"]` |
| 目标创建 | `reasoning_mode: standard / persistent`，默认 standard | `persistent` 时禁止出现固定 `reasoning_effort`。单独保存原档位偏好，不写成新的推理强度枚举 |
| 目标授权 | `consent_id?, consent_at?, route_fingerprint?, policy_revision?, approved_until?` | 可信用户确认绑定目标版本、路由和本次推理窗口。首次请求前记录同意，首次确认截止后写入授权上界。重启不产生新同意 |
| 协议上下文 | `state_kind=openai_responses_persistent_v1, version=1, turn_id, sequence, checkpoint_version` | 单调序列与条件提交，区分同一 Goal 的不同 Provider turn。禁止由模型提供归属 |
| 绑定键 | `owner_id, session_id, goal_id, objective_version, run_id, model_id, route_fingerprint, access_scope_hash` | 服务端生成，读写全量校验。不同账号、凭据范围或路由不可复用 |
| 时间 | `deadline_at?, deadline_item_id?, deadline_reason?, last_clock_at?, renewal_count=0` | 时间按 UTC 毫秒，原始项目中保留 Provider 原值。deadline_reason 取 activated、turn_start、updated。所有可空字段初始空 |
| 运行状态 | `phase: requesting / active / awaiting_tool / expired / unavailable / closed` | 只描述协议。`expired` 映射 Goal 暂停，`unavailable` 映射能力阻塞。禁止覆盖用户停止意图 |
| 续接内容 | `history_ref?, history_digest?, tools_digest, instructions_digest, pending_call_ids[], last_response_id?` | 仅密文引用和完整性摘要。response ID 仅用于受限对账，不用于无状态续接。空待办列表默认 `[]` |
| 续期记录 | `operation_id, consent_id, previous_deadline, request_digest, outcome, new_deadline?` | outcome 取 pending、accepted、rejected、unknown。相同操作幂等，未知状态禁止自动重发 |
| UI 可见 | `mode, phase, deadline_at?, effective_until?, limiting_reason?, can_renew, can_switch, server_now` | `effective_until` 取用户授权和已知 Provider 截止的较早值。只返回公开投影，禁回传原始时间项或私有推理 |

复用 Core 私有 continuation 存储及 Run checkpoint。协议内容、待回传结果和敏感引用加密。现有版本不能安全承载时使用独立版本的密文载荷，禁止把内容写入 `session_context`、前端状态持久化或通用 Goal 事件。公开选择和授权元数据随目标持久化，两库共用版本和迁移规范。存量目标统一 standard，绝不推测曾经同意持久推理。

### 3.2 请求与输出契约

首版按[官方指南](https://developers.openai.com/api/docs/guides/persistent-reasoning)的无状态 HTTP 路径实现。示例为最小协议片段，生产请求还需带本次获准的业务工具和稳定指令。

```json
{
  "model": "gpt-6.3-astra",
  "store": false,
  "include": ["reasoning.encrypted_content"],
  "reasoning": {"experimental": {"persistent": {"deadline": "24h"}}},
  "tools": [{"type": "clock"}],
  "input": [{"role": "user", "content": "检查合成样例并验证结果"}]
}
```

1. 从第一轮起合并 `include`，去重保留已有允许项。序列化时彻底省略 `reasoning.effort`、`truncation`、`conversation` 和 `previous_response_id`。禁止同时使用 Conversations API 与 Responses 原生 multi-agent。Gugu 的子 Agent 走独立运行，不继承本轮持久历史。
2. 每次续接重发原有推理配置、业务工具和唯一一个 `clock`。工具清单或授权改变时先停止原链，禁止为缓存命中保留撤销权限。宿主不自行实现同名时钟，不消耗业务工具槽位。
3. 严格按 `response.output` 原始顺序存储每项，包括 `reasoning_deadline`、`current_time_reminder`、`clock_call`、`clock_call_output`、加密推理、助手 `phase`、函数调用及其他受支持项目。流式按输出序号拼装，重复帧去重，终帧完整输出为校验依据。缺项、冲突或未知不可回放项暂停，不丢项续发。
4. `clock_call` 和配对输出按 `call_id` 匹配，由 OpenAI 处理。仅对本地业务 `function_call` 执行授权检查与真实工具调用。工具派发前落库操作身份与参数摘要，成功后保存收据，再追加匹配的 `function_call_output`。
5. 同一 turn 的下一次 `input` 由此前输入、完整有序输出和新增回执组成。保持已发送项的字节语义，不把时间项转成普通消息。无新输入的状态核对仅在协议确认允许时执行，不能通过插入用户消息续命。

### 3.3 回放、压缩和故障

```text
用户选中 ∞ 并发送 → 校验执行许可 → 首次请求 → 保存有序输出及截止
                                          ↓
           继续请求 ← 配对回执已落盘 ← 业务工具获准执行
              ↓
      到期或无法完整回放 → 暂停 → 用户明确选择恢复方式
```

- 仅在同一授权和可恢复的 Provider turn 内重放。普通本地摘要不能替代无状态输出链。接近上下文上限时仅采用已验证可保留时间项和私有推理的压缩路径。未支持则先保存公开交接并暂停，禁止截断后伪装为续接。
- 自动跨 Run 只复用允许跨 Run 的状态，严格核对目标版本与授权。含 `ask_user` 私密回执的链限定原 Run。新 Run 只能使用公开目标与进度，若需另开推理窗口必须重新征得同意。
- 流式 `response.incomplete` 或非流式 `status=incomplete` 结合 `incomplete_details.reason=reasoning_deadline_exceeded` 映射为 `provider_deadline`。保留已有工具结果和用量，避免显示笼统「生成失败」。其他 incomplete 原因走各自错误映射。
- 工具完成时已过期，先保存收据并暂停。确认续期后在同一次原样回放中依次追加未提交的函数结果和下列配置项。已确认接受的结果不得重复追加。仅重复顶层 `24h` 无法延长旧窗口。HTTP 400 只有确认与过期相关才进入此分支。
- 连接中断、响应不完整或续期是否生效未知时停止自动派发。无状态 HTTP 不假设可远程找回响应。可用已落库收据核实的动作直接复用。无法确认的写入进入 `blocked(result_unknown)`。不会自动创建新的收费请求来猜测结果。
- 传输空闲时限、代理限制、Run 租约、Shell 硬时限均独立生效。设置持久时限不延长任一种超时。配额不足、用户暂停、撤权、凭据失效优先停止。仅在实际支持长连接或可恢复工具轮次的路径开放。后台响应轮询另行评估。

```json
{
  "type": "configuration_update",
  "reasoning": {"experimental": {"persistent": {"deadline": "24h"}}}
}
```

收到 `updated` 及新的绝对截止后提交续期成功。原本没有可续接回执或协议无法合法续期时，不展示续期按钮，改为「以当前进度开启新一轮」，明确提示会新建推理窗口。关闭模式只改变后续请求，不撤销既有计费。正常结束、目标删除、路由失效后释放不可再用的私有引用。

### 3.4 安全与观测

路由选择、权限校验和能力判断在共享层执行。通过宿主受控渠道解析凭据，绝不把 API Key、完整请求、原始响应、历史密文、用户正文或调用参数写进可见日志。观测限模式、协议阶段、脱敏路由指纹、计数、时限原因、用量与延迟。终端用户只能查看自己的公开投影。模型时钟不是可信授权时间源，使用宿主时钟与服务端截止做决策。

## 4. 验证与上线

| 范围 | 验收方式 |
| --- | --- |
| 请求快照 | 常规路径与原实现一致。持久请求不含 effort、truncation 或 Conversations 参数，时钟只出现一次，所有续轮重复正确设置 |
| 事件回放 | 合成乱序流、重复帧、时钟对、助手 phase、多个并行业务调用与压缩后 activated，核对顺序与回执一一对应 |
| 可控时间 | 等待后过期、普通 400、真正过期 400、用户续期、迟到 final、用户授权早于模型窗口到期分别验收。自动续期次数为零 |
| 安全 | 账号、同名模型不同路由、权限、目标版本改变或私密回执跨 Run 时，旧链复用次数为零。已提交外部动作重复执行次数为零 |
| 界面 | 最高档不触发 ∞，再次点击恢复原档位，直接选档退出持续模式。切换模型清除选择，未发送不授权。覆盖键盘、三语言、深浅色、窄窗与分离窗口 |
| 运行状态 | 标题、状态、时间单行显示。覆盖等待确认、运行、离线重连、到期与完成。计时跳变不影响消息位置 |
| 真实协议 | 有可用权限和费用授权时，在隔离环境用一项无副作用工具完成至少两轮真实请求，记录截止、回执、用量及普通强度对照。超时边界用合成事件验证，分别报告真实和模拟范围 |

先通过 Gateway 契约测试，再用共享 Core 集成和双宿主 UI 回归。宿主策略 `persistent_reasoning_enabled` 默认关闭，按已验证路由灰度。对照指标为通过率、完成耗时、输入与输出 token、缓存用量、超时率、恢复成功率和重复执行数。检测到跨用户泄漏、静默续期或重复写入时立即停用。关闭后拒绝新请求，已有目标在安全点暂停，保留收据，允许用户显式切换常规模式。禁止把持久链交给旧版解码器。

## 5. 风险与待确认问题

| 风险 | 影响 | 对策 |
| --- | --- | --- |
| Beta 字段变化或兼容网关过滤 | 截止丢失、错误计费 | 版本化能力、真机契约测试、缺失关键项立即暂停 |
| 无状态历史持续增长 | 请求成本与上下文压力 | 记录实际用量、提前检查、只接受可验证压缩 |
| 用户将 ∞ 理解为自动续期 | 到期暂停与预期不符 | 运行时展示剩余时间，到期保留进度，由用户选择如何继续 |
| 托管时钟与业务工具混淆 | 重复工具结果、协议失败 | 分流解析、配对校验、禁止本地代理时钟 |

首批开放的路由、可接受的成本差异与长连接条件以隔离实测为准。若普通模式已满足目标且持久模式没有可测收益，继续保持显式选择，不扩大默认范围。

## 6. 唯一实施 TODO

### P0 协议与能力

- [ ] `LLM36-001` Gateway 接入 ProviderList 随包与在线目录、路由校验及聊天目录投影。验收同协议新增模型无需改代码、无常规档位仍能启用、字段缺失或线路不支持时隐藏入口、撤销能力后拒绝旧选择，普通强度不变。
- [ ] `LLM36-002` Responses 驱动构建持久请求，验收首轮和续轮均满足参数约束。
- [ ] `LLM36-003` Gateway 解析时限和时钟事件，验收流式与非流式投影一致且不触发本地时钟调用。

### P1 私有续接与控制

- [ ] `LLM36-004` Core 与 Gateway 持久化有序历史，验收重启后可回放、私密链不跨 Run。
- [ ] `LLM36-005` Core 落地模型时限与异常分类，验收工具迟到、普通错误和过期各走正确分支。
- [ ] `LLM36-006` Gateway 接入用户授权续期，验收配置项顺序、原收据复用和重复点击防护。

### P2 体验与发布

- [ ] `LLM36-007` 共享 UI 接入 ∞ 按钮、档位恢复和标题行倒计时，验收跨模型与多窗口一致。
- [ ] `LLM36-008` 双宿主与 IM 接入可信控制和路由失效处理，验收普通成员无权启用或续期。
- [ ] `LLM36-009` 隔离环境完成真实协议与成本对照，验收保留实测范围、灰度阈值和回滚证据。
