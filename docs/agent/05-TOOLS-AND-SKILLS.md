# 工具与技能

[目录](00-INDEX.md) · [English](en/05-TOOLS-AND-SKILLS.md)

模型需要知道哪些工具可用、参数怎么填，以及操作何时真正生效。技能提供操作说明，宿主和共享注册表决定执行权限。

## 从模型声明到执行回执

```mermaid
flowchart TD
  A["已授权定义"] --> B["目录与工具声明"] --> C["模型调用"] --> D["参数校验"] --> E["执行时授权"] --> F["执行与回执"]
  E["执行时授权"] --> G["待确认"] --> H["确认后复核"] --> F["执行与回执"]
```

图中只画通过校验的路径。排查时对照原始参数、归一化记录与执行参数。例如 `session_id` 从数字字符串转换为整数时，目标解析与摘要必须使用一致的规范值。无法解析、越权或目标变化时停止执行。

[调用计划](../../packages/core/src/agent/runner/tool-plan.ts)负责同轮的串并行分组。[持久投影](../../packages/core/src/agent/runner/tool-projection.ts)决定哪些参数与结果可以保存。模型输入、用户看到的摘要及业务回执可能不同，核对副作用时以业务记录为准。

## 从注册到执行

1. 在 [tools/](../../packages/core/src/agent/tools/README.md) 的领域组定义工具、参数、执行端口和副作用分类。宿主提供当前平台可以执行的端口，场景再依据可信身份、配置和授权限制可见范围。
2. [capabilities/](../../packages/core/src/agent/capabilities/) 从本轮可用定义生成工具声明和可检索目录。`search_tools` 可以按名称或关键字发现工具。精确名称被拒绝时，先核对该 Run 的目录和权限，再看模型绑定及宿主端口。
3. 工具简介用于发现。需要完整参数时按返回的 Schema 调用。执行器会重新校验能力、参数、取消状态和执行权。需要确认的操作必须绑定具体目标和可信确认。预授权工具仍需通过实时授权。
4. 返回结果时保留调用关联。写入结果未知时查询回执和目标状态，避免重复写入。原始异常和凭据不得进入可见错误。

## 自动批准与删除

桌面和 Web Host 在共享确认门内判断可恢复的删除。自动模式允许移入回收站、恢复文件或目录、软删日历事件和删除可撤销的用户技能。联系人、画布及其便签和关系、知识条目、永久删除仍需确认。切换模式不会批准已弹出的请求，也不会扩大工具可用范围。详见[删除操作的确认门](../../packages/core/src/agent/tools/README.md#删除操作的确认门)。

## 同轮调用如何排队

[注册表](../../packages/core/src/agent/tools/registry.ts)逐项判断调用能否并行。并发上限默认 5，配置值必须是 1 到 128 之间的整数。这个上限约束同一计划中的并发执行数。

| 输入 | 调度决定 |
| --- | --- |
| 未知或停用工具、解析失败、参数不是对象 | 放入串行集合，派发时再返回具体错误 |
| 声明为破坏性、需要交互、或调用 `ask_user`、`agent_wait`、`manage_mcp_servers` | 放入串行集合 |
| 其余调用 | 可并行，仍需逐项核验权限和参数 |

例如同一轮包含 6 个符合并行条件的查询和 1 个 `ask_user`。默认配置下最多同时执行 5 个查询，第六个等待空位，提问留在串行集合。只有串行项时整轮采用串行计划。若后一个调用依赖前一次读取结果，应先取得该结果再发起下一轮。

## 技能来源与目录

[技能规范](../../packages/core/src/agent/skills/README.md)约定内置技能随 Core 发布。文件技能以 `SKILL.md` 为入口，通过 frontmatter 声明 `name`、`description` 等信息。`use_skill` 按需读取已授权正文；`related_tools` 提供提示，不能授权工具。

| 来源 | 用户数据根目录下的位置 | Web Shell 只读视图 |
| --- | --- | --- |
| 自建 | `.agent/skills/user/<slug>/` | `/skills/user/<slug>/` |
| ClawHub | `.agent/skills/clawhub/<slug>/` | `/skills/clawhub/<slug>/` |

桌面使用当前账号的实际目录。加载前后核对来源、启用状态和 owner；群聊不能借用主人的私有文件技能。创建、更新和删除走共享文件技能服务，保留文件事务及撤销记录。

## 媒体工具

读取已有媒体用 `view_media`，语音转写依赖宿主的转写配置。生成图片用 `generate_image`，需要配置可用的生图模型。排查工具缺失时，先检查当前账号启用的模型、宿主注入的能力和会话权限。参考图仍需校验附件或文件访问权。

## 跨会话工具

子任务的委派、等待与回投见[子 Agent](13-SUBAGENT.md)。

在具备相应端口与权限的主人会话中，可按以下顺序交接工作。列表能看到的会话未必能接收消息。

| 工具 | 输入与行为 |
| --- | --- |
| `session_list` | 用 `source` 或 `status` 筛选当前账号的会话。状态可选 `all`、`idle`、`running`、`waiting_confirmation`，逐项读取 `execution_phase`。 |
| `session_read` | 指定 `session_id`。默认读最近消息，或在 `query`、`before_seq`、`after_seq`、`around_message_id` 中任选一项。支持 `role` 过滤。根据 `has_more` 判断是否还有可展示消息。 |
| `session_send` | 指定目标 `session_id` 和去掉首尾空白后长度为 1–4000 的 `message`。通过归属与目标校验后直接投递，不弹二次确认。 |

列举和读取默认返回 20 项，最多 50 项。发送只面向本人其他普通会话和桌面端核验通过的 IM 私聊。禁止发给当前会话、群聊或内部子会话。相同来源、目标和内容在十分钟内再次投递会重放回执，不重复插入。收到回执后，可用 `session_read` 核对目标进展。详见[消息来源](09-MESSAGE-PROTOCOL.md)与[渠道送达](08-CHANNELS.md)。

## 验证

分别验证 Web、桌面、已验证主人的 IM 私聊与群聊，以及普通成员。新增能力时同时检查发现、完整 Schema、实际调用和撤权。涉及付费或外部写入的测试使用受控替身。检查 [LoopScope](11-LOOPSCOPE.md) 中的工具目录与实际请求即可验证发现链路。

## 源码入口

从注册表的 plan 与 dispatch 跟到单次调用。

[`tools/registry.ts`](../../packages/core/src/agent/tools/registry.ts) → [`runner/tool-plan.ts`](../../packages/core/src/agent/runner/tool-plan.ts) → [`runner/tool-execution.ts`](../../packages/core/src/agent/runner/tool-execution.ts)
