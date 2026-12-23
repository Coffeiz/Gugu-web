# Shell工具

组入口见 [index.ts](./index.ts)。[工具开发规范](../README.md) 定义共同的参数校验、能力装配、授权和错误处理。

## 返回与权限

执行范围取自可信宿主，依照沙盒、已授权工作区和系统范围分别校验。结果与错误由宿主端口按共享工具契约投影。

## 跨调用保存产物

- Web Host 每次启动独立沙盒，`/tmp` 随调用销毁。生成文件时在获准写入的 `cwd` 下指定 `output_dir`，例如 `{"output_dir":"报表","command":"python3 -c 'print(42)' > result.txt"}`。脚本从新目录启动，其他文件库挂载只读。后续调用用返回的 `cwd` 读取或校验。在已有目录补充文本时省略 `output_dir`，先核对目标文件不存在，再单独执行简单命令，例如 `printf ok > REPORT.md`。复杂脚本不能借此修改已有目录。失败可能留下部分文件，须先核对，不能覆盖同名目录。
- 普通模式需确认新建，自动批准仍需目录写权限。Web 主会话未绑定时默认从 `/personal` 开始。管理员允许本人文件访问时可直接申请写入。创建工作区或将其关联到项目不会改变会话目录。
- 桌面隔离模式用 `workdir` 在已绑定工作区内保存，未绑定时临时目录随调用清理。桌面本机模式使用授权的本机路径。
- 不要把本地文件编码到 URL 并调用外部回显服务。缺少授权时应停止并告知用户。

## 工具契约

### `shell`



实现与返回契约见 [createAgentShellTool](./index.ts#L24)。执行类型为 `write`。 执行前需要确认。

| 参数 | 必填 | 类型与约束 |
| --- | --- | --- |
| `command` | 是 | `type='string'`，`minLength=1`，`maxLength=16_384` |
| `cwd` | 否 | Web Host 字段，默认 `.`，最多 4096 字符 |
| `output_dir` | 否 | Web Host 交互沙盒，指定一个不存在的子目录名，最多 100 字符 |
| `workdir` | 否 | 桌面会话字段，默认使用当前工作区，最多 4096 字符 |
| `timeout` | 否 | `type='number'`，单位为秒，`default=180`，`minimum=0.1`，`maximum=1800` |
| `max_output_chars` | 否 | `type='integer'`，`default=12_000`，`minimum=1`，`maximum=120_000` |

桌面聊天会话默认使用本机执行。普通模式下首次确认后可在同一会话复用授权 30 分钟，自动批准模式跳过确认。工作区外的绝对路径可直接写在命令里。使用 `/shell isolated` 切换为隔离执行、`/shell local` 切回本机执行，或用 `/shell status` 查询模式。隔离模式中的 `workdir` 必须位于会话工作区内。切换后旧的本机执行授权失效。

Windows 本机 Shell 使用 PowerShell，隔离 Shell 使用 CMD。传入绝对 `workdir` 时，使用盘符完整路径或完整 UNC 共享路径。工作区内也可使用相对路径。
