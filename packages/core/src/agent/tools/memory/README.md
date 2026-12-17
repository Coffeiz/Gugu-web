# 记忆工具

组入口见 [index.ts](./index.ts)。[工具开发规范](../README.md) 定义共同的参数校验、能力装配、授权和错误处理。

## 返回与权限

搜索与记忆写入依赖宿主端口。群场景由可信来源限定范围，个人与群记忆按场景策略隔离。

## 工具契约

### `search_memory`

搜索个人或已授权群聊记忆；记忆索引更新可能有短暂延迟。

实现与返回契约见 [createMemorySearchTool](./index.ts#L24)。执行类型为 `read`。

| 参数 | 必填 | 类型与约束 |
| --- | --- | --- |
| `query` | 是 | `type='string'` |
| `scope` | 否 | `type='string'`，`enum=['auto', 'current_group', 'all_my_groups', 'private_memory']` |
| `source` | 否 | `type='string'`，`enum=['all', 'profile', 'pattern', 'daily', 'memory']` |
| `strategy` | 否 | `type='string'`，`enum=['auto', 'bm25', 'embedding']` |
| `limit` | 否 | `type='integer'`，`minimum=1`，`maximum=25` |

### `remember`

[工具实现](./index.ts) · 执行类型为 `write`。提供非空 `text` 或有效的 `remove` 条目。两者同时提供时，先忘记再记住。

| 会话 | 省略 `scope` | 可显式选择 |
| --- | --- | --- |
| 已验证的主人在 IM 群聊中 | 当前群画像 | `current_group` 或 `private_memory` |
| IM 主人私聊、Web 和桌面主会话 | 个人记忆 | 不接受 `scope` |

普通群成员不获得写入权限。群身份由当前运行的账号、平台、机器人和群绑定确定，不能传入群 ID。群记忆关闭、群已删除或授权失效时拒绝群写入，不转写个人记忆。写入直接更新画像，无需等待反思。已保存的个人条目不会自动迁移。

| 参数 | 含义 |
| --- | --- |
| `scope` | 仅主人群聊可选。群规、群定位和群内分工使用 `current_group`。明确要求记入主人个人记忆时使用 `private_memory`。 |
| `target` | 默认 `profile`。仅个人记忆支持 `pattern`。 |
| `type` | 画像类型，默认 `note`。群画像支持 `name`、`nature`、`rule`、`role`、`project`、`preference`、`note`。个人画像支持 `name`、`address`、`pronoun`、`background`、`preference`、`note`。 |
| `text` | 要记住的内容。 |
| `importance` | 个人行为模式的重要度，整数 1 至 5。 |
| `remove` | 仅在所选范围和目标中匹配的旧条目文本数组。 |

在群聊中更新群规，省略 `scope` 与下例等效。

```json
{"scope":"current_group","type":"rule","text":"本群禁止剧透","remove":["可以自由剧透"]}
```

在群聊中明确记录个人习惯。

```json
{"scope":"private_memory","target":"pattern","text":"周末优先安排阅读","importance":3}
```
