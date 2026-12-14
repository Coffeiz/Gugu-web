# 聊天斜杠命令

[目录](00-INDEX.md) · [English](en/COMMANDS.md)

在当前会话发送 `/help` 查看已接通的命令，发送 `/<命令> help` 查询用法。不同宿主、渠道和身份可用的命令会有差异。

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
