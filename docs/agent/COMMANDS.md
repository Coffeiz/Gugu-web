# 聊天斜杠命令

[目录](00-INDEX.md) · [English](en/COMMANDS.md)

在当前会话发送 `/help` 查看已接通的命令，发送 `/<命令> help` 查询用法。不同宿主、渠道和身份可用的命令会有差异。

## 命令速查

| 命令 | 用途 |
| --- | --- |
| `/status`、`/stop` | 查看当前进度或请求停止。停止不能撤销已提交的操作。 |
| `/compact` | 整理当前会话的旧历史，保留会话。 |
| `/new` | 清空本次对话上下文，保留工作区绑定、用户设置和权限配置。 |
| `/goal <目标>` | 创建持续目标。使用 `status`、`pause`、`resume`、`cancel` 管理目标。 |
| `/memory`、`/forget <内容>` | 查看个人长期记忆或删除匹配的记忆。 |
| `/workspace show`、`/workspace list` | 查看当前绑定或可用工作区。 |
| `/workspace bind <编号>`、`/workspace personal` | 按列表切换工作区或切回个人文件。删除工作区声明需另行确认，文件与项目仍保留。 |
| `/model` | 查看或选择当前可用模型。 |
| `/auto status`、`/auto on`、`/auto off` | 查看或切换自动模式。仍需遵守授权和强制确认要求。 |

[菜单](../../packages/core/src/agent/commands/menu.ts)维护静态目录，[帮助](../../packages/core/src/agent/commands/help.ts)根据入口提供的能力过滤。新增命令时同步核对宿主的解析、鉴权、执行和帮助，覆盖未授权、取消和重复提交。

`session_list`、`session_read` 和 `session_send` 是 [Agent 工具](05-TOOLS-AND-SKILLS.md#跨会话工具)。在聊天中说明目标会话和任务即可，无需添加斜杠。

## 如何判断命令是否可用

```mermaid
flowchart TD
  A[用户输入斜杠命令] --> B[宿主解析命令]
  B --> C{当前入口允许吗}
  C -->|否| D[检查身份与入口支持]
  C -->|是| E{请求帮助吗}
  E -->|是| F[展示可用用法]
  E -->|否| G[校验参数和执行权限]
  G -->|通过| H[执行并返回结果]
```

例如先用 `/workspace list` 获取当前账号的编号，再用 `/workspace bind <编号>` 绑定，最后用 `/workspace show` 复核。切换账号后重新列举，避免沿用另一个账号的编号。

## 命令生效后看哪里

- `/stop` 后核对原 Run 的取消状态和已完成操作。重复发送命令不应再次触发原任务。
- `/compact` 后查看后续请求使用的摘要和保留历史。要删除长期记忆，请单独核对 `/forget` 的匹配结果。
- 切换工作区后先执行 `/workspace show`，再检查下一次文件操作解析出的目录。切换前获得的对象引用仍需权限校验。
- 某个入口缺少命令时，依次检查帮助过滤、宿主解析和当前身份。不要仅凭帮助文本判断执行权限。

## 源码入口

菜单定义名称，帮助按入口过滤。命令执行还需核对宿主实现。

[`commands/menu.ts`](../../packages/core/src/agent/commands/menu.ts) → [`commands/help.ts`](../../packages/core/src/agent/commands/help.ts)
