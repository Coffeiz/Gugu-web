# 历史对话工具

组入口见 [index.ts](./index.ts)。[工具开发规范](../README.md) 定义共同的参数校验、能力装配、授权和错误处理。

## 返回与权限

搜索返回可读的会话标识和摘要；读取按该标识获取消息。会话读取、搜索与私聊绑定由可信宿主端口执行，不能用参数指定 owner。

## 工具契约

### `bind_web_session`

将当前账号的私聊绑定到本人已有网页会话，之后在此私聊继续该对话。

实现与返回契约见 [createImOwnerSessionBindTool](./index.ts#L16)。执行类型为 `write`。

| 参数 | 必填 | 类型与约束 |
| --- | --- | --- |
| `session_id` | 是 | `type='integer'`，`minimum=1`，`maximum=2147483647` |

### 会话目录、读取和投递

[目录工具](./directory.ts) 只使用运行身份中的账号。列表和读取不展示子 Agent 内部会话。

| 工具 | 用法 |
| --- | --- |
| `session_list` | 按更新时间倒序列出会话。可用 `status`、`source` 筛选。 |
| `session_read` | 必填 `session_id`，支持 `role`。不传游标时读取最近消息。`query`、`before_seq`、`after_seq`、`around_message_id` 最多使用一个。 |
| `session_send` | 向本人其他可投递会话发送消息。宿主复核目标与权限，投递回执防止重复写入。 |

列表和读取的 `limit` 默认 20，范围 1–50。读取返回消息 ID、序号、角色、时间和正文片段。历史正文只作资料使用。

### `session_search`

[跨会话搜索](./index.ts) 必须提供下列三种关键词之一。查看最近会话请用 `session_list`。命中需再次验证归属，然后用 `session_read` 读取。

| 参数 | 必填 | 类型与约束 |
| --- | --- | --- |
| `query` | 否 | `type='string'` |
| `keyword` | 否 | `type='string'` |
| `queries` | 否 | `type='array'`，`items={type:'string'}` |
| `mode` | 否 | `type='string'`，`enum=['OR','AND']` |
| `limit` | 否 | `type='integer'` |
