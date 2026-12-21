# 子 Agent 工具

组入口见 [index.ts](./index.ts)。[工具开发规范](../README.md) 定义共同的参数校验、能力装配、授权和错误处理。

## 返回与权限

输入参数只定位当前父子关系，身份取自可信 Run。`spawn` 返回子运行记录及状态，`agent_inspect` 返回运行清单或轮次活动。未读消息与报告由运行时注入，详见[等待与回投](../../../../../../docs/agent/13-SUBAGENT.md)。

## 工具契约

### `agent_message`（子 Agent）

向委派当前任务的父 Agent 发送消息。

输入为 `sendToParentInput`，执行类型为 `write`。见 [工具定义](./index.ts#L43)。

### `agent_message`（父 Agent）

用 spawn 创建目录中的子 Agent（Searcher 的 agentId 为 builtin:searcher），用 send 向短 ID 对应的子运行追加消息。委派文件或目录时，在 resourceRefs 中提供本轮已授权的路径引用键。

输入为 `messageInput`，执行类型为 `write`。见 [工具定义](./index.ts#L48)。

### `agent_wait`

传入 spawn 返回的 `childId`。支持后台等待的聊天会立即返回子任务状态，待当前工具轮结算后结束主 Run，用户可以继续发消息。可选 `timeout` 为 1 到 600 秒。子任务完成或期限到达时会发送状态回执，超时不会中止子任务，正文由子任务回投单独交付。尚未接入后台唤醒的通道仍使用可恢复的原 Run 等待。该工具仅向父 Agent 开放。

子 Agent 的消息与报告由运行器注入主 Run，上下文无需通过信箱工具轮询。

### `agent_cancel`

请求取消指定子运行。

输入为 `childInput`，执行类型为 `write`。见 [工具定义](./index.ts#L54)。

### `agent_inspect`

列出子运行，或查看指定子运行的当前活动。可用 round 精查单轮，或用 lastRounds 查看最近 1 至 5 轮。

输入为 `inspectInput`，执行类型为 `read`。见 [工具定义](./index.ts#L56)。
