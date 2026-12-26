# 文件与附件工具

组入口见 [index.ts](./index.ts)。[工具开发规范](../README.md) 定义共同的参数校验、能力装配、授权和错误处理。

## 返回与权限

文件和附件按 owner 限定。读取支持逻辑路径、附件标识及正文读取上限；软删后可恢复。发送与打开走宿主文件呈现能力。

`open_item` 的路径选择、`kind`、`reference_only` 和返回链接见 [文件呈现契约](./tools.ts#L205)。

## 工具契约

### `send_item`



实现与返回契约见 [createScheduledSendFileTool](./send-file.ts#L30)。执行类型为 `read`。

| 参数 | 必填 | 类型与约束 |
| --- | --- | --- |
| `file` | 否 | `type='string'`，`description='文件的沙盒绝对路径，例如 /personal/报告.pdf'` |
| `attach_id` | 否 | `type='string'` |
| `url` | 否 | `type='string'` |
| `title` | 否 | `type='string'` |
| `source_type` | 否 | `type='string'`，`enum=[...sourceKeys]` |

### `send_item`

仅在用户明确要求时发送已授权文件或本会话附件；平台结果不明确时不会重发。

实现与返回契约见 [createImSendFileTool](./send-file.ts#L105)。执行类型为 `write`。

输入和结果随能力装配，见上面的工具定义。

### `save_attachment`

把已授权的聊天附件保存到个人、指定项目文件夹或当前会话工作区。已授权的 owner 可以按精确 ID 保存其他会话的附件；latest 只查当前会话。个人文件未指定 folder_path 时保存到 /personal/download；使用 folder_path 指定目标根内的相对目录。工作区目录由会话绑定确定；可精确保存一个或一组 attach_id，也可选择最近的附件；不会覆盖已有文件。

实现与返回契约见 [createSaveAttachmentTool](./tools.ts#L115)。执行类型为 `write`。

| 参数 | 必填 | 类型与约束 |
| --- | --- | --- |
| `source` | 否 | `type='string'`，`enum=['latest', 'attach_id', 'attach_ids']` |
| `attach_id` | 否 | `type='string'`，`minLength=1`，`maxLength=128` |
| `attach_ids` | 否 | `type='array'`，`minItems=1`，`maxItems=20`，`items={ type: 'string', minLength: 1, maxLength: 128 }` |
| `space` | 否 | `type='string'`，`enum=['personal', 'project', 'workspace']`，`default='personal'` |
| `project_id` | 否 | `type='integer'`，`minimum=1` |
| `folder_path` | 否 | `type='string'`，`minLength=1`，`maxLength=2048` |

### `list_recent_attachments`

列出当前账号暂存附件和当前会话近期已挂载附件，返回 attach_id 与媒体元数据。

实现与返回契约见 [createListRecentAttachmentsTool](./tools.ts#L279)。执行类型为 `read`。

无输入字段。

### `delete_item`

把文件或文件夹移入宿主的回收站或系统废纸篓。单个目标用 `path` 与 `kind`，批量目标用 `items` 数组，两者互斥；`kind` 必填且不推断，避免把目录当文件处理。批量删除整体预校验，任一目标缺失则一项不删；部分失败如实报告。

共享契约见 [delete-item.ts](./delete-item.ts)，Web Host 与桌面端共用同一份参数模型。执行类型由宿主决定，Web 为 `write`，桌面为 `write` + 危险确认。

| 参数 | 必填 | 类型与约束 |
| --- | --- | --- |
| `kind` | 与 `path` 同现 | `type='string'`，`enum=['file','folder']` |
| `path` | 与 `kind` 同现 | `type='string'`，`minLength=1`，`maxLength=4096` |
| `items` | 否 | `type='array'`，`minItems=1`，`maxItems=50`，每项含 `kind` 与 `path` |

### `view_media`

读取图片、视频或音频，三种来源参数只传一个。视频使用主模型原生输入，音频原生格式不可用时使用已配置的语音转写。媒体二进制只在当前 Run 中通过短期引用传输。图片上限 4 MiB，音频上限 25 MiB，视频工具上限 90 MiB 并受当前 Provider 限制。视频使用 ffprobe 探测时长，必要时用 ffmpeg 转码。Windows x64 和 macOS（Apple Silicon、Intel）桌面安装包提供两者。macOS 使用目标架构的构建环境，源码构建需要 Xcode Command Line Tools 和 pkg-config。

Web 与桌面群聊使用图片模式，支持当前群会话的 `attach_id` 和 HTTP(S) 图片直链 `url`。桌面 IM 主人的本机与局域网权限见[网络访问规则](../web/README.md)。群成员通过机器人设置中的群网页、图片与文件工具开关获得该能力。

实现与返回契约见 [createViewMediaTool](./view-media.ts)。执行类型为 `read`。

| 参数 | 必填 | 类型与约束 |
| --- | --- | --- |
| `path` | 否 | `type='string'`，`minLength=1`，`maxLength=2048`，`description='会话沙箱中的媒体路径'` |
| `url` | 否 | `type='string'`，`minLength=1`，`maxLength=2048`，`description='授权范围内的 HTTP(S) 媒体直链'` |
| `attach_id` | 否 | 具备附件读取权限时可用，16 位或 32 位小写十六进制 ID |
